import { ErrorCode, LogLevel, WebClient, type Logger, type View, type WebClientOptions } from "@slack/web-api";
import type { SlackMessage } from "./menu.ts";

export const REQUIRED_BOT_SCOPES = ["chat:write", "app_mentions:read", "commands"];
export const BOT_SCOPES = [...REQUIRED_BOT_SCOPES, "users:read"];
export const USER_SCOPES = ["reactions:read"];
export const SLACK_TIMEOUT_MS = 5_000;

/** Slack ID formats, checked before any ID from a request is used. */
export const TEAM_ID = /^T[A-Z0-9]{1,31}$/;
export const USER_ID = /^[UW][A-Z0-9]{1,31}$/;
export const APP_ID = /^A[A-Z0-9]{2,31}$/;
export const CHANNEL_ID = /^[CGD][A-Z0-9]{1,31}$/;
export const TS = /^\d{1,12}\.\d{6}$/;

export type SlackErrorKind = "rate_limited" | "revoked" | "failed";

/** A Slack failure reduced to a code that is safe to log (never a token or payload). */
export class SlackCallError extends Error {
  readonly kind: SlackErrorKind;

  constructor(kind: SlackErrorKind, code: string) {
    super(code);
    this.kind = kind;
  }
}

/** The fields of an oauth.v2.access response ReactPing uses, before any policy checks. */
export interface OAuthResult {
  appId: string | null;
  teamId: string | null;
  enterpriseId: string | null;
  isEnterpriseInstall: boolean;
  botToken: string | null;
  botScopes: string[];
  userId: string | null;
  userToken: string | null;
  userScopes: string[];
  userTokenType: string | null;
}

/** Text of a reacted-to message and how many times each emoji is on it. */
export interface ReactedMessage {
  text: string | null;
  counts: Record<string, number>;
}

export interface WorkspaceMember {
  id: string;
  team?: string;
  admin: boolean;
  active: boolean;
}
export interface WorkspaceMemberPage {
  members: WorkspaceMember[];
  nextCursor?: string;
}
export interface SlackApi {
  workspaceMembers(botToken: string, cursor?: string): Promise<WorkspaceMemberPage>;
  workspaceMember(botToken: string, user: string): Promise<WorkspaceMember>;
  oauthAccess(code: string, redirectUri: string): Promise<OAuthResult>;
  /** Workspace ID and URL that a bot token belongs to. */
  /** The bot's workspace and URL, plus the scopes it holds (from Slack's `x-oauth-scopes` header) when Slack sends them. */
  authTest(botToken: string): Promise<{ teamId: string | null; url: string | null; scopes?: string[] }>;
  postMessage(
    botToken: string,
    channel: string,
    text: string,
    options?: { blocks?: SlackMessage["blocks"]; threadTs?: string },
  ): Promise<void>;
  postEphemeral(
    botToken: string,
    channel: string,
    user: string,
    message: SlackMessage,
    threadTs?: string,
  ): Promise<void>;
  /** Opens a modal; returns its view ID so later pages can update it in place. */
  openView(botToken: string, triggerId: string, view: View): Promise<string | undefined>;
  /** Opens a modal on top of the one the click came from. */
  pushView(botToken: string, triggerId: string, view: View): Promise<void>;
  updateView(botToken: string, viewId: string, view: View): Promise<void>;
  /** Answers through a Slack response URL from a command, button, or modal. */
  respond(
    url: string,
    message: SlackMessage,
    options: { visibility?: "ephemeral" | "in_channel"; replaceOriginal?: boolean },
  ): Promise<void>;
  publishHome(botToken: string, userId: string, view: View): Promise<void>;
  revoke(token: string): Promise<void>;
  /** The reacted-to message (reactions.get with the author's user token), for the DM preview and emoji totals. */
  reactedMessage(userToken: string, channel: string, ts: string): Promise<ReactedMessage>;
}

const REVOKED_ERRORS = new Set([
  "invalid_auth",
  "account_inactive",
  "token_revoked",
  "token_expired",
  "not_authed",
  "user_disabled",
]);

export function classifySlackError(error: unknown): SlackCallError {
  if (error instanceof SlackCallError) return error;
  const e = error as { code?: string; statusCode?: number; data?: { error?: string } };
  switch (e?.code) {
    case ErrorCode.RateLimitedError:
      return new SlackCallError("rate_limited", "ratelimited");
    case ErrorCode.PlatformError: {
      const code = String(e.data?.error ?? "unknown_error").replace(/[^a-z0-9_]/gi, "");
      if (code === "ratelimited" || code === "rate_limited") return new SlackCallError("rate_limited", code);
      return new SlackCallError(REVOKED_ERRORS.has(code) ? "revoked" : "failed", code);
    }
    case ErrorCode.HTTPError:
      return new SlackCallError(e.statusCode === 429 ? "rate_limited" : "failed", `http_${Number(e.statusCode)}`);
    default:
      // Network failures and timeouts: Slack may or may not have acted. Never retried.
      return new SlackCallError("failed", "request_failed");
  }
}

