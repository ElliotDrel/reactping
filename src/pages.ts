import { ICON_LINKS_HTML } from "./site-icons.ts";

/** The small HTML pages the OAuth callback returns. Static text and Slack links built from validated IDs. */

export type Outcome =
  "connected" | "already" | "approval" | "cancelled" | "expired" | "failed" | "enterprise" | "scopes" | "feedback";

const COPY: Record<Outcome, { title: string; body: string }> = {
  connected: {
    title: "You're connected!",
    body: "Open ReactPing in Slack to see your welcome message. You'll get a DM when someone reacts to your messages.",
  },
  already: {
    title: "You're already connected.",
    body: "You'll keep getting reaction DMs in this workspace.",
  },
  approval: {
    title: "Your workspace needs admin approval",
    body: "Request approval in Slack, then come back to finish connecting.",
  },
  cancelled: {
    title: "Connection cancelled",
    body: "No new connection was saved. You can come back whenever you're ready.",
  },
  expired: {
    title: "This connection link expired",
    body: "Finish connecting in the same browser within 10 minutes. On a phone, use Safari or Chrome.",
  },
  failed: {
    title: "We couldn't connect your account",
    body: "No new connection was saved. Try again in a minute. If you still can't connect, email friends@reactping.com.",
  },
  enterprise: {
    title: "ReactPing doesn't support Enterprise Grid",
    body: "No new connection was saved. Choose a standard Slack workspace instead.",
  },
  scopes: {
    title: "ReactPing needs additional permissions",
    body: "No new connection was saved. Try again and approve the requested permissions in Slack.",
  },
  feedback: {
    title: "Thanks for the feedback!",
    body: "Your message has been received.",
  },
};

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  // The callback URL carries the one-time OAuth code; never send it onward.
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'none'; style-src 'self'; manifest-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/** Every new connection, success or retry, goes through the static /connect instructions first. */
export const CONNECT_PATH = "/connect";
/** Straight to Slack's approval page. Used after a successful install, when the person has already seen /connect. */
export const INSTALL_PATH = "/api/slack/install";

type SlackDestination = { appId: string; teamId: string };

export function resultPage(outcome: Outcome, status: number, cookie: string, destination?: SlackDestination): Response {
  const { title, body } = COPY[outcome];
  const app = destination && encodeURIComponent(destination.appId);
  const team = destination && encodeURIComponent(destination.teamId);
  const actions =
    outcome === "feedback"
      ? [`<a class="btn btn-large" href="/">Back to ReactPing</a>`]
      : outcome === "connected" || outcome === "already"
        ? [
            app && team
              ? `<a class="btn btn-large" href="slack://app?team=${team}&amp;id=${app}&amp;tab=messages">${outcome === "already" ? "Open ReactPing in Slack" : "Open Slack"}</a>`
              : "",
            app && team
              ? `<a class="btn btn-quiet btn-large" href="https://slack.com/app_redirect?app=${app}&amp;team=${team}">Open Slack in your browser</a>`
              : "",
            // No team hint, so Slack shows its own workspace picker.
            `<a class="btn btn-quiet btn-large" href="${INSTALL_PATH}">Add to another workspace</a>`,
          ]
        : [
            outcome === "approval"
              ? `<a class="btn btn-large" href="${INSTALL_PATH}">Request approval in Slack</a>`
              : `<a class="btn btn-large" href="${CONNECT_PATH}">${outcome === "enterprise" ? "Choose another workspace" : "Try again"}</a>`,
            `<a class="btn btn-quiet btn-large" href="/">Back to ReactPing</a>`,
          ];
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>${title} · ReactPing</title>
    ${ICON_LINKS_HTML}
    <link rel="stylesheet" href="/assets/styles.css" />
  </head>
  <body>
    <header class="site-header wrap"><a class="brand" href="/">ReactPing</a></header>
    <main id="main" class="page wrap">
      ${outcome === "connected" || outcome === "already" ? '<p aria-hidden="true">✅</p>' : ""}
      <h1>${title}</h1>
      <p class="lede">${body}</p>
      <div class="actions">${actions.join("")}</div>
      ${outcome === "connected" ? '<p class="note">Want alerts on your phone even while using desktop Slack? In the Slack mobile app, tap your profile picture → Notifications → Notify me on mobile and choose “Immediately, even if I’m active”. Make sure Slack notifications are enabled on your phone.</p>' : ""}
    </main>
  </body>
</html>
`;
  return new Response(html, { status, headers: { ...HEADERS, ...(cookie ? { "set-cookie": cookie } : {}) } });
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Legacy stats image for existing consumers; the homepage now renders crawlable HTML totals. */
export function statsImage(stats: { workspaces: number; notifications: number }): Response {
  const workspaces = plural(stats.workspaces, "workspace", "workspaces");
  const sent = plural(stats.notifications, "reaction notification", "reaction notifications");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="32" viewBox="0 0 640 32" role="img" aria-label="In ${workspaces}. ${sent} sent.">
  <text x="0" y="22" font-family="Segoe UI, -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif" font-size="18" fill="#44506a">In <tspan font-weight="800" fill="#0f1d3a">${workspaces}</tspan> · <tspan font-weight="800" fill="#0f1d3a">${sent}</tspan> sent</text>
</svg>
`;
  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=60, s-maxage=300, stale-while-revalidate=3600",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}
