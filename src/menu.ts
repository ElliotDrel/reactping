/** Block Kit for the in-Slack menu (issue #5, December 2026 redesign). Pure builders: copy, labels, and order live here. */
import type { View } from "@slack/web-api";

export type Block = View["blocks"][number];
export type SlackMessage = { text: string; blocks?: Block[] };

export const TEST_ACTION = "rp_test";
/** Posts the install card where the menu is, or opens the picker in a DM. Also on older welcome DMs. */
export const SHARE_ACTION = "rp_share";
export const SHARE_PICK_ACTION = "rp_share_pick";
export const SHARE_MODAL = "rp_share_destination";
/** The modal menu pages open in from the Home tab, where Slack gives no message to reply to. */
export const MENU_MODAL = "rp_menu";
/** Menu navigation buttons. */
export const MENU_ACTION = { main: "rp_menu_main", share: "rp_menu_share", admin: "rp_menu_admin" } as const;
export const TEST_TEXT =
  "🧪 *Test notification*\n\nSomeone reacted 🎉 to your message.\n\nThis is what your future reaction notifications will look like.";
export const SHARED_TEXT = "✅ Shared successfully!";

export const section = (text: string): Block => ({ type: "section", text: { type: "mrkdwn", text } });
export const context = (text: string, type: "mrkdwn" | "plain_text" = "mrkdwn"): Block => ({
  type: "context",
  elements: [{ type, text }],
});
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

/** The command list on the Home tab; `admin` only for people who can open it. */
export function commandsLine(admin: boolean): string {
  return `/reactping test · share · ${admin ? "admin · " : ""}install`;
}

/**
 * Every menu page: a header, the page's blocks, and a footer with the command and links. `fallback` is the text
 * notifications and screen readers get. No brand-color attachment bar: Slack collapses attachment blocks behind
 * "Show more" after a few rows and shrinks their header (seen in Block Kit Builder, December 11, 2026).
 */
export function page(site: string, title: string, blocks: Block[], fallback: string): SlackMessage {
  const footer = context(`\`/reactping\` · <${site}/help|Help> · <${site}/changelog|Changelog>`);
  return {
    text: fallback,
    blocks: [
      { type: "header", text: { type: "plain_text", text: title } },
      { type: "divider" },
      ...blocks,
      { type: "divider" },
      footer,
    ],
  };
}

/**
 * The install card, the only message ReactPing ever posts publicly. Generic copy, so any teammate who clicks
 * starts OAuth for their own account; a shared card names who shared it.
 */
export function installCard(site: string, team: string, sharedBy?: string): SlackMessage {
  return {
    text: "Never miss a reaction 🔔 Get a DM whenever someone reacts to your Slack messages. Each teammate connects once, about 10 seconds.",
    blocks: [
      section(
        "*Never miss a reaction 🔔*\n\nGet a DM whenever someone reacts to your Slack messages.\nEach teammate connects once, about 10 seconds.",
      ),
      connect(site, team),
      availability,
      ...(sharedBy ? [context(`Shared by ${sharedBy}`, "plain_text")] : []),
    ],
  };
}

/** The connect page: the menu for people not connected yet, and `/reactping install` for everyone. */
export function connectPage(site: string, team: string, connected: boolean): SlackMessage {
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
    text,
  );
}

/** The private menu for a mention or `/reactping`; `help` answers an unrecognized command. */
export function mainMenu(
  site: string,
  team: string,
  options: { connected: boolean; admin?: boolean; help?: boolean },
): SlackMessage {
  if (!options.connected) return connectPage(site, team, false);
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
      ...(options.admin ? [button("Admin Configuration", MENU_ACTION.admin)] : []),
      button("Give feedback", "rp_feedback", { url: feedbackLink(site, "slack_menu") }),
    ],
    text,
  );
}

/**
 * The share page. The card can be posted two ways: the post button, here (shown only when `postIn` is set, never in
 * a one-to-one DM, where a card in someone's own DM with ReactPing reaches nobody), or Send to someone, anywhere
 * the sharer picks. The link is plain text so it can be selected
 * and copied; Slack buttons can't copy.
 */
