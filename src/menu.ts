/** Block Kit for the in-Slack menu (issue #5, December 2026 redesign). Pure builders: copy, labels, and order live here. */
import type { View } from "@slack/web-api";

export type Block = View["blocks"][number];
/** A legacy attachment, used only for its colored left bar around Block Kit blocks. */
export type Attachment = { color: string; fallback: string; blocks: Block[] };
export type SlackMessage = { text?: string; blocks?: Block[]; attachments?: Attachment[] };

export const TEST_ACTION = "rp_test";
/** Posts the install card where the menu is, or opens the picker in a DM. Also on older welcome DMs. */
export const SHARE_ACTION = "rp_share";
export const SHARE_PICK_ACTION = "rp_share_pick";
export const SHARE_MODAL = "rp_share_destination";
/** Menu navigation buttons. */
export const MENU_ACTION = { main: "rp_menu_main", share: "rp_menu_share", admin: "rp_menu_admin" } as const;
export const TEST_TEXT =
  "🧪 *Test notification*\n\nSomeone reacted 🎉 to your message.\n\nThis is what your future reaction notifications will look like.";
export const SHARED_TEXT = "✅ Shared successfully!";
/** The website's logo blue. */
export const BRAND_COLOR = "#1f4bff";

export const section = (text: string): Block => ({ type: "section", text: { type: "mrkdwn", text } });
export const context = (text: string): Block => ({ type: "context", elements: [{ type: "mrkdwn", text }] });
const availability = context("Free · Already available in this workspace");
/** One button per actions block, so Slack stacks them vertically like the approved mock. */
export function button(text: string, action_id: string, extra: { url?: string; style?: "primary" } = {}): Block {
  return { type: "actions", elements: [{ type: "button", text: { type: "plain_text", text }, action_id, ...extra }] };
}
export const mainMenuButton = () => button("← Main menu", MENU_ACTION.main);

/** A workspace hint for Slack's OAuth screen; Slack treats it as a preference, and the callback trusts only Slack's answer. */
export const installLink = (site: string, team: string) => `${site}/api/slack/install?team=${team}`;
/**
 * The website feedback form, linked from Slack. UTM tags say which Slack message it was opened from; the form's
 * handler reads them back from the Referer, so feedback from Slack can be told apart from direct website visits.
 */
export const feedbackLink = (site: string, medium: "welcome_dm" | "slack_menu" | "home_tab") =>
  `${site}/feedback?utm_source=slack&utm_medium=${medium}`;
const connect = (site: string, team: string, label = "Connect ReactPing") =>
  button(label, "rp_connect", { url: installLink(site, team), style: "primary" });

/** The command list on every menu page and the Home tab; `admin` only for people who can open it. */
export function commandsLine(admin: boolean): string {
  return `/reactping test · share · ${admin ? "admin · " : ""}install`;
}

/**
 * Every menu page: a header, the page's blocks, and a footer listing commands and links, inside one attachment
 * whose brand-color bar marks it as ReactPing's menu. No top-level text: Slack would show it above the bar. The
 * attachment's fallback is what notifications and screen readers get.
 */
export function page(
  site: string,
  title: string,
  blocks: Block[],
  options: { fallback: string; admin?: boolean },
): SlackMessage {
  const footer = context(
    `Commands: \`${commandsLine(options.admin ?? false)}\` · <${site}/help|Help> · <${site}/changelog|Changelog>`,
  );
  return {
    attachments: [
      {
        color: BRAND_COLOR,
        fallback: options.fallback,
        blocks: [
          { type: "header", text: { type: "plain_text", text: title } },
          { type: "divider" },
          ...blocks,
          { type: "divider" },
          footer,
        ],
      },
    ],
  };
}

/** The public card: generic copy only, so any teammate who clicks starts OAuth for their own account. */
export function installCard(site: string, team: string): SlackMessage {
  return {
    text: "Never miss a reaction 🔔 Get a DM whenever someone reacts to your Slack messages.",
    blocks: [
      section("*Never miss a reaction 🔔*\n\nGet a DM whenever someone reacts to your Slack messages."),
      connect(site, team),
      availability,
    ],
  };
}

/** The connect page: the menu for people not connected yet, and `/reactping install` for everyone. */
export function connectPage(site: string, team: string, connected: boolean, admin = false): SlackMessage {
  const text = connected
    ? "You're already connected. Connect again when ReactPing asks you to reconnect, for example to turn on a new feature."
    : "Hey! 👋 I send you a DM whenever someone reacts to your Slack messages.\n\nYou're not connected yet. Connect your account to get started!";
  return page(
    site,
    "Connect ReactPing",
    [
      section(text),
      connect(site, team),
      connected ? mainMenuButton() : button("Give feedback", "rp_feedback", { url: feedbackLink(site, "slack_menu") }),
      ...(connected ? [] : [availability]),
    ],
    { fallback: text, admin },
  );
}

