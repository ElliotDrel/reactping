import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { SlackCallError } from "../src/slack.ts";
import {
  buttonsOf,
  dbSkip,
  eventEnvelope,
  readable,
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
  /** What each respond call sent: its URL, visibility, and what the person reads. */
  const responses = () =>
    app.slack.callsTo("respond").map((c) => {
      const [url, message, options] = c.args as [string, unknown, { visibility?: string; replaceOriginal?: boolean }];
      return {
        url,
        visibility: options.visibility,
        replace: options.replaceOriginal ?? false,
        text: readable(message),
      };
    });
  const title = (text: string) => text.split("\n")[0];
  const roster = (ids: string[]) => {
    app.slack.workspaceMembers = async () => ({
      members: ids.map((id) => ({ id, team: "T1", active: true, admin: false })),
    });
  };
  const asAdmin = (...admins: string[]) => {
    app.slack.workspaceMember = async (_token, user) => ({
      id: user,
      team: "T1",
      active: true,
      admin: admins.includes(user),
    });
  };
  const ephemeralPage = { container: { channel_id: CHANNEL, is_ephemeral: true } };
  const homeView = {
    channel: null,
    container: { type: "view", view_id: "VHOME1" },
    view: { id: "VHOME1", type: "home" },
    response_url: undefined,
  };

  it("opens the main menu, with Admin Configuration only for admins, and `admin` only for admins", async () => {
    asAdmin("UAUTHOR");
    await seed(app, "T1", "UOTHER");
    await slash("UAUTHOR", "");
    await slash("UOTHER", "");
    await slash("UAUTHOR", "admin");
    await slash("UOTHER", "admin");
    await signedEvent(app, mention("UAUTHOR", "<@U0BOT> admin"));
    await app.settle();
    const [adminMenu, memberMenu, adminPage, memberAdmin] = app.slack.callsTo("respond").map((c) => c.args[1]);
    assert.deepEqual(buttonsOf(adminMenu), [
      "Send test notification -> rp_test",
      "Share ReactPing -> rp_menu_share",
      "Admin Configuration -> rp_menu_admin",
      "Give feedback -> rp_feedback",
    ]);
    assert.match(readable(adminMenu), /^`\/reactping` · <[^>]+\/help\|Help> · <[^>]+\/changelog\|Changelog>$/m);
    assert.ok(!buttonsOf(memberMenu).includes("Admin Configuration -> rp_menu_admin"));
    assert.doesNotMatch(readable(memberMenu), /Commands:/);
    assert.equal(title(readable(adminPage)), "Admin Configuration");
    assert.equal(title(readable(memberAdmin)), "ReactPing menu", "non-admins get the menu, not an error");
    assert.doesNotMatch(readable(memberAdmin), /admin/i);
    assert.equal(title(readable(app.slack.callsTo("postEphemeral")[0]!.args[3])), "Admin Configuration");
    for (const r of responses()) assert.deepEqual([r.visibility, r.replace], ["ephemeral", false]);
    assert.equal(app.slack.callsTo("postMessage").length, 0);
  });

  it("keeps Admin Configuration where the bot can't check admins, leading to one-click Reconnect", async () => {
    app.slack.workspaceMember = async () => {
      throw new SlackCallError("failed", "missing_scope");
    };
    await slash("UAUTHOR", "");
    await slash("UAUTHOR", "admin");
    await app.settle();
    const [menu, admin] = app.slack.callsTo("respond").map((c) => c.args[1]);
    assert.ok(buttonsOf(menu).includes("Admin Configuration -> rp_menu_admin"));
    assert.match(readable(admin), /Weekly reminders for members who haven't connected: \*Off\*/);
    assert.match(readable(admin), /Invite new members when they join: \*Off\*\nConnected members: \*1\*$/m);
    assert.match(readable(admin), /Reconnect ReactPing to list members and change these settings\./);
    assert.doesNotMatch(JSON.stringify(admin), /<@U|rp_invite_/, "read-only: no names, toggles, or Invite");
    assert.deepEqual(buttonsOf(admin), ["Reconnect ReactPing -> rp_connect", "← Main menu -> rp_menu_main"]);
    assert.match(
      JSON.stringify(admin),
      /"style":"primary","url":"https:\/\/reactping\.example\.test\/api\/slack\/install\?team=T1"|"url":"https:\/\/reactping\.example\.test\/api\/slack\/install\?team=T1","style":"primary"/,
    );
  });

  it("styles every page with a header, dividers, and a footer with Help and Changelog", async () => {
    await slash("UAUTHOR", "");
    await app.settle();
    const page = app.slack.callsTo("respond")[0]!.args[1] as { text: string; blocks: { type: string }[] };
    assert.match(page.text, /You're connected!/, "notification fallback");
    const types = page.blocks.map((b) => b.type);
    assert.deepEqual([types[0], types[1], types.at(-2), types.at(-1)], ["header", "divider", "divider", "context"]);
    assert.match(
      readable(page),
      /<https:\/\/reactping\.example\.test\/help\|Help> · <https:\/\/reactping\.example\.test\/changelog\|Changelog>/,
    );
  });

  it("share, invite, and invites open the same share page; install opens the connect page; unknown words get help", async () => {
    for (const word of ["share", "invite", "invites", "install", "banana"]) await slash("UAUTHOR", word);
    await app.settle();
    const [share, invite, invites, install, banana] = app.slack.callsTo("respond").map((c) => c.args[1]);
    assert.deepEqual(invite, share);
    assert.deepEqual(invites, share);
    assert.deepEqual(buttonsOf(share), [
      "Post in this channel -> rp_share",
      "Send to someone… -> rp_share_pick",
      "← Main menu -> rp_menu_main",
    ]);
    assert.match(readable(share), /\*Install link\*\nhttps:\/\/reactping\.example\.test\/api\/slack\/install\?team=T1/);
    assert.equal(title(readable(install)), "Connect ReactPing");
    assert.match(readable(install), /You're already connected/);
    assert.deepEqual(buttonsOf(install), ["Connect ReactPing -> rp_connect", "← Main menu -> rp_menu_main"]);
    assert.match(readable(banana), /I didn't recognize that\. Here's what I can help you with:/);
    for (const r of responses()) assert.equal(r.visibility, "ephemeral");
  });

  it("offers posting the card only outside DMs", async () => {
    await slash("UAUTHOR", "share", { channel_id: "D123BOT" });
    await app.settle();
    assert.deepEqual(buttonsOf(app.slack.callsTo("respond")[0]!.args[1]), [
      "Send to someone… -> rp_share_pick",
      "← Main menu -> rp_menu_main",
    ]);
  });

  it("navigates in place: a button on a menu page replaces it; on the welcome DM it opens a new private page", async () => {
    asAdmin("UAUTHOR");
    await signedAction(app, button("rp_menu_share", ephemeralPage));
    await signedAction(app, button("rp_menu_main", ephemeralPage));
    await signedAction(app, button("rp_menu_admin", ephemeralPage));
    await signedAction(app, button("rp_test", ephemeralPage));
    await signedAction(
      app,
      button("rp_menu_admin", { channel: { id: "D123BOT" }, container: { channel_id: "D123BOT" } }),
    );
    await app.settle();
    assert.deepEqual(
      responses().map((r) => [title(r.text), r.visibility, r.replace]),
      [
        ["Share ReactPing", undefined, true],
        ["ReactPing menu", undefined, true],
        ["Admin Configuration", undefined, true],
        ["Test notification", undefined, true],
        ["Admin Configuration", "ephemeral", false],
      ],
    );
  });

  it("answers with a new private page when Slack won't replace the old one", async () => {
    const respond = app.slack.respond.bind(app.slack);
    app.slack.respond = async (url, message, options) => {
      if (options.replaceOriginal) throw new SlackCallError("failed", "message_not_found");
      return respond(url, message, options);
    };
    await signedAction(app, button("rp_menu_main", ephemeralPage));
    await app.settle();
    assert.deepEqual(
      responses().map((r) => [title(r.text), r.visibility]),
      [["ReactPing menu", "ephemeral"]],
    );
  });

  it("DMs Admin Configuration when opened from the Home tab, which has no reply URL", async () => {
    asAdmin("UAUTHOR");
    const home = button("rp_menu_admin", { channel: undefined, container: { type: "view" }, response_url: undefined });
    await signedAction(app, home);
    await app.settle();
    const [dm] = app.slack.callsTo("postMessage");
    assert.deepEqual(dm!.args.slice(0, 2), ["xoxb-T1", "UAUTHOR"]);
    assert.equal(title(readable(dm!.args[3])), "Admin Configuration");
  });

  it("forwards member-list button cursors through signed interactions", async () => {
    asAdmin("UAUTHOR");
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

  it("updates the admin page in place through signed buttons, including retired ones, without DMs", async () => {
    asAdmin("UAUTHOR");
    app.slack.workspaceMembers = async () => ({ members: [], nextCursor: "next" });
    for (const action of [
      "rp_invite_manage",
      "rp_invite_weekly_on",
      "rp_invite_new_on",
      "rp_invite_all",
      "rp_invite_confirm",
      "rp_invite_list",
    ]) {
      assert.equal((await signedAction(app, button(action))).status, 200);
      await app.settle();
    }
    assert.equal(app.slack.callsTo("postMessage").length, 0, "retired confirm buttons never send invitations");
    assert.equal(app.slack.callsTo("respond").length, 6);
    for (const call of app.slack.callsTo("respond")) assert.deepEqual(call.args[2], { replaceOriginal: true });
    assert.match(responses()[1]!.text, /Weekly reminders for members who haven't connected: \*On\*/);
    assert.match(responses()[2]!.text, /Invite new members when they join: \*On\*/);
  });

  it("never sends to an untrusted invitation response URL", async () => {
    asAdmin("UAUTHOR");
    await signedAction(app, button("rp_invite_manage", { response_url: "https://evil.test/commands/T1/1/a" }));
    await app.settle();
    assert.equal(app.slack.callsTo("respond").length, 0);
    assert.equal(app.slack.callsTo("postMessage")[0]!.args[1], "UAUTHOR");
  });

  it("flows 4, 5, 8: /reactping answers privately", async () => {
    await slash("UAUTHOR", "");
    await slash("UOTHER", "");
    await slash("UAUTHOR", "settings");
    await app.settle();
    assert.deepEqual(
      responses().map((r) => [r.visibility, r.text.split("\n")[1]]),
      [
        ["ephemeral", "✅ You're connected!"],
        ["ephemeral", "Hey! 👋 I send you a DM whenever someone reacts to your Slack messages."],
        ["ephemeral", "I didn't recognize that. Here's what I can help you with:"],
      ],
    );
    assert.equal(app.slack.callsTo("postMessage").length, 0);
  });

  it("keeps signed verification and production slash commands separate", async () => {
    await slash("UAUTHOR", "", { command: "/reactping_test" });
    await app.settle();
    assert.equal(app.slack.calls.length, 0);

    app = startApp(db.pool(), { ...app.config, verificationCommand: true });
    await slash("UAUTHOR", "");
    await app.settle();
    assert.equal(app.slack.calls.length, 0);
    await slash("UAUTHOR", "", { command: "/reactping_test" });
    await app.settle();
    assert.deepEqual(
      responses().map((r) => r.visibility),
      ["ephemeral"],
    );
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

  it("flows 1-3: mentions reply privately where they were sent, including inside threads", async () => {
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
        readable(message).split("\n")[1],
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
        [
          "xoxb-T1",
          CHANNEL,
          "UOTHER",
          "Hey! 👋 I send you a DM whenever someone reacts to your Slack messages.",
          "1699999999.000001",
        ],
      ],
    );
    assert.equal(app.slack.callsTo("postMessage").length, 0, "install shows the connect page; nothing is public");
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
      responses().map((r) => [r.visibility, r.text.split("\n")[1]]),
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
      responses().map((r) => r.text.split("\n")[1]),
      ["⚠️ Couldn't send your test notification."],
    );
    assert.deepEqual(buttonsOf(app.slack.callsTo("respond")[0]!.args[1]), [
      "Try again -> rp_test",
      "Report a problem -> rp_feedback",
      "← Main menu -> rp_menu_main",
    ]);
  });

  it("flow 1.2: shares publicly where the menu is, then confirms privately in place of the share page", async () => {
    await signedAction(app, button("rp_share"));
    await signedAction(app, button("rp_share", ephemeralPage));
    await app.settle();
    assert.deepEqual(
      responses().map((r) => [r.visibility, r.replace, r.text.replace("Share ReactPing\n", "").slice(0, 22)]),
      [
        ["in_channel", false, "Never miss a reaction "],
        ["ephemeral", false, "✅ Shared successfully!"],
        ["in_channel", false, "Never miss a reaction "],
        [undefined, true, "✅ Shared successfully!"],
      ],
    );
  });

  it("posts only the install card publicly, from Post in #channel, naming who shared it", async () => {
    await slash("UAUTHOR", "share", { channel_name: "general" });
    await app.settle();
    assert.equal(buttonsOf(app.slack.callsTo("respond")[0]!.args[1])[0], "Post in #general -> rp_share");
    await slash("UAUTHOR", "share", { channel_name: "mpdm-ann--bo-1" });
    await app.settle();
    assert.equal(buttonsOf(app.slack.callsTo("respond")[1]!.args[1])[0], "Post in this channel -> rp_share");
    await signedAction(
      app,
      button("rp_share", {
        ...ephemeralPage,
        channel: { id: CHANNEL, name: "general" },
        user: { id: "UAUTHOR", team_id: "T1", name: "UAUTHOR", username: "sam" },
      }),
    );
    await app.settle();
    const [, , card, confirmation] = app.slack.callsTo("respond").map((c) => c.args);
    assert.equal((card![2] as { visibility: string }).visibility, "in_channel");
    assert.match(readable(card![1]), /^Never miss a reaction/);
    assert.match(JSON.stringify(card![1]), /"type":"plain_text","text":"Shared by sam"/);
    assert.doesNotMatch(JSON.stringify(card![1]), /UAUTHOR/);
    assert.deepEqual(confirmation![2], { replaceOriginal: true }, "the confirmation replaces the private page");
  });

  it("keeps every other reply private: ephemeral in channels, a modal from the Home tab", async () => {
    asAdmin("UAUTHOR");
    for (const word of ["", "test", "share", "admin", "install", "banana"]) await slash("UAUTHOR", word);
    await signedEvent(app, mention("UAUTHOR", "<@U0BOT>"));
    await signedEvent(app, mention("UNEW", "<@U0BOT>"));
    await app.settle();
    for (const action of ["rp_test", "rp_menu_share", "rp_menu_admin", "rp_menu_main"]) {
      await signedAction(app, button(action));
      await signedAction(app, button(action, ephemeralPage));
    }
    // A Home tab click has neither a channel nor a response URL. A failed test still has to reach the person.
    const homeTab = {
      channel: null,
      container: { type: "view", view_id: "VHOME1" },
      view: { id: "VHOME1", type: "home" },
      response_url: undefined,
    };
    await signedAction(app, button("rp_menu_main", homeTab));
    await app.settle();
    const post = app.slack.postMessage.bind(app.slack);
    app.slack.postMessage = async (...args) => {
      await post(...args);
      if (args[2].startsWith("🧪")) throw new Error("channel_not_found");
    };
    await signedAction(app, button("rp_test", homeTab));
    await app.settle();

    for (const r of responses()) assert.ok(r.visibility === "ephemeral" || r.replace, JSON.stringify(r));
    for (const c of app.slack.callsTo("postMessage")) assert.equal(c.args[1], "UAUTHOR", "DMs only, never a channel");
    assert.deepEqual(
      app.slack.callsTo("postEphemeral").map((c) => [c.args[2], title(readable(c.args[3]))]),
      [
        ["UAUTHOR", "ReactPing menu"],
        ["UNEW", "Connect ReactPing"],
      ],
      "mentions answer only the person who mentioned ReactPing",
    );
    assert.ok(
      app.slack.callsTo("postMessage").every((c) => !c.args[3]),
      "the only DM is the test notification itself; pages never arrive as DMs",
    );
    const homeReplies = app.slack.callsTo("updateView").map((c) => {
      const view = c.args[2] as { blocks: unknown[] };
      return readable({ text: "", blocks: view.blocks });
    });
    assert.equal(title(homeReplies.at(-2)!), "ReactPing menu");
    assert.match(homeReplies.at(-1)!, /Couldn't send your test notification/);
  });

  it("opens Admin Configuration from the Home tab in a modal whose buttons update it in place", async () => {
    asAdmin("UAUTHOR");
    roster(["UAUTHOR", "UNEW"]);
    const home = {
      channel: null,
      container: { type: "view", view_id: "VHOME1" },
      view: { id: "VHOME1", type: "home" },
      response_url: undefined,
    };
    const inModal = {
      channel: null,
      container: { type: "view", view_id: "VMODAL1" },
      view: { id: "VMODAL1", type: "modal", callback_id: "rp_menu" },
      response_url: undefined,
    };
    await signedAction(app, button("rp_menu_admin", home));
    // The loading modal opens before the acknowledgement, while Slack's trigger is still valid.
    const [open] = app.slack.callsTo("openView");
    assert.deepEqual(open!.args.slice(0, 2), ["xoxb-T1", "123.456.abc"]);
    assert.equal((open!.args[2] as { title: { text: string } }).title.text, "ReactPing");
    await app.settle();
    await signedAction(app, button("rp_invite_weekly_on", inModal));
    await app.settle();
    await signedAction(app, button("rp_menu_main", inModal));
    await app.settle();
    await signedAction(app, button("rp_menu_share", inModal));
    await app.settle();
    // The picker stacks on top of the page, so it comes last.
    await signedAction(app, button("rp_share_pick", inModal));
    await app.settle();

    const pages = app.slack
      .callsTo("updateView")
      .map(({ args: [, id, view] }) => [
        id,
        title(readable({ text: "", blocks: (view as { blocks: unknown[] }).blocks })),
      ]);
    assert.deepEqual(pages, [
      // The first page fills the loading modal by the id views.open returned.
      ["VFROMSLACK1", "Admin Configuration"],
      ["VMODAL1", "Admin Configuration"],
      ["VMODAL1", "ReactPing menu"],
      ["VMODAL1", "Share ReactPing"],
    ]);
    assert.equal((await app.store.inviteSettings("T1")).weekly, true);
    const [push] = app.slack.callsTo("pushView");
    assert.equal((push!.args[2] as { callback_id: string }).callback_id, "rp_share_destination");
    assert.equal(app.slack.callsTo("openView").length, 1, "one modal; later pages update it");
    assert.equal(app.slack.callsTo("postMessage").length, 0, "no DMs");
    assert.equal(app.slack.callsTo("respond").length, 0);
  });

  it("acknowledges a Home tab click once the loading modal is open, before the page is built", async () => {
    asAdmin("UAUTHOR");
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    app.slack.workspaceMembers = async () => {
      await slow; // A slow Slack member list.
      return { members: [] };
    };
    const res = await signedAction(app, button("rp_menu_admin", homeView));
    assert.equal(res.status, 200);
    assert.equal(app.slack.callsTo("openView").length, 1);
    assert.equal(app.slack.callsTo("updateView").length, 0, "the page is built after the acknowledgement");
    release();
    await app.settle();
    assert.equal(app.slack.callsTo("updateView").length, 1);
  });

  it("never leaves the modal on Loading, and sends nothing once it was closed", async () => {
    app.store.get = async () => {
      throw new Error("database unavailable");
    };
    // The store goes down right after the token lookup that opened the modal.
    const workspaceBot = app.store.workspaceBot.bind(app.store);
    let lookups = 0;
    app.store.workspaceBot = async (team) => {
      if (lookups++) throw new Error("database unavailable");
      return workspaceBot(team);
    };
    await signedAction(app, button("rp_menu_main", homeView));
    await app.settle();
    const [failed] = app.slack.callsTo("updateView");
    assert.match(JSON.stringify(failed!.args[2]), /Couldn't load this page\. Close it and try again in a minute\./);

    app.slack.updateView = async () => {
      throw new SlackCallError("failed", "not_found");
    };
    await signedAction(
      app,
      button("rp_test", { ...homeView, view: { id: "VMODAL1", type: "modal", callback_id: "rp_menu" } }),
    );
    await app.settle();
    assert.ok(
      app.slack.callsTo("postMessage").every((c) => !c.args[3]),
      "no page arrives as a DM",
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
          readable(message).split("\n")[1],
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
      /\nCouldn't share from here\. Copy this link to share ReactPing:\nhttps:\/\/reactping\.example\.test\/api\/slack\/install\?team=T1\n/,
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
    assert.match(responses()[0]!.text, /Copy this link/);
  });

  it("Send to someone opens the destination picker from any channel", async () => {
    await signedAction(app, button("rp_share_pick", ephemeralPage));
    assert.equal(app.slack.callsTo("openView").length, 1);
    await app.settle();
    assert.equal(app.slack.callsTo("respond").length, 0);
  });

  it("flow 6: posts to the chosen conversation only, through its own response URL", async () => {
    const chosen = "https://hooks.slack.com/app/T1/1/chosen";
    const submission = (selected: string, response_url = chosen) => ({
      type: "view_submission",
      team: { id: "T1" },
      user: { id: "UAUTHOR", team_id: "T1", name: " Sam Lee ", username: "sam" },
      view: {
        callback_id: "rp_share_destination",
        state: { values: { destination: { conversation: { selected_conversation: selected } } } },
      },
      response_urls: [{ block_id: "destination", action_id: "conversation", channel_id: "C0CHOSEN", response_url }],
    });
    const res = await signedAction(app, submission("C0CHOSEN"));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "", "an empty 200 closes the modal");
    await app.settle();
    const card = app.slack.callsTo("respond")[0]!.args[1];
    assert.match(JSON.stringify(card), /"type":"plain_text","text":"Shared by Sam Lee"/);
    assert.doesNotMatch(JSON.stringify(card), /UAUTHOR/);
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

    await signedAction(app, { ...submission("C0CHOSEN"), user: { id: "UAUTHOR", name: "x".repeat(256) } });
    await app.settle();
    const unnamedCard = app.slack.callsTo("respond")[2]!.args[1];
    assert.match(readable(unnamedCard), /^Never miss a reaction/);
    assert.doesNotMatch(JSON.stringify(unnamedCard), /Shared by|UAUTHOR/);
  });

  it("shares without a byline when Slack supplies no usable name", async () => {
    await signedAction(app, button("rp_share", { user: { id: "UAUTHOR", name: " ", username: "UAUTHOR" } }));
    await app.settle();
    const card = app.slack.callsTo("respond")[0]!.args[1];
    assert.match(readable(card), /^Never miss a reaction/);
    assert.doesNotMatch(JSON.stringify(card), /Shared by|UAUTHOR/);
  });

  it("ignores buttons from another workspace's user, unknown actions, and Enterprise installs", async () => {
    await signedAction(app, button("rp_test", { user: { id: "UAUTHOR", team_id: "T2" } }));
    await signedAction(app, button("rp_test", { is_enterprise_install: true }));
    await signedAction(app, button("rp_unknown"));
    await app.settle();
    assert.equal(app.slack.calls.length, 0);
  });
});
