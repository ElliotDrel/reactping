import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { SlackCallError } from "../src/slack.ts";
import {
  dbSkip,
  eventEnvelope,
  seed,
  signedAction,
  signedEvent,
  signedPost,
  SITE,
  startApp,
  useDatabase,
  type TestApp,
} from "./helpers.ts";

const CHANNEL = "C123ABC";
const HOOK = "https://hooks.slack.com/commands/T1/123/abc";
const MENTION_TS = "1700000000.000100";

describe("Slack mentions, /reactping, and menu buttons", { skip: dbSkip }, () => {
  const db = useDatabase();
  let app: TestApp;
  beforeEach(async () => {
    app = startApp(db.pool());
    await seed(app, "T1", "UAUTHOR");
  });

  const slash = (user: string, text: string, extra: Record<string, string> = {}) =>
    signedPost(
      app,
      "/api/slack/commands",
      new URLSearchParams({
        command: "/reactping",
        team_id: "T1",
        user_id: user,
        channel_id: CHANNEL,
        text,
        response_url: HOOK,
        api_app_id: "AREACTPING",
        ...extra,
      }).toString(),
      { contentType: "application/x-www-form-urlencoded" },
    );
  const mention = (user: string, text: string, extra: Record<string, unknown> = {}) =>
    eventEnvelope("T1", { type: "app_mention", user, text, channel: CHANNEL, ts: MENTION_TS, ...extra });
  const button = (action: string, extra: Record<string, unknown> = {}) => ({
    type: "block_actions",
    team: { id: "T1" },
    user: { id: "UAUTHOR", team_id: "T1" },
    api_app_id: "AREACTPING",
    channel: { id: CHANNEL },
    container: { channel_id: CHANNEL },
    response_url: HOOK,
    trigger_id: "123.456.abc",
    actions: [{ action_id: action }],
    ...extra,
  });
  /** What each respond call sent: its visibility, thread, and message text. */
  const responses = () =>
    app.slack.callsTo("respond").map((c) => {
      const [url, message, options] = c.args as [string, { text: string }, { visibility: string }];
      return { url, visibility: options.visibility, text: message.text };
    });

  it("routes slash commands and mentions to admin invite controls and denies non-admins", async () => {
    app.slack.workspaceMember = async (_token, user) => ({
      id: user,
      team: "T1",
      active: true,
      admin: user === "UAUTHOR",
    });
    await slash("UAUTHOR", "invites");
    await slash("UOTHER", "invites");
    await signedEvent(app, mention("UAUTHOR", "<@U0BOT> invites"));
    await signedEvent(app, mention("UOTHER", "<@U0BOT> invites"));
    await app.settle();
    const texts = app.slack.callsTo("postMessage").map((c) => String(c.args[2]));
    assert.equal(texts.filter((text) => text.includes("Workspace admin configuration")).length, 2);
    assert.equal(texts.filter((text) => text === "Only workspace admins can manage invitations.").length, 2);
    for (const [text, user] of [
      ["Workspace admin configuration", "UAUTHOR"],
      ["Only workspace admins can manage invitations.", "UOTHER"],
    ] as const) {
      assert.deepEqual(
        app.slack
          .callsTo("postMessage")
          .filter((call) => String(call.args[2]).includes(text))
          .map((call) => call.args[1]),
        [user, user],
      );
    }
    assert.deepEqual(
      responses().map(({ url, visibility, text }) => [url, visibility, text.includes("Workspace admin configuration")]),
      [
        [HOOK, "ephemeral", true],
        [HOOK, "ephemeral", false],
      ],
    );
    assert.deepEqual(
      app.slack
        .callsTo("postEphemeral")
        .map(({ args }) => [
          args[1],
          args[2],
          String((args[3] as { text: string }).text).includes("Workspace admin configuration"),
        ]),
      [
        [CHANNEL, "UAUTHOR", true],
        [CHANNEL, "UOTHER", false],
      ],
    );
    for (const call of app.slack.callsTo("respond")) assert.deepEqual(call.args[2], { visibility: "ephemeral" });
  });

  it("shows the reconnect prompt privately in both destinations when roster permission is missing", async () => {
    app.slack.workspaceMember = async () => {
      throw new SlackCallError("failed", "missing_scope");
    };
    await slash("UAUTHOR", "invites");
    await app.settle();
    const dm = app.slack.callsTo("postMessage");
    assert.equal(dm.length, 1);
    assert.equal(dm[0]!.args[1], "UAUTHOR");
    assert.match(String(dm[0]!.args[2]), /Reconnect ReactPing/);
    assert.equal(responses().length, 1);
    assert.equal(responses()[0]!.visibility, "ephemeral");
    assert.equal(responses()[0]!.text, dm[0]!.args[2]);
    assert.equal(app.slack.callsTo("respond")[0]!.args[0], HOOK);
  });

  it("still replies privately where requested if the invite-control DM fails", async () => {
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    app.slack.postMessage = async () => {
      throw new SlackCallError("failed", "cannot_dm_bot");
    };
    await slash("UAUTHOR", "invites");
    await app.settle();
    assert.equal(responses().length, 1);
    assert.equal(responses()[0]!.visibility, "ephemeral");
    assert.match(responses()[0]!.text, /Workspace admin configuration/);
  });

  it("keeps the invite-control DM and falls back to a private channel message if the response URL fails", async () => {
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    app.slack.respond = async () => {
      throw new SlackCallError("failed", "response_failed_500");
    };
    await slash("UAUTHOR", "invites");
    await app.settle();
    const dm = app.slack.callsTo("postMessage");
    assert.equal(dm.length, 1);
    assert.equal(dm[0]!.args[1], "UAUTHOR");
    const local = app.slack.callsTo("postEphemeral");
    assert.equal(local.length, 1);
    assert.equal(local[0]!.args[1], CHANNEL);
    assert.equal(local[0]!.args[2], "UAUTHOR");
    assert.equal((local[0]!.args[3] as { text: string }).text, dm[0]!.args[2]);
  });

  it("forwards member-list button cursors through signed interactions", async () => {
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    const cursors: (string | undefined)[] = [];
    app.slack.workspaceMembers = async (_token, cursor) => {
      cursors.push(cursor);
      return { members: [] };
    };
    const response = await signedAction(
      app,
      button("rp_invite_list", { actions: [{ action_id: "rp_invite_list", value: "next-page" }] }),
    );
    assert.equal(response.status, 200);
    await app.settle();
    assert.deepEqual(cursors, ["next-page"]);
    assert.equal(app.slack.callsTo("postMessage").length, 0);
    assert.equal(app.slack.callsTo("respond")[0]!.args[0], HOOK);
  });

  it("updates the source admin panel through signed button actions without additional DMs", async () => {
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    app.slack.workspaceMembers = async () => ({ members: [], nextCursor: "next" });
    for (const action of [
      "rp_invite_manage",
      "rp_invite_weekly_on",
      "rp_invite_new_on",
      "rp_invite_all",
      "rp_invite_confirm",
      "rp_invite_list",
      "rp_invite_manage",
    ]) {
      assert.equal((await signedAction(app, button(action))).status, 200);
      await app.settle();
    }
    assert.equal(app.slack.callsTo("postMessage").length, 0);
    assert.equal(app.slack.callsTo("respond").length, 7);
    for (const call of app.slack.callsTo("respond")) assert.deepEqual(call.args[2], { replaceOriginal: true });
    assert.match(JSON.stringify(app.slack.callsTo("respond")[1]!.args[1]), /Weekly invitation reminders: On/);
    assert.match(JSON.stringify(app.slack.callsTo("respond")[5]!.args[1]), /Back to settings/);
  });
  it("never sends to an untrusted invitation response URL", async () => {
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    await signedAction(app, button("rp_invite_manage", { response_url: "https://evil.test/commands/T1/1/a" }));
    await app.settle();
    assert.equal(app.slack.callsTo("respond").length, 0);
    assert.equal(app.slack.callsTo("postMessage")[0]!.args[1], "UAUTHOR");
  });

  it("flows 4, 5, 8: /reactping answers privately, and only `install` is public", async () => {
    await slash("UAUTHOR", "");
    await slash("UOTHER", "");
    await slash("UAUTHOR", "settings");
    await slash("UAUTHOR", "install");
    await app.settle();
    assert.deepEqual(
      responses().map((r) => [r.visibility, r.text.split("\n")[0]]),
      [
        ["ephemeral", "✅ You're connected!"],
        ["ephemeral", "Hey! 👋 I send you a DM whenever someone reacts to your Slack messages."],
        ["ephemeral", "Here's what I can help you with:"],
        ["in_channel", "Never miss a reaction 🔔 Get a DM whenever someone reacts to your Slack messages."],
      ],
    );
    assert.equal(app.slack.callsTo("postMessage").length, 0);
  });

  it("rejects unsigned commands, forged response URLs, and Enterprise installs", async () => {
    const unsigned = await app.handler(new Request(`${SITE}/api/slack/commands`, { method: "POST", body: "x" }));
    assert.equal(unsigned.status, 401);
    await slash("UAUTHOR", "", { response_url: "https://evil.test/commands/T1/1/a" });
    await slash("UAUTHOR", "", { is_enterprise_install: "true" });
    await slash("UAUTHOR", "", { command: "/other" });
    await app.settle();
    assert.equal(app.slack.calls.length, 0);
  });

  it("flows 1-3: mentions reply privately where they were sent; install posts the card there", async () => {
    const THREAD = "1699999998.000001";
    await signedEvent(app, mention("UAUTHOR", "<@U0BOT>"));
    await signedEvent(app, mention("UOTHER", "<@U0BOT> hello", { thread_ts: THREAD }));
    await signedEvent(app, mention("UOTHER", "<@U0BOT> install", { thread_ts: "1699999999.000001" }));
    await app.settle();
    const ephemeral = app.slack.callsTo("postEphemeral").map((c) => c.args);
    assert.deepEqual(
      ephemeral.map(([token, channel, user, message, thread]) => [
        token,
        channel,
        user,
        (message as { text: string }).text.split("\n")[0],
        thread,
      ]),
      [
        ["xoxb-T1", CHANNEL, "UAUTHOR", "✅ You're connected!", undefined],
        [
          "xoxb-T1",
          CHANNEL,
          "UOTHER",
          "Hey! 👋 I send you a DM whenever someone reacts to your Slack messages.",
          THREAD,
        ],
      ],
    );
    const [card] = app.slack.callsTo("postMessage");
    assert.equal(card!.args[1], CHANNEL);
    assert.match(String(card!.args[2]), /Never miss a reaction/);
    assert.equal((card!.args[3] as { threadTs: string }).threadTs, "1699999999.000001");
  });

  it("ignores Slack retries, bot messages, people from other organizations, and workspaces with no bot token", async () => {
    await signedEvent(app, mention("UAUTHOR", "<@U0BOT>"), { "x-slack-retry-num": "1", "x-slack-retry-reason": "x" });
    await signedEvent(app, mention("UAUTHOR", "<@U0BOT>", { bot_id: "B1" }));
    await signedEvent(app, mention("UAUTHOR", "<@U0BOT>", { subtype: "bot_message" }));
    await signedEvent(app, mention("UEXTERNAL", "<@U0BOT>", { user_team: "T2" }));
    await signedEvent(app, { ...mention("UAUTHOR", "<@U0BOT>"), team_id: "T9" });
    await app.settle();
    assert.equal(app.slack.calls.length, 0);
  });

  it("flow 1.1: sends the test only to the connected requester and never counts it as a reaction", async () => {
    await signedAction(app, button("rp_test"));
    await signedAction(app, button("rp_test", { user: { id: "UOTHER", team_id: "T1" } }));
    await app.settle();
    const dms = app.slack.callsTo("postMessage");
    assert.equal(dms.length, 1);
    assert.deepEqual(dms[0]!.args.slice(0, 2), ["xoxb-T1", "UAUTHOR"]);
    assert.equal(
      dms[0]!.args[2],
      "🧪 *Test notification*\n\nSomeone reacted 🎉 to your message.\n\nThis is what your future reaction notifications will look like.",
    );
    assert.deepEqual(
      responses().map((r) => [r.visibility, r.text.split("\n")[0]]),
      [
        ["ephemeral", "✅ Test notification sent!"],
        ["ephemeral", "Hey! 👋 I send you a DM whenever someone reacts to your Slack messages."],
      ],
    );
    assert.equal((await app.store.stats()).notifications, 0);
  });

  it("flow 10: a failed test says so and offers a retry", async () => {
    app.slack.postMessage = async () => {
      throw new Error("channel_not_found");
    };
    await signedAction(app, button("rp_test"));
    await app.settle();
    assert.deepEqual(
      responses().map((r) => r.text),
      ["⚠️ Couldn't send your test notification."],
    );
    const [, message] = app.slack.callsTo("respond")[0]!.args as [string, { blocks: unknown[] }];
    assert.match(JSON.stringify(message.blocks), /"Try again".*"action_id":"rp_test".*"Report a problem"/);
  });

  it("flow 1.2: shares publicly where the menu is, then confirms privately", async () => {
    await signedAction(app, button("rp_share"));
    await app.settle();
    assert.deepEqual(
      responses().map((r) => [r.visibility, r.text.slice(0, 22)]),
      [
        ["in_channel", "Never miss a reaction "],
        ["ephemeral", "✅ Shared successfully!"],
      ],
    );
  });

  it("flow 1.2: a menu inside a thread answers there with the bot token, never the response URL", async () => {
    const inThread = { container: { channel_id: CHANNEL, thread_ts: MENTION_TS } };
    await signedAction(app, button("rp_share", inThread));
    await app.settle();
    await signedAction(app, button("rp_test", inThread));
    await app.settle();
    assert.equal(app.slack.callsTo("respond").length, 0);
    const [card, testDm] = app.slack.callsTo("postMessage").map((c) => c.args);
    assert.deepEqual(
      [card![0], card![1], (card![3] as { threadTs: string }).threadTs],
      ["xoxb-T1", CHANNEL, MENTION_TS],
    );
    assert.deepEqual(testDm!.slice(0, 2), ["xoxb-T1", "UAUTHOR"]);
    assert.ok(app.slack.callsTo("postEphemeral").every((c) => c.args[0] === "xoxb-T1"));
    assert.deepEqual(
      app.slack
        .callsTo("postEphemeral")
        .map(({ args: [, channel, user, message, thread] }) => [
          channel,
          user,
          (message as { text: string }).text,
          thread,
        ]),
      [
        [CHANNEL, "UAUTHOR", "✅ Shared successfully!", MENTION_TS],
        [CHANNEL, "UAUTHOR", "✅ Test notification sent!", MENTION_TS],
      ],
    );
  });

  it("flow 5: when Slack refuses the public post, offers the link instead of a false success", async () => {
    const respond = app.slack.respond.bind(app.slack);
    app.slack.respond = async (url, message, options) => {
      if (options.visibility === "in_channel") throw new Error("channel_not_found");
      return respond(url, message, options);
    };
    await signedAction(app, button("rp_share"));
    await app.settle();
    const texts = responses().map((r) => r.text);
    assert.equal(texts.length, 1);
    assert.match(
      texts[0]!,
      /^Copy this link to share ReactPing: https:\/\/reactping\.example\.test\/api\/slack\/install\?team=T1$/,
    );
  });

  it("flow 6: sharing from a DM opens the destination picker instead of posting there", async () => {
    await signedAction(app, button("rp_share", { channel: { id: "D123BOT" }, container: { channel_id: "D123BOT" } }));
    const [open] = app.slack.callsTo("openView");
    assert.deepEqual(open!.args.slice(0, 2), ["xoxb-T1", "123.456.abc"]);
    await app.settle();
    assert.equal(app.slack.callsTo("respond").length, 0);

    app.slack.openView = async () => {
      throw new Error("expired_trigger_id");
    };
    await signedAction(app, button("rp_share", { channel: { id: "D123BOT" }, container: { channel_id: "D123BOT" } }));
    await app.settle();
    assert.match(responses()[0]!.text, /^Copy this link/);
  });

  it("flow 6: posts to the chosen conversation only, through its own response URL", async () => {
    const chosen = "https://hooks.slack.com/app/T1/1/chosen";
    const submission = (selected: string, response_url = chosen) => ({
      type: "view_submission",
      team: { id: "T1" },
      user: { id: "UAUTHOR", team_id: "T1" },
      view: {
        callback_id: "rp_share_destination",
        state: { values: { destination: { conversation: { selected_conversation: selected } } } },
      },
      response_urls: [{ block_id: "destination", action_id: "conversation", channel_id: "C0CHOSEN", response_url }],
    });
    const res = await signedAction(app, submission("C0CHOSEN"));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "", "an empty 200 closes the modal");
    await signedAction(app, submission("C0OTHER"));
    await signedAction(app, submission("C0CHOSEN", "https://evil.test/app/T1/1/x"));
    await app.settle();
    assert.deepEqual(
      responses().map((r) => [r.url, r.visibility, r.text.slice(0, 22)]),
      [
        [chosen, "in_channel", "Never miss a reaction "],
        [chosen, "ephemeral", "✅ Shared successfully!"],
      ],
    );
    assert.equal(app.slack.callsTo("postMessage").length, 0);
  });

  it("ignores buttons from another workspace's user, unknown actions, and Enterprise installs", async () => {
    await signedAction(app, button("rp_test", { user: { id: "UAUTHOR", team_id: "T2" } }));
    await signedAction(app, button("rp_test", { is_enterprise_install: true }));
    await signedAction(app, button("rp_unknown"));
    await app.settle();
    assert.equal(app.slack.calls.length, 0);
  });
});
