import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import pg from "pg";
import { homeView } from "../src/messages.ts";
import { CONNECT_PATH, resultPage, type Outcome } from "../src/pages.ts";
import { Browser, startApp } from "./helpers.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

// Pages are checked as Next prerenders them, byte for byte what the site serves, so `npm run build` must run first
// (`npm run check` does). Keys are the old file names: index.html is /, 404.html is the not-found page.
const BUILT = new URL(".next/server/app/", root);
if (!existsSync(BUILT)) throw new Error("No Next build to test: run `npm run build` first.");
const builtFiles = new Map(
  readdirSync(BUILT)
    .filter((f) => f.endsWith(".html") && (!f.startsWith("_") || f === "_not-found.html"))
    .map((f) => [f === "_not-found.html" ? "404.html" : f, readFileSync(new URL(f, BUILT), "utf8")]),
);
const pages = [...builtFiles.keys()];

/** Every script except JSON-LD (data, never run). Next's inline payload repeats the markup as escaped strings. */
const CODE_SCRIPT = /<script(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/g;
// The rules below read the page's markup, so Next's scripts are removed first.
const html = Object.fromEntries([...builtFiles].map(([f, page]) => [f, page.replace(CODE_SCRIPT, "")]));

/** [href, visible text] for every link in a page. */
function links(page: string): [string, string][] {
  return [...page.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a\s*>/g)].map((m) => [
    m[1]!,
    m[2]!
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  ]);
}

const REPO = "https://github.com/ElliotDrel/reactping/blob/main/";

/**
 * Every source link on the site, and text its line range must contain. When code moves, this fails until the
 * link is updated, so a privacy claim can never point readers at the wrong lines.
 */
