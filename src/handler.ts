import { createInvites } from "./invites.ts";
import type { Config } from "./config.ts";
import { deriveKey, hmac, safeEqual } from "./crypto.ts";
import type { FeedbackSource, Installation, ReactionOutcome, Store } from "./db.ts";
import { log } from "./log.ts";
import {
  DISCONNECT_ACTION,
  escapeMrkdwn,
  homeView,
  messageLink,
  messagePreview,
  parseWorkspaceUrl,
  reactionNotification,
  announcementMessage,
  MUTE_ACTION,
  MUTED_TEXT,
  upgradeBlocks,
  welcomeText,
} from "./messages.ts";
import { createOAuthState, OAUTH_STATE_TTL_SECONDS, verifyOAuthState } from "./oauth-state.ts";
import { createEngagement, responseUrl, type Interaction, type MentionEvent } from "./engagement.ts";
import { installLink, welcomeMenu } from "./menu.ts";
import { resultPage, statsImage } from "./pages.ts";
import {
  APP_ID,
  BOT_SCOPES,
  REQUIRED_BOT_SCOPES,
  classifySlackError,
  SlackCallError,
  TEAM_ID,
  USER_ID,
  USER_SCOPES,
  type OAuthResult,
  type SlackApi,
} from "./slack.ts";

export interface Deps {
  config: Config;
  store: Store;
  slack: SlackApi;
  /** Runs work after the response is sent (on Vercel: start it and hand the promise to waitUntil). */
  background: (task: () => Promise<unknown>) => void;
  /** Posts to the operator's alerts channel; omitted when no webhook is configured. */
  alert?: (text: string) => Promise<void>;
  /** Records a completed install in website analytics, given the request's Cookie header; omitted when off. */
  analytics?: (cookieHeader: string | null) => Promise<void>;
  now?: () => number;
}

/** The same failure alerts at most once per 30 minutes per instance, so an outage doesn't flood the channel. */
const ALERT_REPEAT_MS = 30 * 60_000;
/** Reconnect reminders for workspaces missing newer scopes: at most this many per person, this far apart. */
const RECONNECT_PROMPTS = 2;
const RECONNECT_GAP_MS = 7 * 24 * 3_600_000;

export type Handler = (request: Request) => Promise<Response>;

/** Slack signs requests with a timestamp; older or future ones are rejected (replay window). */
const MAX_SKEW_SECONDS = 5 * 60;
/** Events and interaction payloads are small; the Home view in block_actions payloads is the largest part. */
export const MAX_BODY_BYTES = 256 * 1024;

const REACTION = /^[a-z0-9_+'\-:]{1,100}$/;
const OAUTH_CODE = /^[A-Za-z0-9._-]{1,256}$/;

const NO_STORE = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

/** Prefixes an object's keys, for flat log fields. */
const prefix = (p: string, o: Record<string, number>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [p + k, v]));

/** Logs a failed step by its Slack error code only, and yields undefined so the caller can carry on. */
const failedStep = (step: string) => (error: unknown) => {
  // Slack client errors carry a "slack_*" code; anything else (a database error) logs its name, not "request_failed".
  const fromSlack = error instanceof SlackCallError || String((error as { code?: unknown })?.code).startsWith("slack_");
  log("warn", "step_failed", { step, error: fromSlack ? classifySlackError(error).message : (error as Error)?.name });
  return undefined;
};

function plain(status: number, body = ""): Response {
  return new Response(body, { status, headers: { ...NO_STORE, "content-type": "text/plain; charset=utf-8" } });
}

export function verifySlackSignature(
  signingSecret: string,
  rawBody: string,
  timestamp: string | null,
  signature: string | null,
  nowMs: number,
): boolean {
  if (!timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > MAX_SKEW_SECONDS) return false;
  return safeEqual(`v0=${hmac(signingSecret, `v0:${timestamp}:${rawBody}`, "hex")}`, signature);
}

/** Reads the raw body (needed byte-for-byte for the signature), refusing anything over `limit`. */
export async function readBody(request: Request, limit = MAX_BODY_BYTES): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > limit) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

interface SlackEvent extends MentionEvent {
  type?: unknown;
  reaction?: unknown;
  item_user?: unknown;
  item?: { type?: unknown; channel?: unknown; ts?: unknown };
  tab?: unknown;
  tokens?: { oauth?: unknown; bot?: unknown };
}

