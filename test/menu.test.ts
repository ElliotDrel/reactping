import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { responseUrl } from "../src/engagement.ts";
import {
  commandWord,
  connectPage,
  installCard,
  mainMenu,
  sharePage,
  shareResult,
  shareView,
  testResult,
  welcomeMenu,
  type SlackMessage,
} from "../src/menu.ts";

const SITE = "https://reactping.example.test";
type Button = { text: { text: string }; style?: string; url?: string };

/** Section text and buttons, in display order, as Slack would render them. */
function render(message: SlackMessage): { text: string[]; buttons: string[]; primary: string[]; context: string[] } {
  const blocks = (message.blocks ?? []) as {
    type: string;
    text?: { text: string };
    elements?: (Button & { text: unknown })[];
  }[];
  const buttons = blocks.flatMap((b) => (b.type === "actions" ? (b.elements as Button[]) : []));
  return {
    text: blocks.flatMap((b) => (b.type === "section" || b.type === "header" ? [b.text!.text] : [])),
    buttons: buttons.map((b) => b.text.text),
    primary: buttons.filter((b) => b.style === "primary").map((b) => b.text.text),
    context: blocks.flatMap((b) => (b.type === "context" ? (b.elements as { text: string }[]).map((e) => e.text) : [])),
  };
}
const FOOTER = `Commands: \`/reactping test · share · install\` · <${SITE}/help|Help> · <${SITE}/changelog|Changelog>`;
const ADMIN_FOOTER = FOOTER.replace("share · install", "share · admin · install");

