/**
 * Mentions, `/reactping`, and the menu buttons (issue #5). Identity comes only from Slack's signed team and user
 * fields; replies stay in that workspace. Everything is private to the person who asked (ephemeral, or a DM), even
 * in public channels and for mentions. The one exception is the install card someone chooses to share.
 */
import { createInvites, type Role } from "./invites.ts";
import type { Store } from "./db.ts";
import { log } from "./log.ts";
import {
  commandWord,
  connectPage,
  installCard,
  installLink,
  LOAD_FAILED_MODAL,
  LOADING_MODAL,
  MENU_ACTION,
  MENU_MODAL,
  mainMenu,
  menuModal,
  SHARE_ACTION,
  SHARE_MODAL,
  SHARE_PICK_ACTION,
  SHARED_TEXT,
  sharePage,
  shareResult,
  shareView,
  TEST_ACTION,
  TEST_TEXT,
  testResult,
  type SlackMessage,
} from "./menu.ts";
import { APP_ID, CHANNEL_ID, classifySlackError, TEAM_ID, TS, USER_ID, type SlackApi } from "./slack.ts";

/** Where a request came from: the signed workspace and user, plus where Slack lets ReactPing answer. */
interface Context {
  team: string;
  user: string;
  app?: string;
  channel?: string;
  /** The channel's name when Slack sends one, for the "Post in #channel" button. */
  channelName?: string;
  thread?: string;
  /** Slack's per-request reply URL (commands, buttons). Mentions have none and use the bot token instead. */
  response?: string;
  /** A button on a private menu page: the next page replaces it, so the menu navigates in place. */
  replace?: boolean;
  /** The menu modal (opened from the Home tab) the next page updates in place. */
  view?: string;
  /** Admin Configuration shows for admins, and where admin status needs a reconnect to check. */
  admin?: boolean;
}

export interface Interaction {
  type?: unknown;
  team?: { id?: unknown } | null;
  user?: { id?: unknown; team_id?: unknown; name?: unknown; username?: unknown } | null;
  is_enterprise_install?: unknown;
  api_app_id?: unknown;
  trigger_id?: unknown;
  response_url?: unknown;
  actions?: { action_id?: unknown; value?: unknown }[];
  channel?: { id?: unknown; name?: unknown } | null;
  container?: { channel_id?: unknown; thread_ts?: unknown; is_ephemeral?: unknown } | null;
  message?: { thread_ts?: unknown } | null;
  view?: {
    id?: unknown;
    type?: unknown;
    callback_id?: unknown;
    state?: { values?: { destination?: { conversation?: { selected_conversation?: unknown } } } };
  } | null;
  response_urls?: { channel_id?: unknown; response_url?: unknown }[];
}

export interface MentionEvent {
  user?: unknown;
  text?: unknown;
  channel?: unknown;
  ts?: unknown;
  thread_ts?: unknown;
  bot_id?: unknown;
  subtype?: unknown;
  /** Set for people from another organization in a shared channel; they never get this workspace's menus. */
  user_team?: unknown;
}

const is = (value: unknown, pattern: RegExp): value is string => typeof value === "string" && pattern.test(value);
const opt = (value: unknown, pattern: RegExp) => (is(value, pattern) ? value : undefined);
/** A channel's name, for the "Post in #channel" button. Slack sends placeholders for DMs, group DMs (`mpdm-…`), and some private channels. */
const channelName = (value: unknown) => {
  const name = opt(value, /^[\p{Ll}\p{Lo}\p{N}_.-]{1,80}$/u);
  return !name || name === "directmessage" || name === "privategroup" || name.startsWith("mpdm-") ? undefined : name;
};
const MENU_ACTIONS = new Set<unknown>([TEST_ACTION, SHARE_ACTION, SHARE_PICK_ACTION, ...Object.values(MENU_ACTION)]);