const SOURCE_LINKS: Record<string, RegExp[]> = {
  "src/slack.ts#L5-L6": [
    /BOT_SCOPES = \[\.\.\.REQUIRED_BOT_SCOPES, "users:read"\]/,
    /USER_SCOPES = \["reactions:read"\]/,
  ],
  "src/handler.ts#L436-L440": [/if \(event.type === "team_join"\)/, /invites\.joined/],
  "src/handler.ts#L517-L551": [/async function deliver\(/, /item_user: authorId, reaction/, /postMessage\(/],
  "src/engagement.ts#L114-L335": [/export function createEngagement\(/, /postEphemeral/, /installCard/, /openView/],
  "src/slack.ts#L178-L295": [/return \{/, /oauthAccess/, /authTest/, /postMessage/, /respond/, /publishHome/, /revoke/],
  "supabase/migrations/20261113000000_reactping_slack_installations.sql#L14-L24": [
    /create table reactping_slack\.installations/,
    /primary key \(team_id, user_id\)/,
  ],
  "supabase/migrations/20261129000000_workspace_invites.sql#L2-L16": [
    /create table reactping_slack.invite_settings/,
    /create table reactping_slack.invites/,
    /opted_out/,
  ],
  "supabase/migrations/20261211180000_reactping_invite_log.sql#L10-L19": [
    /create table reactping_slack.invite_log/,
    /kind text not null/,
    /result text not null/,
  ],
  "supabase/migrations/20261129210000_reactping_invite_batches.sql#L2-L8": [
    /alter table reactping_slack.invite_settings/,
    /scan_cursor/,
    /scan_pending/,
  ],
  "src/db.ts#L193-L194": [/encrypt\(this\.tokenKey, install\.botToken/, /encrypt\(this\.tokenKey, install\.userToken/],
  "supabase/migrations/20261129230000_reactping_installation_lifecycle.sql#L6-L16": [
    /create table reactping_slack\.workspace_invalidations/,
    /event_id text/,
    /event_time bigint/,
    /generation bigint/,
    /enable row level security/,
    /revoke all on reactping_slack\.workspace_invalidations/,
  ],
  "vercel.json#L9-L10": [/Content-Security-Policy/, /default-src 'none'/],
};

describe("website", () => {
  it("sends every Add to Slack link through the /connect instructions", () => {
    let count = 0;
    for (const [file, page] of Object.entries(html)) {
      for (const [href, text] of links(page)) {
        if (/add to slack/i.test(text)) {
          count++;
          assert.equal(href, CONNECT_PATH, `${file}: "${text}"`);
        }
        if (file !== "connect.html") assert.notEqual(href, "/api/slack/install", `${file} skips /connect`);
      }
    }
    assert.ok(count >= 3);
    assert.ok(builtFiles.has("connect.html"), "Next prerenders /connect");
  });

  it("puts one big button beside a picture of Slack's approval screen, with setup tips on the help page", () => {
    const page = html["connect.html"]!;
    assert.deepEqual(links(/<main[\s\S]*<\/main>/.exec(page)![0]), [
      ["/api/slack/install", "Connect ReactPing to Slack"],
      ["/help#install", "Need help connecting?"],
      ["/terms", "Terms of service"],
      ["/privacy", "Privacy policy"],
    ]);
    assert.match(page, /workspace, then select <strong>Allow<\/strong>/);
    // The picture must never offer a control, or hide the warning Slack is about to show.
    const picture = /<figure class="slack-preview">[\s\S]*?<\/figure>/.exec(page)![0];
    assert.match(picture, /role="img" aria-label="[^"]*App not approved by Slack[^"]*Allow is circled/);
    assert.match(picture, /<\/svg>App not approved by Slack<\/p>/);
    assert.doesNotMatch(picture, /<(a|button|input|select)\b|tabindex/);
    const help = html["help.html"]!.split('<h2 id="install">')[1]!.split("<h2")[0]!;
    for (const phrase of [
      /App not approved by Slack/,
      /Repeat for each workspace/,
      /admin approval/,
      /Everyone connects for themselves/,
      /Safari or Chrome/,
      /same browser/,
    ]) {
      assert.match(help, phrase);
    }
    for (const file of ["index.html", "security.html"]) assert.match(html[file]!, /workspace members/i);
    for (const file of ["index.html", "connect.html", "security.html"]) {
      assert.doesNotMatch(html[file]!, /ten seconds|actively monitoring|Nothing you do in Slack/i);
    }
  });

  it("links the storage summary to the full policy and dates the workspace count", () => {
    const summary = /<section class="privacy"[\s\S]*?<\/section>/.exec(html["index.html"]!)![0];
    assert.ok(links(summary).some(([href]) => href === "/privacy"));
    for (const file of ["security.html", "privacy.html"]) assert.match(html[file]!, /seven days/);
  });
  it("keeps the homepage short and headed by the benefit without an eyebrow", () => {
    const page = html["index.html"]!;
    assert.match(page, /<h1>Get a DM when someone reacts to your Slack message\.<\/h1>/);
    assert.doesNotMatch(page, /eyebrow/);
    // Counts <main> only, so header and footer navigation links don't spend the content budget.
    const words = /<main[\s\S]*<\/main>/
      .exec(page)![0]
      .replace(/<svg[\s\S]*?<\/svg>/g, "")
      .replace(/<[^>]+>/g, " ")
      .split(/\s+/)
      .filter(Boolean).length;
    // Whole-page limit was raised from 110 (Nov 16) to 150, 230, and 260 (Nov 17); then 235 words of <main> (its size
    // when the footer gained a link back to elliotdrel.com), and 265 for the search-intent Q&A "How do I get notified
    // when someone reacts to my Slack message?" (Nov 17). Long-form content belongs on /how-it-works and /security.
    // The connected-user count and its per-workspace explanation add a small amount of useful copy.
    assert.ok(words <= 295, `homepage <main> has ${words} words`);
  });

  it("renders exact fixture totals, or the explicitly requested unavailable state", () => {
    const page = html["index.html"]!;
    assert.doesNotMatch(page, /<img[^>]+src="\/api\/stats"/);
    const manifest = JSON.parse(read(".next/prerender-manifest.json"));
    assert.equal(manifest.routes["/"].initialRevalidateSeconds, 300);
    if (process.env.REACTPING_SITE_STATS === "unavailable") {
      assert.doesNotMatch(page, /Usage statistics are temporarily unavailable/);
      assert.doesNotMatch(page, /<div class="stats">/);
    } else {
      assert.doesNotMatch(
        page,
        /Usage statistics are temporarily unavailable/,
        "healthy fixture build must render totals; use npm run check",
      );
      const stats = /<div class="stats">[\s\S]*?<\/div>/.exec(page)![0].replace(/<!--.*?-->/g, "");
      const text = stats
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      assert.deepEqual(
        [...stats.matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]),
        ["1,234", "3", "2"],
      );
      assert.match(
        text,
        /^1,234 reaction DMs sent · 3 connected users · 2 workspaces Users are counted per workspace\.$/,
      );
    }
  });

  it("qualifies tracking claims across copy, descriptions, structured data, and AI documentation", () => {
    for (const [file, page] of Object.entries(html)) {
      assert.doesNotMatch(page, /no tracking(?! of your Slack activity)/i, file);
      assert.doesNotMatch(page, /runs no tracking/i, file);
    }
    assert.match(html["privacy.html"]!, /PostHog/);
    assert.match(html["privacy.html"]!, /Invitation opt-outs<\/th>\s*<td>The workspace removes ReactPing\./);
    assert.match(html["privacy.html"]!, /errors, and page speed/);
    assert.match(html["privacy.html"]!, /never records your screen or sessions/);
    assert.match(html["privacy.html"]!, /doesn&#x27;t save your Slack message text or individual reaction history/);
    assert.doesNotMatch(html["privacy.html"]!, /announcements you can mute/);
    const llms = read("public/llms.txt");
    assert.match(llms, /website uses PostHog/);
    assert.match(llms, /never records screens or sessions/);
    assert.match(llms, /does not save Slack message text or individual reaction history/);
    assert.doesNotMatch(llms, /no tracking(?! of your Slack activity)/i);
    const providerSection = /<h2>Service providers<\/h2>([\s\S]*?)<h2>/.exec(html["privacy.html"]!)![1]!;
    // Independent requirements: production wording must not also define what this test expects.
    const requiredPurposes = [
      "visits",
      "clicks",
      "mouse movement",
      "scrolling",
      "referral sources",
      "install starts",
      "completed installs tied to website visits",
      "JavaScript errors",
      "page speed",
    ];
    const disclosures = [
      ["llms.txt", llms],
      ["privacy.html", html["privacy.html"]!],
      ["security.html", html["security.html"]!],
      ["provider summary", providerSection],
    ];
    for (const [name, disclosure] of disclosures) {
      for (const purpose of requiredPurposes)
        assert.ok(disclosure!.includes(purpose), name + " must disclose " + purpose);
    }
  });

  it("loads only Next's own script files, and lets the CSP reach only this site and PostHog", () => {
    // PostHog is bundled into Next's chunks, so pages still load no script file from another origin.
    for (const [file, page] of builtFiles) {
      for (const [, src] of page.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
        assert.ok(src!.startsWith("/_next/static/"), `${file} loads ${src}`);
      }
    }
    const csp = JSON.parse(read("vercel.json")).headers[0].headers.find(
      (h: { key: string }) => h.key === "Content-Security-Policy",
    ).value;
    assert.match(csp, /default-src 'none'/);
    // Next's runtime needs inline scripts; PostHog loads its extensions and sends events to *.posthog.com.
    assert.equal(/script-src ([^;]+)/.exec(csp)?.[1], "'self' 'unsafe-inline' https://*.posthog.com");
    assert.equal(/connect-src ([^;]+)/.exec(csp)?.[1], "'self' https://*.posthog.com");
  });

  it("links privacy claims to source lines that still say what the claim needs", () => {
    const found = new Set(
      Object.values(html)
        .flatMap(links)
        .map(([href]) => href)
        .filter((href) => href.startsWith(REPO))
        .map((href) => href.slice(REPO.length))
        .filter((path) => path.includes("#L")),
    );
    assert.deepEqual([...found].sort(), Object.keys(SOURCE_LINKS).sort(), "update SOURCE_LINKS with the site");
    for (const [link, patterns] of Object.entries(SOURCE_LINKS)) {
      const [path, range] = link.split("#");
      const [from, to] = range!.match(/\d+/g)!.map(Number);
      const sourceLines = read(path!).trimEnd().split("\n");
      assert.ok(from! >= 1 && to! >= from! && to! <= sourceLines.length, `${link} exceeds source bounds`);
      const lines = sourceLines.slice(from! - 1, to).join("\n");
      // The range must start exactly where the code does, so drift of even one line fails.
      assert.match(lines.split("\n")[0]!, patterns[0]!, `${link} no longer starts at ${patterns[0]}`);
      for (const pattern of patterns) assert.match(lines, pattern, `${link} no longer shows ${pattern}`);
    }
  });

  it("gives every shareable page complete link-preview tags with absolute URLs to real files", () => {
    // iMessage, X, and Slack drop or shrink previews when og:image is relative, missing, or not 1200x630.
    for (const file of [
      "index.html",
      "how-it-works.html",
      "help.html",
      "security.html",
      "privacy.html",
      "terms.html",
      "connect.html",
      "changelog.html",
    ]) {
      const page = html[file]!;
      const meta = (key: string) => new RegExp(`(?:property|name)="${key}"\\s+content="([^"]+)"`).exec(page)?.[1];
      for (const key of ["og:title", "og:description", "og:url", "og:image", "twitter:card", "twitter:image"]) {
        assert.ok(meta(key), `${file} is missing ${key}`);
      }
      assert.equal(meta("twitter:card"), "summary_large_image", file);
      assert.equal(meta("og:image:width"), "1200", file);
      assert.equal(meta("og:image:height"), "630", file);
      for (const key of ["og:url", "og:image", "twitter:image"]) {
        assert.match(meta(key)!, /^https:\/\//, `${file} ${key} must be absolute`);
      }
      const image = new URL(meta("og:image")!).pathname;
      assert.ok(existsSync(new URL(`public${image}`, root)), `${file} og:image ${image} does not exist`);
      assert.match(page, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" sizes="180x180"\s*\/>/, file);
    }
    assert.ok(existsSync(new URL("public/apple-touch-icon.png", root)));
  });

  it("lets search engines index exactly the canonical pages, all listed in the sitemap", () => {
    // A canonical URL means "index me"; anything without one (404, feedback form) stays noindex.
    const sitemap = read("public/sitemap.xml");
    const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!).sort();
    const canonical = pages
      .map((f) => [f, /<link rel="canonical" href="([^"]+)"/.exec(html[f]!)?.[1]] as const)
      .filter(([, url]) => url);
    assert.deepEqual(listed, canonical.map(([, url]) => url!).sort());
    for (const file of pages) {
      const noindex = /<meta name="robots" content="[^"]*noindex/.test(html[file]!);
      assert.equal(noindex, !canonical.some(([f]) => f === file), file);
    }
    assert.doesNotMatch(read("vercel.json"), /X-Robots-Tag/);
    assert.match(read("public/robots.txt"), /^Disallow: \/api\/$/m);
    assert.doesNotMatch(read("public/robots.txt"), /^Disallow: \/$/m);
    const origin = new URL(canonical.find(([f]) => f === "index.html")![1]!).origin;
    assert.ok(read("public/robots.txt").includes(`\nSitemap: ${origin}/sitemap.xml\n`), "robots.txt Sitemap line");
    // Old hosts send pages (never /api/, which Slack may still call there) to the one canonical origin.
    const redirects = JSON.parse(read("vercel.json")).redirects as { destination: string }[];
    assert.ok(redirects.length > 0);
    for (const r of redirects) assert.equal(r.destination, `${origin}/:path`);
  });

  it("keeps structured data and llms.txt true to the visible site", () => {
    // Search engines penalize JSON-LD that says something the page doesn't, so the FAQ must match word for word.
    const page = html["index.html"]!;
    // React escapes ' and " in text, which JSON-LD keeps literal.
    const text = (s: string) =>
      s
        .replace(/<[^>]+>/g, "")
        .replace(/&#x27;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/\s+/g, " ")
        .trim();
    const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(page)![1]!);
    const byType = (type: string) => ld["@graph"].find((n: { "@type": string }) => n["@type"] === type);
    const faq = /<section class="faq[\s\S]*?<\/section>/.exec(page)![0];
    const visible = [...faq.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)].map((m) => [
      text(m[1]!),
      text(m[2]!),
    ]);
    const structured = byType("FAQPage").mainEntity.map((q: { name: string; acceptedAnswer: { text: string } }) => [
      q.name,
      q.acceptedAnswer.text,
    ]);
    assert.deepEqual(structured, visible);
    const app = byType("WebApplication");
    assert.equal(app.description, /name="description"\s+content="([^"]+)"/.exec(page)![1]);
    assert.equal(app.offers.price, "0");
    assert.equal(app.image, "https://reactping.com/logo.png");
    assert.match(page, /Free forever/);
    // llms.txt may only point at pages that exist and are indexable.
    const sitemap = read("public/sitemap.xml");
    const llms = read("public/llms.txt");
    for (const [, url] of llms.matchAll(/\((https:\/\/reactping\.com[^)]*)\)/g)) {
      assert.ok(url === "https://reactping.com/connect" || sitemap.includes(`<loc>${url}</loc>`), url);
    }
  });

  it("styles every link to another page as a button, except the header's text links and /connect's small print", () => {
    // Elliot (Nov 17): links to other pages are buttons, never inline text. The header nav keeps text links (he
    // reverted header buttons the same day); the logo and skip link are exempt too, and so are screenshots, which
    // link to their full-size image. On /connect he asked for tiny help and legal links (Dec 24).
    for (const [file, page] of Object.entries(html)) {
      const header = /<nav aria-label="Main">[\s\S]*?<\/nav>/.exec(page)?.[0] ?? "";
      for (const [href, text] of links(header)) {
        if (text !== "Add to Slack") assert.doesNotMatch(header, new RegExp(`class="btn[^"]*" href="${href}"`), file);
      }
      const content = file === "connect.html" ? page.replace(/<p class="connect-fine">[\s\S]*?<\/p>/g, "") : page;
      for (const tag of content.replace(header, "").match(/<a\b[^>]*>/g) ?? []) {
        if (/class="(brand|skip-link|shot-link)"/.test(tag)) continue;
        assert.match(tag, /class="btn\b/, `${file}: ${tag.replace(/\s+/g, " ")}`);
      }
    }
  });

  it("offers feedback from every page header and a homepage section", () => {
    for (const [file, page] of Object.entries(html)) {
      if (file === "connect.html" || file === "404.html") continue;
      const header = /<header[\s\S]*?<\/header>/.exec(page)![0];
      assert.ok(
        links(header).some(([href, text]) => href === "/feedback" && text === "Feedback"),
        file,
      );
    }
    const section = /<section[^>]*id="feedback"[\s\S]*?<\/section>/.exec(html["index.html"]!)![0];
    assert.deepEqual(links(section), [["/feedback", "Send feedback"]]);
  });

  it("gives the feedback form the spam fields the server checks", () => {
    const form = /<form[\s\S]*?<\/form>/.exec(html["feedback.html"]!)![0];
    assert.match(
      form,
      /<div class="trap" aria-hidden="true" inert="">(?:(?!<\/div>)[^])*<input(?=[^>]*name="contact_pref")(?=[^>]*tabindex="-1")/,
    );
    assert.match(form, /<input type="hidden" name="elapsed"/);
  });

  it("renders every released version of CHANGELOG.md on /changelog, newest first", () => {
    const released = [...read("CHANGELOG.md").matchAll(/^## \[(\d+\.\d+\.\d+)\] - \d{4}-\d{2}-\d{2}$/gm)].map(
      (m) => m[1],
    );
    const shown = [...html["changelog.html"]!.matchAll(/<section class="release" id="v([\d.]+)">/g)].map((m) => m[1]);
    assert.ok(released.length >= 4);
    assert.deepEqual(shown, released);
    assert.doesNotMatch(html["changelog.html"]!, /Unreleased|<!-- releases -->/);
  });

  it("only links to files that exist in the repository", () => {
    for (const page of Object.values(html)) {
      for (const [href] of links(page).filter(([h]) => h.startsWith(REPO))) {
        assert.ok(existsSync(new URL(href.slice(REPO.length).split("#")[0]!, root)), href);
      }
    }
  });
});

describe("OAuth result pages", () => {
  const outcomes: Outcome[] = ["connected", "cancelled", "expired", "failed", "enterprise", "scopes"];

  it("offers Open in Slack and Add to another workspace after success", async () => {
    const html = await resultPage("connected", 200, "c=; Max-Age=0", { appId: "A1", teamId: "T1" }).text();
    const page = links(html);
    assert.match(html, /Notify me on mobile/);
    assert.deepEqual(page, [
      ["/", "ReactPing"],
      ["slack://app?team=T1&amp;id=A1&amp;tab=messages", "Open Slack"],
      ["https://slack.com/app_redirect?app=A1&amp;team=T1", "Open Slack in your browser"],
      // Elliot: skip /connect here; the person just went through it, so go straight to Slack's approval page.
      ["/api/slack/install", "Add to another workspace"],
    ]);
  });

  it("still offers Add to another workspace when no Slack link can be built", async () => {
    const page = links(await resultPage("connected", 200, "c=; Max-Age=0").text());
    assert.ok(page.some(([href, text]) => href === "/api/slack/install" && text === "Add to another workspace"));
    assert.ok(!page.some(([href]) => href.startsWith("slack://") || href.startsWith("https://slack.com/")));
  });

  it("retries failures through /connect, never straight to OAuth", async () => {
    for (const outcome of outcomes) {
      const res = resultPage(outcome, 400, "c=; Max-Age=0");
      assert.equal(res.headers.get("referrer-policy"), "no-referrer");
      assert.match(res.headers.get("content-security-policy")!, /default-src 'none'/);
      const page = links(await res.text());
      if (outcome !== "connected") {
        assert.ok(!page.some(([href]) => href.includes("/api/slack/install")), outcome);
        assert.ok(!page.some(([href]) => href.startsWith("slack://")), outcome);
      }
      if (outcome !== "connected") {
        const action = outcome === "enterprise" ? "Choose another workspace" : "Try again";
        assert.ok(page.some(([href, text]) => href === CONNECT_PATH && text === action));
      }
    }
  });

  it("points a disconnected Home tab at the /connect instructions", () => {
    const view = JSON.stringify(homeView({ connected: false, siteUrl: "https://r.test", includeSelfReactions: false }));
    assert.match(view, /https:\/\/r\.test\/connect\|add ReactPing to Slack/);
  });
});

describe("routes without a database", () => {
  // These paths fail closed before any query; the pool never connects.
  const app = startApp(new pg.Pool({ connectionString: "postgres://unused@127.0.0.1:1/none" }));

  it("rejects a callback from a browser that never started the flow, with a retry through /connect", async () => {
    const res = await new Browser(app).callback({ code: "c", state: "s".repeat(43) });
    assert.equal(res.status, 400);
    assert.match(res.headers.get("set-cookie")!, /Max-Age=0/);
    const page = await res.text();
    assert.match(page, /This connection link expired/);
    assert.ok(links(page).some(([href, text]) => href === CONNECT_PATH && text === "Try again"));
    assert.equal(app.slack.calls.length, 0);
  });

  it("shows the cancelled page when the person declines on Slack", async () => {
    const browser = new Browser(app);
    const res = await browser.callback({ error: "access_denied", state: await browser.beginInstall() });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Connection cancelled/);
    assert.equal(app.slack.calls.length, 0);
  });
});
