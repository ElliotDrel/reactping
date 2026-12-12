import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Browser, dbSkip, oauthResult, seed, SITE, startApp, useDatabase, type TestApp } from "./helpers.ts";

describe("Add to Slack", { skip: dbSkip }, () => {
  const db = useDatabase();
  let app: TestApp;
  beforeEach(() => {
    app = startApp(db.pool());
  });

  describe("install", () => {
    it("redirects to Slack with both scope sets and sets a signed, HttpOnly, Secure, Lax state cookie", async () => {
      const res = await app.handler(new Request(`${SITE}/api/slack/install`));
      assert.equal(res.status, 302);
      const location = new URL(res.headers.get("location")!);
      assert.equal(location.origin + location.pathname, "https://slack.com/oauth/v2/authorize");
      assert.equal(location.searchParams.get("scope"), "chat:write,app_mentions:read,commands,users:read");
      assert.equal(location.searchParams.get("user_scope"), "reactions:read");
      assert.equal(location.searchParams.get("redirect_uri"), `${SITE}/api/slack/oauth/callback`);
      const state = location.searchParams.get("state")!;
      const cookie = res.headers.get("set-cookie")!;
      assert.match(cookie, /^__Host-reactping_oauth=v1\./);
      for (const attribute of ["Path=/", "HttpOnly", "SameSite=Lax", "Secure", "Max-Age=600"]) {
        assert.ok(cookie.includes(attribute), attribute);
      }
      // The nonce is in the cookie, but the cookie also carries an expiry and a signature.
      assert.ok(cookie.includes(state) && cookie.split(";")[0]!.split(".").length === 4);
      assert.equal(res.headers.get("cache-control"), "no-store");
    });

    it("moves the flow to the canonical host so the host-only cookie comes back to the callback", async () => {
      const res = await app.handler(new Request("https://reactping-preview.vercel.app/api/slack/install"));
      assert.equal(res.status, 302);
      assert.equal(res.headers.get("location"), `${SITE}/api/slack/install`);
      assert.equal(res.headers.get("set-cookie"), null);
    });

    it("trusts the Host header when Next builds request.url from its own listener", async () => {
      // Under Next, request.url can be http://localhost:3000/... even when the browser asked for the real domain.
      const host = { host: new URL(SITE).host };
      const real = await app.handler(new Request("http://localhost:3000/api/slack/install", { headers: host }));
      assert.match(real.headers.get("location")!, /^https:\/\/slack\.com\/oauth\/v2\/authorize/);
      const preview = { host: "reactping-preview.vercel.app" };
      const moved = await app.handler(new Request("http://localhost:3000/api/slack/install", { headers: preview }));
      assert.equal(moved.headers.get("location"), `${SITE}/api/slack/install`);
    });

    it("needs no sign-in or launch flag", async () => {
      const res = await app.handler(new Request(`${SITE}/api/slack/install`));
      assert.equal(res.status, 302);
    });
  });

  describe("callback", () => {
    it("stores the Slack identity, sends a welcome DM and Home view after responding, and clears the cookie", async () => {
      const browser = new Browser(app);
      const res = await browser.connect("T1", "UAUTHOR");
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /You're connected!/);
      assert.match(html, /https:\/\/slack\.com\/app_redirect\?app=AREACTPING&amp;team=T1/);
      assert.match(html, /slack:\/\/app\?team=T1&amp;id=AREACTPING&amp;tab=messages/);
      assert.match(html, /Notify me on mobile/);
      assert.match(html, /href="\/api\/slack\/install">Add to another workspace</);
      assert.equal(res.headers.get("referrer-policy"), "no-referrer");
      assert.match(res.headers.get("set-cookie")!, /Max-Age=0/);
      assert.equal(app.slack.callsTo("postMessage").length, 0, "welcome waits for waitUntil");
      assert.equal(app.installs.length, 0, "analytics waits for waitUntil");

      const stored = await app.store.get("T1", "UAUTHOR");
      assert.deepEqual(
        [stored?.botToken, stored?.userToken, stored?.workspaceUrl],
        ["xoxb-T1", "xoxp-T1-UAUTHOR", "https://acme.slack.com/"],
      );

      await app.settle();
      assert.equal(app.installs.length, 1, "the completed install is recorded once");
      const [welcome] = app.slack.callsTo("postMessage");
      assert.deepEqual(welcome!.args.slice(0, 2), ["xoxb-T1", "UAUTHOR"]);
      assert.doesNotMatch(String(welcome!.args[2]), /best effort|backfilled/i);
      assert.equal(app.slack.callsTo("postMessage").length, 1);
      assert.match(String(welcome!.args[2]), /privacy\|Privacy & data use/);
      assert.match(String(welcome!.args[2]), /github.com\/ElliotDrel\/reactping/);
      // Feedback goes through the website form, UTM-tagged so Slack-sourced feedback can be counted.
      assert.ok(String(welcome!.args[2]).includes(`<${SITE}/feedback?utm_source=slack&amp;utm_medium=welcome_dm|`));
      // The text above is only the notification fallback; the DM itself renders the approved buttons.
      const blocks = JSON.stringify((welcome!.args[3] as { blocks: unknown[] }).blocks);
      assert.match(
        blocks,
        /Welcome to ReactPing! 🎉.*"Send test notification".*"rp_test".*"Share ReactPing".*"rp_share".*"Give feedback".*"rp_feedback"/,
      );
      const [home] = app.slack.callsTo("publishHome");
      assert.deepEqual(home!.args.slice(0, 2), ["xoxb-T1", "UAUTHOR"]);
      assert.ok(JSON.stringify(home!.args[2]).includes("/feedback?utm_source=slack&amp;utm_medium=home_tab|"));
      assert.equal(app.slack.callsTo("revoke").length, 0);
      // The granted bot scopes are recorded, so the workspace counts as up to date for reconnect reminders.
      const { rows } = await app.store.pool.query("select bot_scopes from reactping_slack.installations");
      assert.deepEqual(rows, [{ bot_scopes: ["chat:write", "app_mentions:read", "commands", "users:read"] }]);
    });

    it("offers Admin Configuration in the single welcome DM for admins, and plain welcomes on lookup failures", async () => {
      app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
      await new Browser(app).connect("T1", "UADMIN");
      await app.settle();
      assert.equal(app.slack.callsTo("postMessage").length, 1);
      const content = JSON.stringify(app.slack.callsTo("postMessage")[0]!.args);
      assert.match(content, /Welcome to ReactPing/);
      assert.match(content, /"Admin Configuration"\},"action_id":"rp_menu_admin"/);
      assert.match(content, /You're a workspace admin/);
      assert.doesNotMatch(content, /Manage workspace invites|best effort|backfilled/i);
      app.slack.workspaceMember = async () => {
        throw new Error("lookup unavailable");
      };
      await new Browser(app).connect("T1", "UOTHER");
      await app.settle();
      assert.equal(app.slack.callsTo("postMessage").length, 2);
      assert.doesNotMatch(JSON.stringify(app.slack.callsTo("postMessage")[1]!.args), /Admin Configuration/);
    });

    it("does not create Slack links from a missing or malformed app ID", async () => {
      for (const appId of [null, 'A1"bad']) {
        const res = await new Browser(app).connect("T1", "UAUTHOR", { appId });
        assert.equal(res.status, 200);
        const html = await res.text();
        assert.doesNotMatch(html, /href="slack:\/\/|href="https:\/\/slack\.com\/app_redirect/);
        assert.match(html, /Add to another workspace/);
      }
    });

    it("passes the shared workspace to Slack as a hint and trusts the workspace Slack actually authorized", async () => {
      const browser = new Browser(app);
      const res = await browser.request("/api/slack/install?team=T1");
      const url = new URL(res.headers.get("location")!);
      assert.equal(url.searchParams.get("team"), "T1");
      assert.equal((await new Browser(app).request("/api/slack/install?team=bad")).status, 400);
      // Slack drops the hint when the person isn't signed in to that workspace; the grant they approved still counts.
      app.slack.oauthResults.set("other-team", oauthResult("T2", "UOTHER"));
      const result = await browser.callback({ code: "other-team", state: url.searchParams.get("state")! });
      assert.equal(result.status, 200);
      assert.ok(await app.store.get("T2", "UOTHER"));
    });

    it("shared link authorizes the clicking user; reconnecting sends a short Reconnected DM, not the welcome", async () => {
      await seed(app, "T1", "UAUTHOR");
      const browser = new Browser(app);
      app.slack.oauthResults.set("new-user", oauthResult("T1", "UOTHER"));
      const first = await browser.callback({ code: "new-user", state: await browser.beginInstall("T1") });
      assert.equal(first.status, 200);
      await app.settle();
      assert.ok(await app.store.get("T1", "UAUTHOR"));
      assert.ok(await app.store.get("T1", "UOTHER"));
      assert.equal(app.slack.callsTo("postMessage").length, 1);
      app.slack.oauthResults.set("repeat-user", oauthResult("T1", "UOTHER"));
      const again = await browser.callback({ code: "repeat-user", state: await browser.beginInstall("T1") });
      const html = await again.text();
      assert.match(html, /You're already connected\./);
      assert.match(html, /href="\/api\/slack\/install">Add to another workspace</);
      await app.settle();
      const dms = app.slack.callsTo("postMessage");
      assert.equal(dms.length, 2);
      assert.deepEqual(dms[1]!.args.slice(1, 3), [
        "UOTHER",
        "✅ Reconnected. ReactPing has your latest permissions and your reaction DMs keep working. Type `/reactping` for the menu.",
      ]);
    });

    it("sends admin-approval errors back to Slack's approval flow without claiming success", async () => {
      const browser = new Browser(app);
      const result = await browser.callback({
        error: "app_not_admin_approved",
        state: await browser.beginInstall("T1"),
      });
      assert.equal(result.status, 403);
      const html = await result.text();
      assert.match(html, /Your workspace needs admin approval/);
      assert.match(html, /href="\/api\/slack\/install">Request approval in Slack/);
      assert.equal(app.slack.callsTo("oauthAccess").length, 0);
    });

    it("keeps each workspace and user separate and replaces tokens on reinstall", async () => {
      await new Browser(app).connect("T1", "UAUTHOR");
      await new Browser(app).connect("T2", "UAUTHOR");
      await new Browser(app).connect("T1", "UOTHER");
      await new Browser(app).connect("T1", "UAUTHOR", { userToken: "xoxp-new", botToken: "xoxb-T1-new" });
      assert.equal((await app.store.get("T1", "UAUTHOR"))?.userToken, "xoxp-new");
      assert.equal((await app.store.get("T2", "UAUTHOR"))?.userToken, "xoxp-T2-UAUTHOR");
      assert.equal((await app.store.get("T1", "UOTHER"))?.userToken, "xoxp-T1-UOTHER");
      const { rows } = await db.pool().query("select count(*)::int as n from reactping_slack.installations");
      assert.equal(rows[0].n, 3);
    });

    it("rejects a callback from another browser, a forged state, or an expired link without calling Slack", async () => {
      const starter = new Browser(app);
      const state = await starter.beginInstall();
      const other = new Browser(app);
      await other.beginInstall();
      app.slack.oauthResults.set("c", oauthResult("T1", "UAUTHOR"));

      const wrongBrowser = await other.callback({ code: "c", state });
      const noCookie = await new Browser(app).callback({ code: "c", state });
      const forged = await starter.callback({ code: "c", state: "x".repeat(43) });
      for (const res of [wrongBrowser, noCookie, forged]) {
        assert.equal(res.status, 400);
        assert.match(await res.text(), /This connection link expired/);
      }

      const late = new Browser(app);
      const lateState = await late.beginInstall();
      app.clock.t += 10 * 60 * 1000;
      assert.equal((await late.callback({ code: "c", state: lateState })).status, 400);
      assert.equal(app.slack.callsTo("oauthAccess").length, 0);
      assert.equal(await app.store.get("T1", "UAUTHOR"), undefined);
    });

    it("handles cancellation and Slack errors without storing anything", async () => {
      const browser = new Browser(app);
      const cancelled = await browser.callback({ error: "access_denied", state: await browser.beginInstall() });
      assert.equal(cancelled.status, 200);
      assert.match(await cancelled.text(), /Connection cancelled/);
      const failed = await browser.callback({ code: "unknown", state: await browser.beginInstall() });
      assert.equal(failed.status, 502);
      assert.equal((await db.pool().query("select 1 from reactping_slack.installations")).rowCount, 0);
    });

    it("rejects Enterprise Grid and discards credentials without risking a reused grant", async () => {
      for (const overrides of [{ isEnterpriseInstall: true }, { enterpriseId: "E123" }]) {
        app.slack.calls = [];
        const res = await new Browser(app).connect("T1", "UAUTHOR", overrides);
        assert.equal(res.status, 400);
        assert.match(await res.text(), /Enterprise Grid/);
        assert.equal(app.slack.callsTo("revoke").length, 0);
      }
      assert.equal(await app.store.get("T1", "UAUTHOR"), undefined);
    });

    it("rejects missing scopes or incomplete identity, without revoking potentially reused grants", async () => {
      const cases = [
        { userScopes: [] },
        { botScopes: ["users:read"] },
        { userTokenType: "bot" },
        { userId: "not-a-user" },
        { botToken: null },
      ];
      for (const overrides of cases) {
        app.slack.calls = [];
        const res = await new Browser(app).connect("T1", "UNEW", overrides);
        assert.ok([400, 502].includes(res.status), JSON.stringify(overrides));
        assert.equal(app.slack.callsTo("revoke").length, 0);
      }
      assert.equal(await app.store.get("T1", "UNEW"), undefined);
    });

    it("does not revoke a grant an existing installation still uses when a repeat install is rejected", async () => {
      await seed(app, "T1", "UAUTHOR");
      const res = await new Browser(app).connect("T1", "UAUTHOR", { botScopes: [] });
      assert.equal(res.status, 400);
      assert.equal(app.slack.callsTo("revoke").length, 0);
      assert.ok(await app.store.get("T1", "UAUTHOR"));
    });

    it("requires auth.test to confirm the workspace and return a Slack https URL", async () => {
      app.slack.workspaceUrl = "https://evil.example.test/";
      assert.equal((await new Browser(app).connect("T1", "UAUTHOR")).status, 502);
      app.slack.workspaceUrl = "https://acme.slack.com/";
      app.slack.authTest = async () => ({ teamId: "TOTHER", url: "https://acme.slack.com/" });
      assert.equal((await new Browser(app).connect("T1", "UAUTHOR")).status, 502);
      assert.equal(await app.store.get("T1", "UAUTHOR"), undefined);
    });

    it("rejects malformed codes before calling Slack", async () => {
      const browser = new Browser(app);
      const res = await browser.callback({ code: "bad code<script>", state: await browser.beginInstall() });
      assert.equal(res.status, 400);
      assert.equal(app.slack.callsTo("oauthAccess").length, 0);
    });
  });
});