const MAX_FEEDBACK = 5000;
/** OAuth errors meaning the workspace needs an admin to approve ReactPing first (flow 9). */
const ADMIN_APPROVAL = new Set(["app_not_admin_approved", "admin_approval_required"]);
/** utm_medium values on ReactPing's own Slack links to the feedback form (see feedbackLink). */
const SLACK_FEEDBACK_MEDIUMS = new Map<string, FeedbackSource>([
  ["welcome_dm", "slack_welcome"],
  ["home_tab", "slack_home"],
  ["slack_menu", "slack_menu"],
]);
/** Trimmed text, or undefined when blank; cut to `max` characters. */
const field = (value: unknown, max: number): string | undefined => {
  const text = typeof value === "string" ? value.trim().slice(0, max) : "";
  return text || undefined;
};

/** The four Slack routes. With `deps` null (missing or invalid configuration) every route fails closed. */
export function createHandler(deps: Deps | null): Handler {
  if (!deps) return async () => plain(503, "not_configured");
  const { config, store, slack } = deps;
  const now = deps.now ?? Date.now;
  const stateKey = deriveKey(config.encryptionKey, "oauth-state");
  const secure = config.siteUrl.startsWith("https://");
  // __Host- requires Secure and Path=/ and forbids Domain, so no other host can plant or read the cookie.
  const cookieName = secure ? "__Host-reactping_oauth" : "reactping_oauth";
  const redirectUri = `${config.siteUrl}/api/slack/oauth/callback`;
  const siteHost = new URL(config.siteUrl).host;
  const lastAlert = new Map<string, number>();
  const invites = createInvites(store, slack, config.siteUrl);
  const engagement = createEngagement(store, slack, config.siteUrl);

  /** Sends an operator alert after the response; `key` limits repeats of the same failure. */
  function alertOps(text: string, key?: string): void {
    if (!deps!.alert) return;
    if (key) {
      if (now() - (lastAlert.get(key) ?? -Infinity) < ALERT_REPEAT_MS) return;
      lastAlert.set(key, now());
    }
    background("alert", () => deps!.alert!(text));
  }

  function stateCookie(value: string, maxAge: number): string {
    return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
  }

  /** Runs after the response; failures are logged by name only. */
  function background(name: string, task: () => Promise<unknown>): void {
    deps!.background(() =>
      task().catch((error: unknown) =>
        log("error", "background_failed", {
          task: name,
          error: error instanceof SlackCallError ? error.message : (error as Error)?.name,
        }),
      ),
    );
  }

  async function home(installation: Pick<Installation, "botToken" | "userId" | "teamId">, connected: boolean) {
    const includeSelfReactions = config.selfReactionTeams.includes(installation.teamId);
    // Slack only grants scopes added after install when someone reconnects, so workspaces installed before
    // mentions and /reactping get a reconnect prompt. Checked live with the workspace's newest bot token, so it
    // disappears for everyone once anyone reconnects. A failed check is logged and simply omits the prompt.
    let scopes: string[] | undefined;
    if (connected) {
      try {
        const bot = (await store.workspaceBot(installation.teamId)) ?? installation.botToken;
        scopes = (await slack.authTest(bot)).scopes;
      } catch (error) {
        log("warn", "home_scope_check_failed", { error: classifySlackError(error).message });
      }
    }
    const upgrade = scopes !== undefined && REQUIRED_BOT_SCOPES.some((scope) => !scopes.includes(scope));
    const reconnectUrl = upgrade ? installLink(config.siteUrl, installation.teamId) : undefined;
    await slack.publishHome(
      installation.botToken,
      installation.userId,
      homeView({ connected, siteUrl: config.siteUrl, includeSelfReactions, reconnectUrl }),
    );
  }

  /** Verifies Slack's signature over the exact raw body. Returns the body, or the error response. */
  async function signedBody(request: Request): Promise<string | Response> {
    const raw = await readBody(request);
    if (raw === null) return plain(413, "too_large");
    const ok = verifySlackSignature(
      config.slackSigningSecret,
      raw,
      request.headers.get("x-slack-request-timestamp"),
      request.headers.get("x-slack-signature"),
      now(),
    );
    return ok ? raw : plain(401, "invalid_signature");
  }

  // Install

  function install(request: Request): Response {
    const hint = new URL(request.url).searchParams.get("team");
    if (hint !== null && !TEAM_ID.test(hint)) return plain(400, "invalid_workspace");
    // The state cookie is host-only, so the flow must start on the host Slack redirects back to.
    // Next can build request.url from its own listener (localhost), so trust the Host header the client sent.
    if ((request.headers.get("host") ?? new URL(request.url).host) !== siteHost) {
      return new Response(null, {
        status: 302,
        headers: { ...NO_STORE, location: `${config.siteUrl}/api/slack/install${hint ? `?team=${hint}` : ""}` },
      });
    }
    const { state, cookie } = createOAuthState(stateKey, now());
    const authorize = new URL("https://slack.com/oauth/v2/authorize");
    authorize.searchParams.set("client_id", config.slackClientId);
    authorize.searchParams.set("scope", BOT_SCOPES.join(","));
    authorize.searchParams.set("user_scope", USER_SCOPES.join(","));
    authorize.searchParams.set("redirect_uri", redirectUri);
    authorize.searchParams.set("state", state);
    // Only a hint: Slack may authorize a different workspace, and the callback trusts Slack's answer, not this.
    if (hint) authorize.searchParams.set("team", hint);
    return new Response(null, {
      status: 302,
      headers: { ...NO_STORE, location: authorize.href, "set-cookie": stateCookie(cookie, OAUTH_STATE_TTL_SECONDS) },
    });
  }

  /** Revokes a user grant from a rejected install, unless it is the grant an existing installation still uses. */
  async function revokeRejectedGrant(result: OAuthResult): Promise<void> {
    if (!result.userToken) return;
    if (result.teamId && result.userId && TEAM_ID.test(result.teamId) && USER_ID.test(result.userId)) {
      const existing = await store.get(result.teamId, result.userId);
      if (existing?.userToken === result.userToken) return;
    }
    await slack.revoke(result.userToken).catch((error: unknown) => {
      log("warn", "revoke_failed", { error: classifySlackError(error).message });
    });
  }

  async function callback(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const clear = stateCookie("", 0);
    const page = (
      status: number,
      outcome: Parameters<typeof resultPage>[0],
      link?: { appId: string; teamId: string },
    ) => resultPage(outcome, status, clear, link);

    // Wrong browser, expired, forged, or tampered state all look the same.
    if (!verifyOAuthState(stateKey, readCookie(request, cookieName), url.searchParams.get("state"), now())) {
      return page(400, "expired");
    }
    const error = url.searchParams.get("error");
    if (error && ADMIN_APPROVAL.has(error)) return page(403, "approval");
    if (error) return page(error === "access_denied" ? 200 : 400, error === "access_denied" ? "cancelled" : "failed");
    const code = url.searchParams.get("code");
    if (!code || !OAUTH_CODE.test(code)) return page(400, "failed");

    let result: OAuthResult;
    try {
      result = await slack.oauthAccess(code, redirectUri);
    } catch (e) {
      const failure = classifySlackError(e);
      if (ADMIN_APPROVAL.has(failure.message)) return page(403, "approval");
      log("warn", "oauth_exchange_failed", { error: failure.message });
      return page(502, "failed");
    }

    if (result.isEnterpriseInstall || result.enterpriseId) {
      await revokeRejectedGrant(result);
      return page(400, "enterprise");
    }
    const { teamId, userId, botToken, userToken } = result;
    if (
      !teamId ||
      !TEAM_ID.test(teamId) ||
      !userId ||
      !USER_ID.test(userId) ||
      !botToken ||
      !userToken ||
      result.userTokenType !== "user"
    ) {
      log("warn", "oauth_incomplete");
      await revokeRejectedGrant(result);
      return page(502, "failed");
    }
    if (
      !USER_SCOPES.every((s) => result.userScopes.includes(s)) ||
      !REQUIRED_BOT_SCOPES.every((s) => result.botScopes.includes(s))
    ) {
      await revokeRejectedGrant(result);
      return page(400, "scopes");
    }

    let workspaceUrl: string | null = null;
    try {
      const identity = await slack.authTest(botToken);
      if (identity.teamId === teamId) workspaceUrl = parseWorkspaceUrl(identity.url);
    } catch (e) {
      log("warn", "auth_test_failed", { error: classifySlackError(e).message });
    }
    if (!workspaceUrl) {
      await revokeRejectedGrant(result);
      return page(502, "failed");
    }

    const existing = await store.get(teamId, userId);
    const installation = await store.upsert({ teamId, userId, workspaceUrl, botToken, userToken });
    // The grant carries every scope (checked above), and bot scopes belong to the workspace, so this marks the whole
    // workspace up to date and stops its reconnect reminders.
    background("scopes", () => store.setBotScopes(teamId, result.botScopes, REQUIRED_BOT_SCOPES));
    const appId = result.appId && APP_ID.test(result.appId) ? result.appId : null;
    const destination = appId ? { appId, teamId } : undefined;
    // Reconnecting refreshes the tokens without a second welcome DM (flow 7).
    if (existing) {
      background("home", () => home(installation, true));
      return page(200, "already", destination);
    }
    log("info", "installation_connected", { teamId });
    if (deps!.analytics) background("analytics", () => deps!.analytics!(request.headers.get("cookie")));
    background("activity", () => store.recordActivity(teamId, "connected"));
    background("welcome", async () => {
      const welcome = welcomeMenu(config.siteUrl, welcomeText(config.siteUrl));
      await slack.postMessage(installation.botToken, installation.userId, welcome.text, { blocks: welcome.blocks });
      await home(installation, true);
      await invites.welcome(installation.teamId, installation.userId, installation.botToken);
    });
    return page(200, "connected", destination);
  }

  // Events

  async function events(request: Request): Promise<Response> {
    const raw = await signedBody(request);
    if (raw instanceof Response) return raw;
    let body: { type?: unknown; challenge?: unknown; team_id?: unknown; event?: SlackEvent; api_app_id?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      return plain(400, "invalid_json");
    }
    if (body.type === "url_verification" && typeof body.challenge === "string" && body.challenge.length <= 200) {
      return plain(200, body.challenge);
    }
    const teamId = body.team_id;
    const event = body.event;
    if (body.type !== "event_callback" || typeof teamId !== "string" || !TEAM_ID.test(teamId) || !event) {
      return plain(200);
    }

    // Lifecycle cleanup is idempotent and runs before the 200, so Slack's retries are welcome here.
    // Activity is recorded only for rows actually deleted, so a retried event never counts twice.
    if (event.type === "app_uninstalled") {
      const removed = await store.deleteTeam(teamId);
      log("info", "app_uninstalled", { teamId, installations: removed });
      background("activity", () => store.recordActivity(teamId, "uninstalled", removed));
      return plain(200);
    }
    if (event.type === "tokens_revoked") {
      // A revoked bot token means nobody in the workspace can be DMed; revoked user tokens stop those users only.
      const botRevoked = strings(event.tokens?.bot).length > 0;
      const removed = botRevoked
        ? await store.deleteTeam(teamId)
        : await store.deleteUsers(
            teamId,
            strings(event.tokens?.oauth).filter((id) => USER_ID.test(id)),
          );
      log("info", "tokens_revoked", { teamId, installations: removed });
      background("activity", () => store.recordActivity(teamId, botRevoked ? "uninstalled" : "disconnected", removed));
      return plain(200);
    }

    // Notifications are best effort: acknowledge now, work after the response, never act on a retry.
    if (request.headers.has("x-slack-retry-num")) {
      log("info", "retry_ignored", { reason: (request.headers.get("x-slack-retry-reason") ?? "").slice(0, 40) });
      // Counted so slow responses (Slack retries after 3 seconds) show up in /api/health.
      if (event.type === "reaction_added") background("retry", () => store.countOutcome("retry"));
      return plain(200);
    }
    if (event.type === "team_join") {
      const person = event.user as unknown as { id?: unknown };
      if (typeof person?.id === "string" && USER_ID.test(person.id))
        background("invite_join", () => invites.joined(teamId, person.id as string));
    } else if (event.type === "reaction_added") background("reaction", () => notify(teamId, event));
    else if (event.type === "app_home_opened") background("home", () => openHome(teamId, event));
    else if (event.type === "app_mention")
      background("mention", () => engagement.mention(teamId, event, body.api_app_id));
    return plain(200);
  }

  /**
   * Where the form was opened from. With no client code, the form can't copy its own URL's UTM tags into a
   * field; instead the browser's Referer (the form page's full URL under strict-origin-when-cross-origin) carries
   * them. Anything else, including a missing or foreign Referer, counts as the website.
   */
  function feedbackSource(referer: string | null): FeedbackSource {
    if (!URL.canParse(referer ?? "")) return "website";
    const url = new URL(referer!);
    if (url.host !== siteHost || url.searchParams.get("utm_source") !== "slack") return "website";
    return SLACK_FEEDBACK_MEDIUMS.get(url.searchParams.get("utm_medium") ?? "") ?? "website";
  }

  /** The website's feedback form: a plain HTML POST, no client code. Name and email are optional. */
  async function websiteFeedback(request: Request): Promise<Response> {
    const raw = await readBody(request, 32 * 1024);
    if (raw === null) return plain(413, "too_large");
    const form = new URLSearchParams(raw);
    const message = field(form.get("message"), MAX_FEEDBACK);
    if (!message) return plain(400, "message_required");
    const source = feedbackSource(request.headers.get("referer"));
    await store.saveFeedback({
      source,
      message,
      name: field(form.get("name"), 100),
      email: field(form.get("email"), 254),
    });
    log("info", "feedback_saved", { source });
    const email = field(form.get("email"), 254);
    const quoted = escapeMrkdwn(message).replace(/\n/g, "\n>");
    alertOps(`New ReactPing feedback (${source})${email ? ` from ${escapeMrkdwn(email)}` : ""}:\n>${quoted}`);
    return resultPage("feedback", 200, "");
  }

  /** Handles one reaction, then logs and counts what happened so outages show up in /api/health. */
  async function notify(teamId: string, event: SlackEvent): Promise<void> {
    let outcome: ReactionOutcome;
    try {
      outcome = await deliver(teamId, event);
    } catch (error) {
      outcome = `error:${
        String((error as Error)?.name)
          .replace(/[^A-Za-z]/g, "")
          .slice(0, 60) || "Error"
      }`;
      log("error", "notify_error", { error: outcome });
    }
    log("info", "reaction", { teamId, outcome });
    if (/^(failed|error):/.test(outcome)) {
      alertOps(`ReactPing DM ${outcome} in workspace ${teamId}. See "When DMs go missing" in docs/setup.md.`, outcome);
    }
    await store.countOutcome(outcome);
  }

  async function deliver(teamId: string, event: SlackEvent): Promise<ReactionOutcome> {
    const { item, user: reactorId, item_user: authorId, reaction } = event;
    if (item?.type !== "message" || typeof item.channel !== "string" || typeof item.ts !== "string") return "ignored";
    if (typeof reactorId !== "string" || !USER_ID.test(reactorId)) return "ignored";
    if (typeof authorId !== "string" || !USER_ID.test(authorId)) return "ignored";
    if (typeof reaction !== "string" || !REACTION.test(reaction)) return "ignored";
    if (reactorId === authorId && !config.selfReactionTeams.includes(teamId)) return "self";

    // Only the message author's own installation in this same workspace is ever notified.
    const installation = await store.get(teamId, authorId);
    if (!installation) return "not_connected";
    const link = messageLink(installation.workspaceUrl, item.channel, item.ts);
    if (!link) return "ignored";
    // The preview and total are optional: any failure to fetch them sends the plain notification. Never stored or logged.
    const message = await slack.reactedMessage(installation.userToken, item.channel, item.ts).catch(() => null);
    const preview = messagePreview(message?.text ?? null);
    const total = message?.counts[reaction];
    try {
      await slack.postMessage(
        installation.botToken,
        installation.userId,
        reactionNotification(reactorId, reaction, link, preview, total),
      );
    } catch (error) {
      const failure = classifySlackError(error);
      log("warn", "notify_failed", { error: failure.message });
      // Dead credentials: drop the row, unless the user reinstalled while this request was in flight.
      if (failure.kind === "revoked" && (await store.deleteIfUnchanged(installation))) {
        await store.recordActivity(teamId, "disconnected");
      }
      return `failed:${failure.message.slice(0, 60)}`;
    }
    await store.countNotification();
    return "sent";
  }

  /** Daily Vercel Cron: reconnect reminders, then any due announcement. Off without CRON_SECRET; counts only. */
  async function daily(request: Request): Promise<Response> {
    const secret = config.cronSecret;
    if (!secret || !safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
      return plain(401, "unauthorized");
    }
    // Each step is isolated, so a failure in one never skips the other.
    const step = <T>(name: string, task: () => Promise<T>) => task().catch(failedStep(name));
    const totals = {
      reconnect: (await step("daily_reconnect", reconnectReminders)) ?? null,
      announcement: (await step("daily_announcement", announce)) ?? null,
      invites: (await step("daily_invites", () => invites.daily())) ?? null,
    };
    log("info", "daily_cron", { ...totals.reconnect, ...prefix("announcement_", totals.announcement ?? {}) });
    // A failed step still lets the other run, but fails the request so Vercel Cron shows the run as failed.
    const status = totals.invites && totals.reconnect && totals.announcement ? 200 : 500;
    return new Response(JSON.stringify(totals), { status, headers: { "content-type": "application/json" } });
  }

  /**
   * Records each workspace's bot scopes (so a SQL query shows who still needs to reconnect) and DMs people in
   * workspaces missing newer scopes a reconnect link, at most twice and a week apart.
   */
  async function reconnectReminders() {
    const totals = { workspaces: 0, outdated: 0, sent: 0, failed: 0 };
    // Workspaces run in parallel so a few slow Slack calls can't use up the function's time limit.
    const remind = async (teamId: string) => {
      totals.workspaces++;
      const bot = await store.workspaceBot(teamId);
      const scopes = bot
        ? await slack.authTest(bot).then((r) => r.scopes, failedStep("reconnect_scope_check"))
        : undefined;
      if (!scopes) return;
      await store.setBotScopes(teamId, scopes, REQUIRED_BOT_SCOPES);
      if (REQUIRED_BOT_SCOPES.every((scope) => scopes.includes(scope))) return;
      totals.outdated++;
      const link = installLink(config.siteUrl, teamId);
      const text = `New: mention @ReactPing or type /reactping to send yourself a test notification or share ReactPing with teammates. Reconnect to turn it on: ${link}`;
      // Claimed before sending, so a failed DM uses up that reminder; the follow-up still comes a week later.
      for (const person of await store.claimReconnectPrompts(
        teamId,
        REQUIRED_BOT_SCOPES,
        RECONNECT_PROMPTS,
        RECONNECT_GAP_MS,
      )) {
        await slack.postMessage(person.botToken, person.userId, text, { blocks: upgradeBlocks(link) }).then(
          () => totals.sent++,
          (error: unknown) => (failedStep("reconnect_dm")(error), totals.failed++),
        );
      }
    };
    await Promise.all((await store.teams()).map(remind));
    return totals;
  }

  /**
   * DMs the newest due announcement once to everyone connected before it was created who hasn't muted them.
   * Claimed before sending, so overlapping runs can't double-send and a failed DM isn't retried.
   */
  async function announce() {
    const totals = { id: 0, sent: 0, failed: 0 };
    const announcement = await store.dueAnnouncement();
    if (!announcement) return totals;
    totals.id = announcement.id;
    const message = announcementMessage(announcement.text);
    const people = await store.claimAnnouncement(announcement.id, announcement.createdAt);
    await Promise.all(
      people.map((person) =>
        slack.postMessage(person.botToken, person.userId, message.text, { blocks: message.blocks }).then(
          () => totals.sent++,
          (error: unknown) => (failedStep("announcement_dm")(error), totals.failed++),
        ),
      ),
    );
    return totals;
  }

  /**
   * Outage summary for the "When DMs go missing" runbook: 503 when any DM failed in the last 2 hours, or when no
   * reaction events arrived in 24 hours (Slack stopped sending them). Totals only, nothing about who or where.
   */
  async function health(): Promise<Response> {
    const { day, recent } = await store.outcomes();
    const events = Object.values(day).reduce((a, b) => a + b, 0);
    const recentFailures = Object.entries(recent)
      .filter(([outcome]) => /^(failed|error):/.test(outcome))
      .reduce((sum, [, count]) => sum + count, 0);
    const problem = recentFailures > 0 ? "notifications_failing" : events === 0 ? "no_events_24h" : null;
    return new Response(JSON.stringify({ ok: !problem, problem, last24h: day }), {
      status: problem ? 503 : 200,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }

  async function openHome(teamId: string, event: SlackEvent): Promise<void> {
    if (event.tab !== "home" || typeof event.user !== "string" || !USER_ID.test(event.user)) return;
    const installation = await store.get(teamId, event.user);
    if (installation) await home(installation, true);
  }

  // Interactions

  async function commands(request: Request): Promise<Response> {
    const raw = await signedBody(request);
    if (raw instanceof Response) return raw;
    // An empty 200 acknowledges within Slack's deadline; the reply goes to the command's response URL.
    background("command", () => engagement.slash(new URLSearchParams(raw)));
    return plain(200);
  }

  async function interactions(request: Request): Promise<Response> {
    const raw = await signedBody(request);
    if (raw instanceof Response) return raw;
    let payload: Interaction;
    try {
      payload = JSON.parse(new URLSearchParams(raw).get("payload") ?? "");
    } catch {
      return plain(400, "invalid_payload");
    }
    // Identity comes only from Slack's signed team and user fields, never from the button's value.
    const teamId = payload.team?.id;
    const userId = payload.user?.id;
    const userTeam = payload.user?.team_id;
    const valid =
      payload.type === "block_actions" &&
      payload.is_enterprise_install !== true &&
      typeof teamId === "string" &&
      TEAM_ID.test(teamId) &&
      typeof userId === "string" &&
      USER_ID.test(userId) &&
      (userTeam === undefined || userTeam === teamId);
    const inviteAction = payload.actions?.[0]?.action_id;
    if (valid && typeof inviteAction === "string" && inviteAction.startsWith("rp_invite_")) {
      background("invite_action", () => invites.action(teamId, userId, inviteAction));
      return plain(200);
    }
    if (valid && payload.actions?.some((a) => a.action_id === MUTE_ACTION)) {
      await store.muteAnnouncements(teamId, userId);
      const response = responseUrl(payload.response_url);
      if (response)
        background("mute", () => slack.respond(response, { text: MUTED_TEXT }, { visibility: "ephemeral" }));
      return plain(200);
    }
    if (!valid || !payload.actions?.some((a) => a.action_id === DISCONNECT_ACTION)) {
      await engagement.interaction(payload, (task) => background("engagement", task));
      return plain(200);
    }

    // Local deletion first, so delivery stops even if Slack is slow or the revoke fails.
    const removed = await store.delete(teamId, userId);
    log("info", "installation_disconnected", { teamId, found: Boolean(removed) });
    if (removed) {
      background("disconnect", () => afterDisconnect(removed));
      background("activity", () => store.recordActivity(teamId, "disconnected"));
    }
    return plain(200);
  }

  async function afterDisconnect(removed: Installation): Promise<void> {
    // A quick reinstall can return the same user token; never revoke or overwrite a fresh installation.
    if (await store.get(removed.teamId, removed.userId)) return;
    try {
      await slack.revoke(removed.userToken);
    } catch (error) {
      log("warn", "revoke_failed", { error: classifySlackError(error).message });
    }
    // The bot token is shared by everyone in the workspace, so it is never revoked here.
    await home(removed, false);
  }

  async function route(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    switch (`${request.method} ${path}`) {
      case "GET /api/slack/install":
        return install(request);
      case "GET /api/slack/oauth/callback":
        return callback(request);
      case "POST /api/slack/events":
        return events(request);
      case "POST /api/slack/commands":
        return commands(request);
      case "POST /api/slack/interactions":
        return interactions(request);
      case "POST /api/feedback":
        return websiteFeedback(request);
      case "GET /api/stats":
        return statsImage(await store.stats());
      case "GET /api/health":
        return health();
      case "GET /api/cron/daily":
        return daily(request);
      default:
        return plain(404, "not_found");
    }
  }

  return async (request) => {
    try {
      return await route(request);
    } catch (error) {
      log("error", "request_failed", { path: new URL(request.url).pathname, error: (error as Error)?.name });
      return plain(500, "internal_error");
    }
  };
}