/** The private menu for a mention or `/reactping`; `help` answers an unrecognized command. */
export function mainMenu(
  site: string,
  team: string,
  options: { connected: boolean; admin?: boolean; help?: boolean },
): SlackMessage {
  const admin = options.admin ?? false;
  if (!options.connected) return connectPage(site, team, false, admin);
  const text = options.help
    ? "I didn't recognize that. Here's what I can help you with:"
    : "✅ You're connected!\nI'll notify you whenever someone reacts to your messages.";
  return page(
    site,
    "ReactPing menu",
    [
      section(text),
      button("Send test notification", TEST_ACTION),
      button("Share ReactPing", MENU_ACTION.share),
      ...(admin ? [button("Admin Configuration", MENU_ACTION.admin)] : []),
      button("Give feedback", "rp_feedback", { url: feedbackLink(site, "slack_menu") }),
    ],
    { fallback: text, admin },
  );
}

/**
 * The share page. Posting the card here is offered only outside DMs: a card in someone's own DM with ReactPing
 * reaches nobody. The link is plain text so it can be selected and copied; Slack buttons can't copy.
 */
export function sharePage(site: string, team: string, canPostHere: boolean, admin = false): SlackMessage {
  const text = "Send teammates a card they can use to connect their own account.";
  return page(
    site,
    "Share ReactPing",
    [
      section(text),
      ...(canPostHere ? [button("Post in this channel", SHARE_ACTION, { style: "primary" })] : []),
      button("Send to someone…", SHARE_PICK_ACTION),
      section(`*Install link*\n${installLink(site, team)}`),
      mainMenuButton(),
    ],
    { fallback: text, admin },
  );
}

/** After a share: the confirmation, or the real link when Slack refused the post. Never a false success. */
export function shareResult(site: string, team: string, shared: boolean, admin = false): SlackMessage {
  const text = shared
    ? SHARED_TEXT
    : `Couldn't share from here. Copy this link to share ReactPing:\n${installLink(site, team)}`;
  return page(site, "Share ReactPing", [section(text), mainMenuButton()], { fallback: text, admin });
}

/** The welcome DM. Its buttons open pages as new private messages, so the welcome itself stays. */
export function welcomeMenu(site: string, fallback: string, admin = false): SlackMessage {
  return {
    text: fallback,
    blocks: [
      section(
        "Welcome to ReactPing! 🎉\n\nYou're all set. Whenever someone reacts to your messages, I'll notify you here.",
      ),
      button("Send test notification", TEST_ACTION),
      button("Share ReactPing", SHARE_ACTION),
      ...(admin ? [button("Admin Configuration", MENU_ACTION.admin)] : []),
      button("Give feedback", "rp_feedback", { url: feedbackLink(site, "welcome_dm") }),
      ...(admin ? [section("You're a workspace admin. Open *Admin Configuration* to invite members to connect.")] : []),
      context(
        `*Message text is never stored. Disconnect from the Home tab. Replies to this DM aren't read.*\n<${site}/privacy|Privacy & data use> | <https://github.com/ElliotDrel/reactping|GitHub>`,
      ),
    ],
  };
}

/** The test result page: success opens the right DM; failure offers a retry and a report. `app` is from Slack's signed payload. */
export function testResult(
  site: string,
  team: string,
  app: string | undefined,
  sent: boolean,
  admin = false,
): SlackMessage {
  if (!sent) {
    const text = "⚠️ Couldn't send your test notification.";
    return page(
      site,
      "Test notification",
      [
        section(text),
        button("Try again", TEST_ACTION),
        button("Report a problem", "rp_feedback", { url: feedbackLink(site, "slack_menu") }),
        mainMenuButton(),
      ],
      { fallback: text, admin },
    );
  }
  const text = "✅ Test notification sent!";
  const open = app
    ? [button("Open DM ↗", "rp_open", { url: `https://slack.com/app_redirect?app=${app}&team=${team}` })]
    : [];
  return page(site, "Test notification", [section(text), ...open, mainMenuButton()], { fallback: text, admin });
}

/** The destination picker, so the card never lands in ReactPing's own DM. */
export function shareView(site: string, team: string): View {
  return {
    type: "modal",
    callback_id: SHARE_MODAL,
    title: { type: "plain_text", text: "Share ReactPing" },
    submit: { type: "plain_text", text: "Share ReactPing" },
    close: { type: "plain_text", text: "Cancel" },
    blocks: [
      {
        type: "input",
        block_id: "destination",
        label: { type: "plain_text", text: "Who would you like to share ReactPing with?" },
        element: {
          type: "conversations_select",
          action_id: "conversation",
          placeholder: { type: "plain_text", text: "Select a person or channel" },
          response_url_enabled: true,
          filter: {
            include: ["public", "private", "im", "mpim"],
            exclude_bot_users: true,
            exclude_external_shared_channels: true,
          },
        },
      },
      section(`*Copy installation link*\n${installLink(site, team)}`),
    ],
  };
}

/** The lowercased command word: text after the leading @ReactPing mention, or after `/reactping`. */
export function commandWord(text: string): string {
  return text
    .replace(/^\s*<@[A-Z0-9]+>/i, "")
    .trim()
    .toLowerCase();
}