const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  setLevel: () => {},
  getLevel: () => LogLevel.ERROR,
  setName: () => {},
};

const scopes = (value: unknown): string[] =>
  typeof value === "string"
    ? value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

export function createSlackApi(options: {
  clientId: string;
  clientSecret: string;
  fetch?: WebClientOptions["fetch"];
}): SlackApi {
  // Best effort by design: no retries, fail fast, and never log request or response payloads.
  const client = new WebClient(undefined, {
    logger: silentLogger,
    retryConfig: { retries: 0 },
    rejectRateLimitedCalls: true,
    timeout: SLACK_TIMEOUT_MS,
    fetch: options.fetch,
  });

  async function call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw classifySlackError(error);
    }
  }

  const member = (u: {
    id?: string;
    team_id?: string;
    is_admin?: boolean;
    is_owner?: boolean;
    deleted?: boolean;
    is_bot?: boolean;
    is_app_user?: boolean;
  }): WorkspaceMember => ({
    id: u.id ?? "",
    team: u.team_id,
    admin: u.is_admin === true || u.is_owner === true,
    active: !u.deleted && !u.is_bot && !u.is_app_user && u.id !== "USLACKBOT",
  });
  return {
    async workspaceMembers(botToken, cursor) {
      const res = await call(() => client.users.list({ token: botToken, limit: 200, cursor }));
      return { members: (res.members ?? []).map(member), nextCursor: res.response_metadata?.next_cursor || undefined };
    },
    async workspaceMember(botToken, user) {
      const res = await call(() => client.users.info({ token: botToken, user }));
      return member(res.user ?? {});
    },
    async oauthAccess(code, redirectUri) {
      const res = await call(() =>
        client.oauth.v2.access({
          client_id: options.clientId,
          client_secret: options.clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      );
      return {
        appId: text(res.app_id),
        teamId: text(res.team?.id),
        enterpriseId: text(res.enterprise?.id),
        isEnterpriseInstall: res.is_enterprise_install === true,
        botToken: res.token_type === "bot" ? text(res.access_token) : null,
        botScopes: scopes(res.scope),
        userId: text(res.authed_user?.id),
        userToken: text(res.authed_user?.access_token),
        userScopes: scopes(res.authed_user?.scope),
        userTokenType: text(res.authed_user?.token_type),
      };
    },

    async authTest(botToken) {
      const res = await call(() => client.auth.test({ token: botToken }));
      return { teamId: text(res.team_id), url: text(res.url), scopes: res.response_metadata?.scopes };
    },

    async postMessage(botToken, channel, message, options) {
      await call(() =>
        client.chat.postMessage({
          token: botToken,
          channel,
          text: message,
          ...(options?.blocks ? { blocks: options.blocks } : {}),
          ...(options?.threadTs ? { thread_ts: options.threadTs } : {}),
          unfurl_links: false,
          unfurl_media: false,
        }),
      );
    },
    async postEphemeral(botToken, channel, user, message, threadTs) {
      await call(() =>
        client.chat.postEphemeral({
          token: botToken,
          channel,
          user,
          ...message,
          thread_ts: threadTs,
        }),
      );
    },
    async openView(botToken, triggerId, view) {
      return (await call(() => client.views.open({ token: botToken, trigger_id: triggerId, view }))).view?.id;
    },
    async pushView(botToken, triggerId, view) {
      await call(() => client.views.push({ token: botToken, trigger_id: triggerId, view }));
    },
    async updateView(botToken, viewId, view) {
      await call(() => client.views.update({ token: botToken, view_id: viewId, view }));
    },
    async respond(url, message, { visibility, replaceOriginal = false }) {
      const res = await (options.fetch ?? fetch)(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...message,
          response_type: visibility,
          replace_original: replaceOriginal,
          unfurl_links: false,
          unfurl_media: false,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
      });
      // Success is "ok", empty, or JSON with ok: true. Anything else failed; only a short error code is kept.
      const body = (await res.text()).trim();
      let ok = res.ok && (body === "" || body === "ok");
      let code: unknown = body;
      if (body.startsWith("{")) {
        try {
          const json = JSON.parse(body) as { ok?: unknown; error?: unknown };
          ok = res.ok && json.ok === true;
          code = json.error;
        } catch {
          ok = false;
        }
      }
      if (!ok) {
        const short = typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? code : undefined;
        throw new SlackCallError("failed", short ?? `response_failed_${res.status}`);
      }
    },

    async publishHome(botToken, userId, view) {
      await call(() => client.views.publish({ token: botToken, user_id: userId, view }));
    },

    async revoke(token) {
      await call(() => client.auth.revoke({ token }));
    },

    async reactedMessage(userToken, channel, ts) {
      const res = await call(() => client.reactions.get({ token: userToken, channel, timestamp: ts }));
      const counts: Record<string, number> = {};
      for (const r of res.message?.reactions ?? []) if (r.name && r.count) counts[r.name] = r.count;
      return { text: text(res.message?.text), counts };
    },
  };
}