/** The ID of ReactPing's menu modal when the click came from inside it. */
export function menuModalId(payload: Interaction): string | undefined {
  const view = payload.view;
  return view?.type === "modal" && view.callback_id === MENU_MODAL ? opt(view.id, /^V[A-Z0-9]{1,31}$/) : undefined;
}

/** Only Slack's own response hosts, so a forged payload can't turn ReactPing into a request proxy. */
export function responseUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    if (url.origin !== "https://hooks.slack.com" || url.username || url.password || url.search || url.hash)
      return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

export function createEngagement(store: Store, slack: SlackApi, site: string, verification = false) {
  const slashCommand = verification ? "/reactping_test" : "/reactping";
  const invites = createInvites(store, slack, site);
  const failed = (step: string) => (error: unknown) =>
    log("warn", "engagement_failed", { step, error: classifySlackError(error).message });

  /**
   * Slack's response URL can't reliably answer inside a thread (it rejects `thread_ts` from an ephemeral menu with
   * `wrong_thread_ts`), so threads use the bot token. A thread only comes from a mention, so the bot is a member.
   */
  const responseOutsideThread = (ctx: Context) => (ctx.thread ? undefined : ctx.response);
  /** A card posted in someone's DM with ReactPing reaches nobody, so DMs share through the picker instead. */
  const canPostHere = (ctx: Context) => Boolean(ctx.channel && !ctx.channel.startsWith("D"));
  const postIn = (ctx: Context) => (canPostHere(ctx) ? { name: ctx.channelName } : undefined);

  /**
   * Private to the requester. A click from the Home tab updates its menu modal; if that fails (usually because the
   * person closed it), nothing else is sent. A click on a menu page replaces that page; otherwise Slack's ephemeral
   * response, else (or if that fails) an ephemeral bot message, else a DM.
   */
  async function reply(ctx: Context, message: SlackMessage): Promise<void> {
    if (ctx.view) {
      const bot = await store.workspaceBot(ctx.team);
      if (bot) await slack.updateView(bot, ctx.view, menuModal(message)).catch(failed("update_modal"));
      return;
    }
    if (ctx.replace && ctx.response) {
      const replaced = await slack.respond(ctx.response, message, { replaceOriginal: true }).then(
        () => true,
        (error: unknown) => (failed("replace")(error), false),
      );
      if (replaced) return;
    }
    const response = responseOutsideThread(ctx);
    if (response) {
      const sent = await slack.respond(response, message, { visibility: "ephemeral" }).then(
        () => true,
        (error: unknown) => (failed("reply")(error), false),
      );
      if (sent) return;
    }
    const bot = await store.workspaceBot(ctx.team);
    if (bot && ctx.channel) return slack.postEphemeral(bot, ctx.channel, ctx.user, message, ctx.thread);
    if (bot) return slack.postMessage(bot, ctx.user, message.text, { blocks: message.blocks });
    log("info", "engagement_unanswered", { reason: "no_bot_token" });
  }

  async function menu(ctx: Context, help = false): Promise<void> {
    const connected = Boolean(await store.get(ctx.team, ctx.user));
    await reply(ctx, mainMenu(site, ctx.team, { connected, admin: ctx.admin, help }));
  }

  /** Admin Configuration for admins (or Reconnect where admins can't be checked); everyone else gets the menu. */
  async function admin(ctx: Context, role: Role): Promise<void> {
    const page = role === "member" ? undefined : await invites.open(ctx.team, role);
    if (page) return reply(ctx, page);
    await menu(ctx);
  }

  /** Posts the public card, naming the sharer, where they asked. Confirms only after Slack accepted it. */
  async function share(ctx: Context, sharedBy?: string): Promise<void> {
    const card = installCard(site, ctx.team, sharedBy);
    try {
      const response = responseOutsideThread(ctx);
      if (response) await slack.respond(response, card, { visibility: "in_channel" });
      else {
        const bot = await store.workspaceBot(ctx.team);
        if (!bot || !ctx.channel) throw new Error("no_bot_token");
        await slack.postMessage(bot, ctx.channel, card.text, { blocks: card.blocks, threadTs: ctx.thread });
      }
    } catch (error) {
      failed("share")(error);
      return reply(ctx, shareResult(site, ctx.team, false));
    }
    await reply(ctx, shareResult(site, ctx.team, true));
  }

  /** Sends the test DM with the same token real notifications use, and records nothing as a real reaction. */
  async function test(ctx: Context): Promise<void> {
    const installation = await store.get(ctx.team, ctx.user);
    if (!installation) return reply(ctx, connectPage(site, ctx.team, false));
    let sent = true;
    await slack.postMessage(installation.botToken, ctx.user, TEST_TEXT).catch((error: unknown) => {
      failed("test")(error);
      sent = false;
    });
    await reply(ctx, testResult(site, ctx.team, ctx.app, sent));
  }

  async function command(ctx: Context, word: string): Promise<void> {
    const role = await invites.role(ctx.team, ctx.user);
    ctx.admin = role !== "member";
    if (word === "admin") return admin(ctx, role);
    if (word === "share" || word === "invite" || word === "invites")
      return reply(ctx, sharePage(site, ctx.team, postIn(ctx)));
    if (word === "test") return test(ctx);
    if (word === "install")
      return reply(ctx, connectPage(site, ctx.team, Boolean(await store.get(ctx.team, ctx.user))));
    await menu(ctx, word !== "" && word !== "help");
  }

  return {
    /**
     * `app_mention`: Slack only sends it from conversations ReactPing is in. The reply is private to the person who
     * mentioned ReactPing (their own Connect button, or the menu), never public. It stays where the mention was:
     * inside its thread, or inline for a top-level mention. A private reply in a new thread is invisible, because
     * Slack shows no reply indicator for ephemeral-only threads.
     */
    async mention(team: string, event: MentionEvent, app: unknown): Promise<void> {
      if (!is(event.user, USER_ID) || !is(event.channel, CHANNEL_ID) || !is(event.ts, TS)) return;
      if (typeof event.text !== "string" || event.bot_id !== undefined || event.subtype !== undefined) return;
      if (event.user_team !== undefined && event.user_team !== team) return;
      const ctx = { team, user: event.user, channel: event.channel, app: opt(app, APP_ID) };
      await command({ ...ctx, thread: opt(event.thread_ts, TS) }, commandWord(event.text));
    },

    /** `/reactping [install | test | share | admin]`, answered through the command's response URL (works in DMs). */
    async slash(form: URLSearchParams): Promise<void> {
      const team = form.get("team_id");
      const user = form.get("user_id");
      if (form.get("command") !== slashCommand || !is(team, TEAM_ID) || !is(user, USER_ID)) return;
      if (form.get("is_enterprise_install") === "true") return;
      const response = responseUrl(form.get("response_url"));
      if (!response) return;
      const ctx = { team, user, response, channel: opt(form.get("channel_id"), CHANNEL_ID) };
      await command(
        { ...ctx, channelName: channelName(form.get("channel_name")), app: opt(form.get("api_app_id"), APP_ID) },
        commandWord(form.get("text") ?? ""),
      );
    },

    /**
     * Menu buttons and the share modal. Returns true when it handled the payload. Opening the modal is awaited
     * because Slack's trigger_id expires within seconds; everything else runs after the acknowledgement.
     */
    async interaction(payload: Interaction, background: (task: () => Promise<void>) => void): Promise<boolean> {
      const team = payload.team?.id;
      const user = payload.user?.id;
      const userTeam = payload.user?.team_id;
      if (!is(team, TEAM_ID) || !is(user, USER_ID) || payload.is_enterprise_install === true) return false;
      if (userTeam !== undefined && userTeam !== team) return false;
      const ctx: Context = { team, user, app: opt(payload.api_app_id, APP_ID) };

      const sharedBy = [payload.user?.name, payload.user?.username]
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .find((name) => name && name !== user && name.length <= 255);

      if (payload.type === "view_submission" && payload.view?.callback_id === SHARE_MODAL) {
        const destination = payload.view.state?.values?.destination?.conversation?.selected_conversation;
        const target = payload.response_urls?.find((r) => r.channel_id === destination);
        const response = responseUrl(target?.response_url);
        background(async () => {
          // Without a response URL for the chosen conversation there is no private channel to answer on either.
          if (!response) return log("info", "engagement_unanswered", { reason: "no_destination_url" });
          // The confirmation or fallback link appears privately to the sharer in the conversation they chose.
          const posted = await slack
            .respond(response, installCard(site, team, sharedBy), { visibility: "in_channel" })
            .then(
              () => true,
              (error: unknown) => (failed("modal")(error), false),
            );
          const text = posted ? SHARED_TEXT : `Copy this link to share ReactPing: ${installLink(site, team)}`;
          await slack.respond(response, { text }, { visibility: "ephemeral" });
        });
        return true;
      }

      const action = payload.actions?.[0]?.action_id;
      if (payload.type !== "block_actions" || !MENU_ACTIONS.has(action)) return false;
      ctx.channel = opt(payload.channel?.id ?? payload.container?.channel_id, CHANNEL_ID);
      ctx.channelName = channelName(payload.channel?.name);
      ctx.thread = opt(payload.container?.thread_ts ?? payload.message?.thread_ts, TS);
      ctx.response = responseUrl(payload.response_url);
      // Pages are private messages; buttons on other messages (the welcome DM) open a new page below them.
      ctx.replace = payload.container?.is_ephemeral === true;
      ctx.view = menuModalId(payload);
      const trigger = typeof payload.trigger_id === "string" ? payload.trigger_id : undefined;
      const picker = action === SHARE_PICK_ACTION || (action === SHARE_ACTION && !canPostHere(ctx));
      const home = payload.view?.type === "home";
      // Only a modal needs the bot token before the acknowledgement: one indexed read, then one Slack call.
      const bot = picker || home ? await store.workspaceBot(team).catch(failed("bot_lookup")) : undefined;

      // In any DM (including ReactPing's own), the Home tab, or the menu modal, pick where to share instead.
      if (picker) {
        const view = shareView(site, team);
        const opened =
          bot && trigger
            ? await (ctx.view ? slack.pushView(bot, trigger, view) : slack.openView(bot, trigger, view)).then(
                () => true,
                (error: unknown) => (failed("open_modal")(error), false),
              )
            : false;
        if (!opened) background(() => reply(ctx, shareResult(site, team, false)));
        return true;
      }
      // From the Home tab, pages open in a modal. Slack's trigger expires in 3 seconds, before the page can be built
      // (Slack checks, member lists), so a loading modal opens now and the page replaces it after the acknowledgement.
      if (home && bot && trigger)
        ctx.view = await slack.openView(bot, trigger, LOADING_MODAL).catch((error: unknown) => {
          failed("open_menu_modal")(error);
          return undefined;
        });
      background(async () => {
        try {
          const role = await invites.role(team, user);
          ctx.admin = role !== "member";
          if (action === TEST_ACTION) return await test(ctx);
          if (action === SHARE_ACTION) return await share(ctx, sharedBy);
          if (action === MENU_ACTION.share) return await reply(ctx, sharePage(site, team, postIn(ctx)));
          if (action === MENU_ACTION.admin) return await admin(ctx, role);
          await menu(ctx);
        } catch (error) {
          // Never leave a modal stuck on "Loading…": reuse the token that opened it, since the store may be what failed.
          const token = ctx.view && (bot ?? (await store.workspaceBot(team).catch(() => undefined)));
          if (ctx.view && token)
            await slack.updateView(token, ctx.view, LOAD_FAILED_MODAL).catch(failed("update_modal"));
          throw error;
        }
      });
      return true;
    },
  };
}