export function sharePage(site: string, team: string, postIn: { name?: string } | undefined): SlackMessage {
  const text = "Send teammates a card they can use to connect their own account.";
  // Slack caps button text at 75 characters; channel names can run to 80.
  const name = postIn?.name && (postIn.name.length > 66 ? `${postIn.name.slice(0, 65)}…` : postIn.name);
  return page(
    site,
    "Share ReactPing",
    [
      section(text),
      ...(postIn
        ? [button(name ? `Post in #${name}` : "Post in this channel", SHARE_ACTION, { style: "primary" })]
        : []),
      button("Send to someone…", SHARE_PICK_ACTION),
      section(`*Install link*\n${installLink(site, team)}`),
      mainMenuButton(),
    ],
    text,
  );
}

/** After a share: the confirmation, or the real link when Slack refused the post. Never a false success. */
export function shareResult(site: string, team: string, shared: boolean): SlackMessage {
  const text = shared
    ? SHARED_TEXT
    : `Couldn't share from here. Copy this link to share ReactPing:\n${installLink(site, team)}`;
  return page(site, "Share ReactPing", [section(text), mainMenuButton()], text);
}

/**
 * The welcome DM. Admins first see how to bring their team. Its buttons open pages as new private messages, so the
 * welcome itself stays.
 */
export function welcomeMenu(site: string, fallback: string, admin = false): SlackMessage {
  return {
    text: admin ? `Get your whole team on ReactPing. ${fallback}` : fallback,
    blocks: [
      ...(admin
        ? [
            section(
              "*Get your whole team on ReactPing*\nYou're a workspace admin. Invite everyone who hasn't connected, and turn on reminders, in Admin Configuration.",
            ),
            button("Admin Configuration", MENU_ACTION.admin, { style: "primary" }),
            { type: "divider" as const },
          ]
        : []),
      section(
        "Welcome to ReactPing! 🎉\n\nYou're all set. Whenever someone reacts to your messages, I'll notify you here.",
      ),
      button("Send test notification", TEST_ACTION),
      button("Share ReactPing", SHARE_ACTION),
      button("Give feedback", "rp_feedback", { url: feedbackLink(site, "welcome_dm") }),
      context(
        `*Message text is never stored. Disconnect from the Home tab. Replies to this DM aren't read.*\n<${site}/privacy|Privacy & data use> | <https://github.com/ElliotDrel/reactping|GitHub>`,
      ),
    ],
  };
}

/** After a reconnect: a short note instead of the full welcome again. */
export const RECONNECTED_TEXT =
  "✅ Reconnected. ReactPing has your latest permissions and your reaction DMs keep working. Type `/reactping` for the menu.";

/** The test result page: success opens the right DM; failure offers a retry and a report. `app` is from Slack's signed payload. */
export function testResult(site: string, team: string, app: string | undefined, sent: boolean): SlackMessage {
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
      text,
    );
  }
  const text = "✅ Test notification sent!";
  const open = app
    ? [button("Open DM ↗", "rp_open", { url: `https://slack.com/app_redirect?app=${app}&team=${team}` })]
    : [];
  return page(site, "Test notification", [section(text), ...open, mainMenuButton()], text);
}

/**
 * A menu page as a modal, for clicks from the Home tab. The page's own header stays as the first block; the modal
 * title is short because Slack caps it at 24 characters. Its buttons update this modal (views.update).
 */
export function menuModal(message: SlackMessage): View {
  return {
    type: "modal",
    callback_id: MENU_MODAL,
    title: { type: "plain_text", text: "ReactPing" },
    close: { type: "plain_text", text: "Close" },
    blocks: message.blocks ?? [section(message.text)],
  };
}
const LOAD_FAILED = ":warning: Couldn't load this page. Close it and try again in a minute.";
export const LOAD_FAILED_MODAL = menuModal({ text: LOAD_FAILED, blocks: [section(LOAD_FAILED)] });
/** Shown while the first page loads: Slack's trigger expires in 3 seconds, before Slack checks can finish. */
export const LOADING_MODAL = menuModal({ text: "Loading…", blocks: [section("Loading…")] });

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