describe("approved Slack menus (issue #5, December 2026 redesign)", () => {
  it("wires every button to its handler or the right link", () => {
    const ids = (message: SlackMessage) =>
      JSON.stringify(message.blocks).match(/"action_id":"[a-z_]+"(,"url":"[^"]+")?/g);
    assert.deepEqual(ids(mainMenu(SITE, "T1", { connected: true, admin: true })), [
      '"action_id":"rp_test"',
      '"action_id":"rp_menu_share"',
      '"action_id":"rp_menu_admin"',
      `"action_id":"rp_feedback","url":"${SITE}/feedback?utm_source=slack&utm_medium=slack_menu"`,
    ]);
    assert.deepEqual(ids(installCard(SITE, "T1")), [
      `"action_id":"rp_connect","url":"${SITE}/api/slack/install?team=T1"`,
    ]);
  });

  it("frames every menu page with a header, dividers, and the commands footer", () => {
    for (const page of [
      mainMenu(SITE, "T1", { connected: true }),
      connectPage(SITE, "T1", false),
      sharePage(SITE, "T1", {}),
      shareResult(SITE, "T1", true),
      testResult(SITE, "T1", "AREACTPING", true),
    ]) {
      assert.ok(page.text, "notification fallback");
      const types = page.blocks!.map((b) => b.type);
      assert.deepEqual([types[0], types[1], types.at(-2), types.at(-1)], ["header", "divider", "divider", "context"]);
      assert.equal(render(page).context.at(-1), FOOTER);
    }
    assert.equal(render(mainMenu(SITE, "T1", { connected: true, admin: true })).context.at(-1), ADMIN_FOOTER);
  });

  it("flow 1: connected menu copy and button order, with Admin Configuration only for admins", () => {
    assert.deepEqual(render(mainMenu(SITE, "T1", { connected: true })), {
      text: ["ReactPing menu", "✅ You're connected!\nI'll notify you whenever someone reacts to your messages."],
      buttons: ["Send test notification", "Share ReactPing", "Give feedback"],
      primary: [],
      context: [FOOTER],
    });
    assert.deepEqual(render(mainMenu(SITE, "T1", { connected: true, admin: true })).buttons, [
      "Send test notification",
      "Share ReactPing",
      "Admin Configuration",
      "Give feedback",
    ]);
  });

  it("flow 2: unconnected menu with a green Connect for this workspace and no test action", () => {
    const message = mainMenu(SITE, "T1", { connected: false });
    assert.deepEqual(render(message), {
      text: [
        "Connect ReactPing",
        "Hey! 👋 I send you a DM whenever someone reacts to your Slack messages.\n\nYou're not connected yet. Connect your account to get started!",
      ],
      buttons: ["Connect ReactPing", "Give feedback"],
      primary: ["Connect ReactPing"],
      context: ["Free · Already available in this workspace", FOOTER],
    });
    assert.match(JSON.stringify(message), /\/api\/slack\/install\?team=T1"/);
    assert.deepEqual(render(connectPage(SITE, "T1", true)).buttons, ["Connect ReactPing", "← Main menu"]);
  });

  it("flow 8: unknown commands get the help line with the connected actions", () => {
    const help = render(mainMenu(SITE, "T1", { connected: true, help: true }));
    assert.deepEqual(help.text, ["ReactPing menu", "I didn't recognize that. Here's what I can help you with:"]);
    assert.deepEqual(help.buttons, render(mainMenu(SITE, "T1", { connected: true })).buttons);
    assert.deepEqual(
      render(mainMenu(SITE, "T1", { connected: false, help: true })),
      render(mainMenu(SITE, "T1", { connected: false })),
    );
  });

  it("flows 1.2 and 3: one generic install card, with nothing personal in it", () => {
    const card = installCard(SITE, "T1");
    assert.deepEqual(render(card), {
      text: [
        "*Never miss a reaction 🔔*\n\nGet a DM whenever someone reacts to your Slack messages.\nEach teammate connects once, about 10 seconds.",
      ],
      buttons: ["Connect ReactPing"],
      primary: ["Connect ReactPing"],
      context: ["Free · Already available in this workspace"],
    });
    assert.doesNotMatch(JSON.stringify(card), /U[A-Z0-9]{6,}|xox/);
    assert.deepEqual(render(installCard(SITE, "T1", "UAUTHOR")).context, [
      "Free · Already available in this workspace",
      "Shared by <@UAUTHOR>",
    ]);
  });

  it("the share page posts here only outside DMs, picks a destination, and shows a copyable link", () => {
    assert.deepEqual(render(sharePage(SITE, "T1", { name: "general" })).buttons, [
      "Post in #general",
      "Send to someone…",
      "← Main menu",
    ]);
    assert.equal(render(sharePage(SITE, "T1", {})).buttons[0], "Post in this channel", "mentions carry no name");
    const long = render(sharePage(SITE, "T1", { name: "x".repeat(80) })).buttons[0]!;
    assert.equal(long.length, 75, "fits Slack's button limit");
    assert.deepEqual(render(sharePage(SITE, "T1", undefined)).buttons, ["Send to someone…", "← Main menu"]);
    assert.deepEqual(render(sharePage(SITE, "T1", undefined, true)).buttons, [
      "Send to someone…",
      "Invite everyone",
      "← Main menu",
    ]);
    assert.match(
      JSON.stringify(sharePage(SITE, "T1", undefined, true)),
      /"Invite everyone"\},"action_id":"rp_menu_admin"/,
    );
    assert.match(render(sharePage(SITE, "T1", undefined)).text.join("\n"), /\*Install link\*\n.*install\?team=T1/);
    assert.match(render(shareResult(SITE, "T1", false)).text[1]!, /Copy this link.*\n.*install\?team=T1$/);
  });

  it("flow 2.1 step 3: the welcome DM keeps its own layout; admins first see how to bring their team", () => {
    const welcome = render(welcomeMenu(SITE, "fallback"));
    assert.deepEqual(welcome.text, [
      "Welcome to ReactPing! 🎉\n\nYou're all set. Whenever someone reacts to your messages, I'll notify you here.",
    ]);
    assert.deepEqual(welcome.buttons, ["Send test notification", "Share ReactPing", "Give feedback"]);
    assert.doesNotMatch(welcome.context[0]!, /Best effort|backfilled/);
    assert.match(welcome.context[0]!, /^\*Message text is never stored\..*read\.\*/);
    assert.match(welcome.context[0]!, /privacy\|Privacy & data use/);
    assert.match(welcome.context[0]!, /github.com\/ElliotDrel\/reactping\|GitHub/);
    assert.match(JSON.stringify(welcomeMenu(SITE, "x")), /utm_medium=welcome_dm/);
    const admin = render(welcomeMenu(SITE, "x", true));
    assert.deepEqual(admin.buttons, [
      "Admin Configuration",
      "Send test notification",
      "Share ReactPing",
      "Give feedback",
    ]);
    assert.deepEqual(admin.primary, ["Admin Configuration"]);
    assert.match(admin.text[0]!, /^\*Get your whole team on ReactPing\*\n/);
    assert.match(welcomeMenu(SITE, "x", true).text, /^Get your whole team on ReactPing\. x$/);
  });

  it("flows 1.1 and 10: test success opens the right DM; failure offers retry and report", () => {
    assert.deepEqual(render(testResult(SITE, "T1", "AREACTPING", true)), {
      text: ["Test notification", "✅ Test notification sent!"],
      buttons: ["Open DM ↗", "← Main menu"],
      primary: [],
      context: [FOOTER],
    });
    assert.match(JSON.stringify(testResult(SITE, "T1", "AREACTPING", true)), /app_redirect\?app=AREACTPING&team=T1/);
    assert.deepEqual(render(testResult(SITE, "T1", undefined, true)).buttons, ["← Main menu"]);
    assert.deepEqual(render(testResult(SITE, "T1", "AREACTPING", false)).buttons, [
      "Try again",
      "Report a problem",
      "← Main menu",
    ]);
  });

  it("flow 6: the share modal picks a conversation first and shows the real link", () => {
    const view = shareView(SITE, "T1");
    assert.equal((view as { submit?: { text: string } }).submit?.text, "Share ReactPing");
    const [select, link] = view.blocks as { element?: { type: string; response_url_enabled: boolean } }[];
    assert.equal(select!.element!.type, "conversations_select");
    assert.equal(select!.element!.response_url_enabled, true);
    assert.match(JSON.stringify(link), /Copy installation link.*install\?team=T1/);
  });

  it("reads the command word after a mention or slash command", () => {
    assert.equal(commandWord("<@U0BOT> Install "), "install");
    assert.equal(commandWord("<@U0BOT>"), "");
    assert.equal(commandWord(" settings"), "settings");
  });

  it("accepts only Slack's response hosts", () => {
    assert.ok(responseUrl("https://hooks.slack.com/actions/T1/123/abc"));
    for (const url of [
      "http://hooks.slack.com/actions/T1/123/abc",
      "https://hooks.slack.com.evil.test/actions/T1/123/abc",
      "https://user@hooks.slack.com/actions/T1/123/abc",
      "https://hooks.slack.com/actions/T1/123/abc?x=1",
      "not a url",
      42,
    ]) {
      assert.equal(responseUrl(url), undefined, String(url));
    }
  });
});
