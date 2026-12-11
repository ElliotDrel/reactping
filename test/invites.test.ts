import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { daily } from "../src/daily.ts";
import { REQUIRED_BOT_SCOPES, SlackCallError } from "../src/slack.ts";
import { createInvites } from "../src/invites.ts";
import { buttonsOf, dbSkip, readable, seed, SITE, startApp, useDatabase, type TestApp } from "./helpers.ts";

/** The admin page the last action posted (as a DM, since these calls have no response URL). */
const lastPage = (app: TestApp) => app.slack.callsTo("postMessage").at(-1)!.args[3];
const asAdmin = (app: TestApp) => {
  app.slack.workspaceMember = async (_token, user) => ({
    id: user,
    team: "T1",
    active: true,
    admin: user === "UADMIN",
  });
};
const roster = (app: TestApp, ids: string[], nextCursor?: string) => {
  app.slack.workspaceMembers = async () => ({
    members: ids.map((id) => ({ id, team: "T1", active: true, admin: id === "UADMIN" })),
    nextCursor,
  });
};

describe("workspace invite claims", { skip: dbSkip }, () => {
  const db = useDatabase();
  let app: TestApp;
  beforeEach(async () => {
    app = startApp(db.pool());
    await db.pool().query("truncate reactping_slack.invites, reactping_slack.invite_settings");
    await seed(app, "T1", "UADMIN");
  });
  it("claims once across concurrent sends and respects the weekly interval", async () => {
    assert.equal(
      (await Promise.all(Array.from({ length: 8 }, () => app.store.claimInvite("T1", "UNEW", false)))).filter(Boolean)
        .length,
      1,
    );
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), undefined);
    app.clock.t += 7 * 86400000;
    assert.ok(await app.store.claimInvite("T1", "UNEW", true));
  });
  it("never invites connected members, and isolates opt-outs by workspace", async () => {
    assert.equal(await app.store.claimInvite("T1", "UADMIN", false), undefined);
    await app.store.stopInvites("T1", "UNEW");
    app.clock.t += 30 * 86400000;
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), undefined);
    assert.ok(await app.store.claimInvite("T2", "UNEW", false));
  });
  it("rechecks admin authority and allows any member to stop reminders", async () => {
    const invites = createInvites(app.store, app.slack, SITE);
    app.slack.workspaceMember = async (_token, user) => ({
      id: user,
      team: "T1",
      active: true,
      admin: user === "UADMIN",
    });
    await invites.action("T1", "UADMIN", "rp_invite_weekly_on");
    assert.equal((await app.store.inviteSettings("T1")).weekly, true);
    await app.store.setInvites("T1", "weekly", false);
    await invites.action("T1", "UOTHER", "rp_invite_weekly_on");
    assert.equal((await app.store.inviteSettings("T1")).weekly, false);
    await invites.action("T1", "UNEW", "rp_invite_stop");
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), undefined);
  });
  it("shows both settings with their state, who can change them, and the exact last invitation time", async () => {
    asAdmin(app);
    roster(app, ["UADMIN"]);
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    const off = readable(lastPage(app));
    assert.match(off, /^Admin Configuration\n/);
    assert.match(off, /Weekly reminders for members who haven't connected: \*Off\*/);
    assert.match(off, /Invite new members when they join: \*Off\*/);
    assert.match(off, /Any workspace admin or owner can change these settings/);
    assert.match(off, /No invitations sent yet/);
    assert.deepEqual(buttonsOf(lastPage(app)).slice(0, 2), [
      "Turn on -> rp_invite_weekly_on",
      "Turn on -> rp_invite_new_on",
    ]);

    await app.store.setInvites("T1", "weekly", true);
    await app.store.setInvites("T1", "new_members", true);
    const sentAt = app.clock.t;
    await app.store.claimInvite("T1", "UNEW", false);
    await app.store.logInvite("T1", "UNEW", "manual", "sent");
    app.clock.t += 3 * 86400000;
    roster(app, ["UADMIN", "UNEW"]);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    const on = readable(lastPage(app));
    assert.ok(
      on.includes(`Last invitations sent <!date^${Math.floor(sentAt / 1000)}^{date_short_pretty} ({ago})|`),
      on,
    );
    assert.match(on, /Weekly reminders for members who haven't connected: \*On\*/);
    assert.match(on, /Invite new members when they join: \*On\*/);
    assert.deepEqual(buttonsOf(lastPage(app)).slice(0, 2), [
      "Turn off -> rp_invite_weekly_off",
      "Turn off -> rp_invite_new_off",
    ]);
  });

  it("removes workspace settings, recipient records, and the invitation log on uninstall", async () => {
    await app.store.setInvites("T1", "weekly", true);
    await app.store.stopInvites("T1", "UNEW");
    await app.store.logInvite("T1", "UNEW", "manual", "sent");
    await app.store.deleteTeam("T1", "EvINVITEUNINSTALL", Math.floor(app.clock.t / 1000));
    // A DM that was in flight during the uninstall can't recreate what it deleted.
    await app.store.logInvite("T1", "ULATE", "manual", "sent");
    assert.equal((await app.store.inviteSettings("T1")).weekly, false);
    assert.equal(await app.store.lastInviteSent("T1"), undefined);
    for (const table of ["invites", "invite_settings", "invite_log"])
      assert.equal((await db.pool().query(`select * from reactping_slack.${table} where team_id = 'T1'`)).rowCount, 0);
  });
  it("preserves invitation settings and recipients when an older uninstall follows a later connection", async () => {
    await app.store.setInvites("T1", "weekly", true);
    await app.store.queueInvites("T1", ["UNEW"]);
    const current = await app.store.beginInstallation();
    assert.equal(
      await app.store.deleteTeam("T1", "EvSTALEINVITE", Math.floor(current.startedAt.getTime() / 1000) - 60),
      0,
    );
    assert.ok(await app.store.get("T1", "UADMIN"));
    assert.equal((await app.store.inviteSettings("T1")).weekly, true);
    assert.deepEqual(await app.store.invitedUsers("T1", false), ["UNEW"]);
  });
  it("opts out only users actually removed by a token revocation", async () => {
    const current = await app.store.beginInstallation();
    assert.equal(
      await app.store.deleteUsers("T1", ["UADMIN"], "EvSTALEUSER", Math.floor(current.startedAt.getTime() / 1000) - 60),
      0,
    );
    assert.equal((await db.pool().query("select 1 from reactping_slack.invites where user_id='UADMIN'")).rowCount, 0);
    assert.equal(
      await app.store.deleteUsers(
        "T1",
        ["UADMIN"],
        "EvCURRENTUSER",
        Math.floor(current.startedAt.getTime() / 1000) + 60,
      ),
      1,
    );
    assert.equal(await app.store.claimInvite("T1", "UADMIN", true), undefined);
  });

  it("daily worker skips roster access and reconnect prompts when only the optional roster scope is absent", async () => {
    app.slack.botScopes = [...REQUIRED_BOT_SCOPES];
    app.slack.workspaceMembers = async () => {
      throw new Error("roster must not be fetched");
    };
    const response = await daily(new Request(SITE, { headers: { authorization: "Bearer test" } }), {
      store: app.store,
      slack: app.slack,
      siteUrl: SITE,
      secret: "test",
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).reconnect.sent, 0);
    assert.equal(app.slack.callsTo("postMessage").length, 0);
  });

  it("a workspace missing the optional scope does not fail or block another workspace's invitations", async () => {
    await seed(app, "T2", "UADMIN");
    await app.store.queueInvites("T1", ["UNEW"]);
    await app.store.queueInvites("T2", ["UNEW"]);
    app.slack.workspaceMember = async (token, user) => {
      if (token.includes("T1")) throw new SlackCallError("failed", "missing_scope");
      return { id: user, team: "T2", active: true, admin: false };
    };
    const result = await createInvites(app.store, app.slack, SITE).daily();
    assert.equal(result.sent, 1);
    assert.equal(result.failed, 0);
    assert.equal(app.slack.callsTo("postMessage").length, 1);
    const row = await db.pool().query("select team_id from reactping_slack.invites where sent_at is not null");
    assert.deepEqual(row.rows, [{ team_id: "T2" }]);
  });
  it("stops a missing-scope send after one attempt and cancels short-interval discovery", async () => {
    await app.store.startInviteScan("T1");
    app.slack.workspaceMembers = async () => ({
      members: ["UNEWA", "UNEWB"].map((id) => ({ id, team: "T1", active: true, admin: false })),
      nextCursor: "next",
    });
    let attempts = 0;
    app.slack.postMessage = async () => {
      attempts++;
      throw new SlackCallError("failed", "missing_scope");
    };
    const result = await createInvites(app.store, app.slack, SITE).daily();
    assert.equal(result.failed, 0);
    assert.equal(result.skipped, 1);
    assert.equal(attempts, 1);
    assert.equal(await app.store.pendingInviteScan("T1"), undefined);
    assert.equal((await app.store.invitedUsers("T1", false)).length, 2);
    await app.store.startInviteScan("T1");
    assert.equal((await app.store.pendingInviteScan("T1"))?.cursor, null);
  });
  it("cancels discovery when roster access loses its scope", async () => {
    await app.store.startInviteScan("T1");
    app.slack.workspaceMembers = async () => {
      throw new SlackCallError("failed", "missing_scope");
    };
    assert.equal((await createInvites(app.store, app.slack, SITE).daily()).skipped, 1);
    assert.equal(await app.store.pendingInviteScan("T1"), undefined);
  });

  it("drains more than 100 queued recipients across bounded runs", async () => {
    const users = Array.from({ length: 101 }, (_, i) => "UMEMBER" + i);
    await app.store.queueInvites("T1", users);
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: false });
    const invites = createInvites(app.store, app.slack, SITE);
    assert.equal((await invites.daily()).sent, 100);
    assert.equal((await app.store.invitedUsers("T1", false)).length, 1);
    assert.equal((await invites.daily()).sent, 1);
    assert.equal(app.slack.callsTo("postMessage").length, 101);
  });

  it("leaves unsent recipients persisted when the send deadline expires", async () => {
    await app.store.queueInvites("T1", ["UNEWA", "UNEWB"]);
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: false });
    const original = app.slack.postMessage.bind(app.slack);
    app.slack.postMessage = async (...args) => {
      await original(...args);
      app.clock.t += 15001;
    };
    const result = await createInvites(app.store, app.slack, SITE, app.clock.now).daily();
    assert.equal(result.sent, 1);
    assert.equal((await app.store.invitedUsers("T1", false)).length, 1);
  });

  it("resumes a roster cursor after a later page is rate limited", async () => {
    await app.store.startInviteScan("T1");
    const cursors: (string | undefined)[] = [];
    let rejectNextPage = true;
    app.slack.workspaceMembers = async (_token, cursor) => {
      cursors.push(cursor);
      if (!cursor) return { members: [{ id: "UNEWA", team: "T1", active: true, admin: false }], nextCursor: "next" };
      if (rejectNextPage) throw new SlackCallError("rate_limited", "ratelimited");
      return { members: [{ id: "UNEWB", team: "T1", active: true, admin: false }] };
    };
    const invites = createInvites(app.store, app.slack, SITE);
    assert.equal((await invites.daily()).sent, 1);
    assert.equal((await app.store.pendingInviteScan("T1"))?.cursor, "next");
    assert.equal((await invites.daily()).failed, 1);
    assert.equal((await app.store.pendingInviteScan("T1"))?.cursor, "next");
    rejectNextPage = false;
    assert.equal((await invites.daily()).sent, 1);
    assert.equal(await app.store.pendingInviteScan("T1"), undefined);
    assert.deepEqual(cursors, [undefined, "next", "next"]);
  });

  it("releases a definitively rejected send and keeps ambiguous attempts claimed", async () => {
    await app.store.queueInvites("T1", ["UNEW"]);
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: false });
    const original = app.slack.postMessage.bind(app.slack);
    app.slack.postMessage = async () => {
      throw new SlackCallError("rate_limited", "ratelimited");
    };
    const invites = createInvites(app.store, app.slack, SITE);
    assert.equal((await invites.daily()).failed, 1);
    assert.deepEqual(await app.store.invitedUsers("T1", false), ["UNEW"]);
    app.slack.postMessage = original;
    assert.equal((await invites.daily()).sent, 1);

    await app.store.queueInvites("T1", ["UAMBIGUOUS"]);
    app.slack.postMessage = async () => {
      throw new Error("network timeout");
    };
    assert.equal((await invites.daily()).dm_failed, 1);
    assert.deepEqual(await app.store.invitedUsers("T1", false), []);
  });

  it("a late release cannot erase a newer claim or an opt-out", async () => {
    const old = (await app.store.claimInvite("T1", "UNEW", false))!;
    app.clock.t += 8 * 86400000;
    const fresh = (await app.store.claimInvite("T1", "UNEW", true))!;
    await app.store.releaseInvite("T1", "UNEW", old);
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), undefined);
    await app.store.stopInvites("T1", "UNEW");
    await app.store.releaseInvite("T1", "UNEW", fresh);
    app.clock.t += 8 * 86400000;
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), undefined);
  });

  it("posts one member page per request without disclosing opt-out status", async () => {
    asAdmin(app);
    roster(
      app,
      Array.from({ length: 120 }, (_, i) => "UMEMBER" + i),
      "next",
    );
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_list");
    const first = app.slack.callsTo("postMessage")[0]!.args;
    assert.equal(app.slack.callsTo("postMessage").length, 1);
    assert.match(readable(first[3]), /UMEMBER119/);
    assert.ok(buttonsOf(first[3]).includes("Invite everyone not yet invited -> rp_invite_send"));
    assert.ok(buttonsOf(first[3]).includes("Next members → -> rp_invite_list"));
    await app.store.stopInvites("T1", "UMEMBER1");
    await invites.action("T1", "UADMIN", "rp_invite_list");
    assert.deepEqual(app.slack.callsTo("postMessage")[1]!.args, first);
  });

  it("reviews and invites on one page, sends first invitations only, then shows who is already invited", async () => {
    asAdmin(app);
    await seed(app, "T1", "UCONNECTED");
    roster(app, ["UADMIN", "UCONNECTED", "UNEWA", "UNEWB", "UOLD"]);
    await app.store.setInvites("T1", "weekly", true);
    await app.store.claimInvite("T1", "UOLD", false);
    await app.store.logInvite("T1", "UOLD", "manual", "sent");
    // UOLD's weekly reminder is due, but only the weekly schedule may send it.
    app.clock.t += 8 * 86400000;
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    const review = readable(lastPage(app));
    assert.match(review, /\*Connected \(2\)\*\n<@UADMIN>, <@UCONNECTED>/);
    assert.match(review, /\*Not invited yet \(2\)\*\n<@UNEWA>, <@UNEWB>/);
    assert.match(
      review,
      /\*Invited \(1\)\* · Last invitations sent <!date\^\d+\^\{date_short_pretty\} \(\{ago\}\)\|[^>]+>\n<@UOLD>/,
    );
    assert.ok(buttonsOf(lastPage(app)).includes("Invite 2 people -> rp_invite_send"));

    await invites.action("T1", "UADMIN", "rp_invite_send");
    const sent = app.slack.callsTo("postMessage").slice(1);
    assert.deepEqual(
      sent.filter((call) => call.args[1] !== "UADMIN").map((call) => call.args[1]),
      ["UNEWA", "UNEWB"],
    );
    const after = readable(lastPage(app));
    assert.match(after, /Invitations sent to members who haven't opted out\./);
    assert.match(after, /\*Not invited yet \(0\)\*\nNone/);
    assert.match(after, /\*Invited \(3\)\*/);
    assert.ok(!buttonsOf(lastPage(app)).some((b) => b.endsWith("rp_invite_send")));
  });

  it("shows one weekly status line, and says when everyone has been invited instead of an Invite button", async () => {
    asAdmin(app);
    roster(app, ["UADMIN"]);
    await app.store.setInvites("T1", "weekly", true);
    const invites = createInvites(app.store, app.slack, SITE);
    const reminds = /ReactPing reminds invited members once a week until they connect\./;
    const nobody = /Weekly reminders go only to invited members\. Nobody has been invited yet\./;
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    const connected = readable(lastPage(app));
    assert.match(connected, /Everyone in this workspace has connected/);
    assert.match(connected, /On\*\nReactPing reminds/, "right under the weekly setting");
    assert.doesNotMatch(connected, /Everyone has been invited/);
    assert.ok(!buttonsOf(lastPage(app)).some((b) => b.endsWith("rp_invite_send")));

    roster(app, ["UADMIN", "UNEW"]);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    const waiting = readable(lastPage(app));
    assert.match(waiting, nobody);
    assert.doesNotMatch(waiting, reminds, "one status line, not two");
    await invites.action("T1", "UADMIN", "rp_invite_list", "next");
    assert.match(readable(lastPage(app)), reminds, "rounds start on page one, so a later page can't tell");

    await invites.action("T1", "UADMIN", "rp_invite_send");
    const invited = readable(lastPage(app));
    assert.match(invited, reminds);
    assert.doesNotMatch(invited, nobody);
    assert.match(invited, /\*Invited \(1\)\*[^\n]*\n<@UNEW>\nEveryone has been invited\./);
    assert.ok(!buttonsOf(lastPage(app)).some((b) => b.endsWith("rp_invite_send")));

    await app.store.setInvites("T1", "weekly", false);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    assert.doesNotMatch(readable(lastPage(app)), new RegExp(`${reminds.source}|${nobody.source}`));
  });

  it("moves opted-out members to invited with the same round, without DMing them or counting as a send", async () => {
    asAdmin(app);
    roster(app, ["UADMIN", "UQUIT"]);
    // UQUIT connected once and disconnected, which opts them out without an invitation.
    await app.store.stopInvites("T1", "UQUIT");
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    assert.match(readable(lastPage(app)), /Not invited yet \(1\)\*\n<@UQUIT>/);
    await invites.action("T1", "UADMIN", "rp_invite_send");
    assert.deepEqual(
      app.slack
        .callsTo("postMessage")
        .map((call) => call.args[1])
        .filter((user) => user !== "UADMIN"),
      [],
    );
    const after = readable(lastPage(app));
    assert.match(after, /\*Invited \(1\)\* · No invitations sent yet\n<@UQUIT>/);
    app.clock.t += 8 * 86400000;
    assert.equal(await app.store.claimInvite("T1", "UQUIT", true), undefined);
  });

  it("groups members by round, not delivery, so a rate-limited round never sets opted-out members apart", async () => {
    asAdmin(app);
    roster(app, ["UADMIN", "UNEW", "UQUIT"]);
    await app.store.stopInvites("T1", "UQUIT");
    app.slack.postMessage = async (_token, channel, ...rest) => {
      if (channel !== "UADMIN") throw new SlackCallError("rate_limited", "ratelimited");
      app.slack.calls.push({ method: "postMessage", args: [_token, channel, ...rest] });
    };
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_send");
    const page = readable(lastPage(app));
    assert.match(page, /Some invitations couldn't be sent/);
    assert.match(page, /\*Not invited yet \(0\)\*/);
    assert.match(page, /\*Invited \(2\)\* · No invitations sent yet\n<@UNEW>, <@UQUIT>/);
    assert.deepEqual(await app.store.invitedUsers("T1", false), ["UNEW"], "UNEW stays queued for delivery");
  });

  it("keeps a queued member's place when they opt out, and counts only confirmed sends as the last invitation, even after an opt-out", async () => {
    await app.store.startInviteScan("T1");
    await app.store.advanceInviteScan("T1", (await app.store.pendingInviteScan("T1"))!, ["UQUEUED", "USENT"]);
    const sentAt = app.clock.t;
    await app.store.claimInvite("T1", "USENT", false);
    await app.store.logInvite("T1", "USENT", "manual", "sent");
    app.clock.t += 60000;
    // A claim whose DM failed or never confirmed is not a send.
    await app.store.claimInvite("T1", "UQUEUED", false);
    await app.store.logInvite("T1", "UQUEUED", "manual", "failed", "request_failed");
    await app.store.stopInvites("T1", "UQUEUED");
    assert.deepEqual([...(await app.store.invitedAmong("T1", ["UQUEUED", "USENT", "UNEVER"]))].sort(), [
      "UQUEUED",
      "USENT",
    ]);
    assert.equal((await app.store.lastInviteSent("T1"))?.getTime(), sentAt);
    await app.store.stopInvites("T1", "USENT");
    assert.equal((await app.store.lastInviteSent("T1"))?.getTime(), sentAt, "an opt-out never moves the time");
  });

  it("starts each manual round from the first roster page, so members on scanned pages are included", async () => {
    asAdmin(app);
    await app.store.startInviteScan("T1");
    await app.store.advanceInviteScan("T1", (await app.store.pendingInviteScan("T1"))!, [], "page-2");
    const cursors: (string | undefined)[] = [];
    app.slack.workspaceMembers = async (_token, cursor) => {
      cursors.push(cursor);
      return { members: [{ id: "ULATE", team: "T1", active: true, admin: false }] };
    };
    await createInvites(app.store, app.slack, SITE).action("T1", "UADMIN", "rp_invite_send");
    assert.equal(cursors[0], undefined);
    assert.ok(app.slack.callsTo("postMessage").some((call) => call.args[1] === "ULATE"));
  });

  it("still shows the result and settings when the member list fails after sending", async () => {
    asAdmin(app);
    let calls = 0;
    app.slack.workspaceMembers = async () => {
      if (calls++) throw new SlackCallError("rate_limited", "ratelimited");
      return { members: [{ id: "UNEW", team: "T1", active: true, admin: false }] };
    };
    await createInvites(app.store, app.slack, SITE).action("T1", "UADMIN", "rp_invite_send");
    const page = readable(lastPage(app));
    assert.match(page, /Invitations sent to members who haven't opted out/);
    assert.match(page, /Couldn't load the member list right now/);
    assert.match(page, /Weekly reminders for members who haven't connected/);
  });

  it("shows the read-only page, never the toggles, when the member list loses its permission", async () => {
    asAdmin(app);
    app.slack.workspaceMembers = async () => {
      throw new SlackCallError("failed", "missing_scope");
    };
    await createInvites(app.store, app.slack, SITE).action("T1", "UADMIN", "rp_invite_manage");
    const page = lastPage(app);
    assert.match(readable(page), /Reconnect ReactPing to list members and change these settings\./);
    assert.doesNotMatch(JSON.stringify(page), /rp_invite_/);
  });

  it("answers a settings click even when Slack can't confirm the admin right now", async () => {
    app.slack.workspaceMember = async () => {
      throw new SlackCallError("rate_limited", "ratelimited");
    };
    await createInvites(app.store, app.slack, SITE).action("T1", "UADMIN", "rp_invite_weekly_on");
    assert.match(readable(lastPage(app)), /Couldn't check your admin status with Slack\. Try again in a minute\./);
    assert.equal((await app.store.inviteSettings("T1")).weekly, false);
  });

  it("gives non-admins the menu instead of settings, and Reconnect where admins can't be checked", async () => {
    asAdmin(app);
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UOTHER", "rp_invite_manage");
    assert.match(readable(lastPage(app)), /^Connect ReactPing\n/);
    app.slack.workspaceMember = async () => {
      throw new SlackCallError("failed", "missing_scope");
    };
    await invites.action("T1", "UADMIN", "rp_invite_weekly_on");
    assert.equal((await app.store.inviteSettings("T1")).weekly, false);
    assert.match(readable(lastPage(app)), /Reconnect ReactPing to list members and change these settings/);
    assert.equal(await invites.role("T1", "UADMIN"), "reconnect");
    await assert.rejects(app.store.stopInvites("bad", "UNEW"), { code: "23514" });
    await assert.rejects(app.store.stopInvites("T1", "bad"), { code: "23514" });
  });

  it("keeps a scan restarted after a reconnect when an older run loses its permission", async () => {
    await app.store.startInviteScan("T1");
    app.slack.workspaceMembers = async () => {
      // An admin reconnects (new bot token) while this run's roster call fails with the old one.
      await seed(app, "T1", "URECONNECT");
      await app.store.startInviteScan("T1");
      throw new SlackCallError("failed", "missing_scope");
    };
    const original = app.store.workspaceBot.bind(app.store);
    let first = true;
    app.store.workspaceBot = async (team) => (first ? ((first = false), "xoxb-old") : original(team));
    assert.equal((await createInvites(app.store, app.slack, SITE).daily()).skipped, 1);
    assert.ok(await app.store.pendingInviteScan("T1"));
  });

  it("recovers expired roster cursors without deleting already queued recipients", async () => {
    await app.store.startInviteScan("T1");
    await app.store.advanceInviteScan("T1", (await app.store.pendingInviteScan("T1"))!, ["UNEWA"], "expired");
    app.slack.workspaceMembers = async () => {
      throw new SlackCallError("failed", "invalid_cursor");
    };
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: false });
    assert.equal((await createInvites(app.store, app.slack, SITE).daily()).sent, 1);
    assert.equal((await app.store.pendingInviteScan("T1"))?.cursor, null);
  });

  it("logs every invitation attempt with why it went out and what Slack said", async () => {
    const log = async () =>
      (
        await db.pool().query("select user_id, kind, result, error from reactping_slack.invite_log order by id")
      ).rows.map((r) => [r.user_id, r.kind, r.result, r.error]);
    await db.pool().query("truncate reactping_slack.invite_log");
    asAdmin(app);
    const invites = createInvites(app.store, app.slack, SITE);
    roster(app, ["UADMIN", "UFIRST"]);
    await invites.action("T1", "UADMIN", "rp_invite_send");
    app.clock.t += 60000; // Distinct claim times, so the daily run's order is fixed.
    await app.store.setInvites("T1", "new_members", true);
    await invites.joined("T1", "UJOINED");
    await invites.joined("T1", "UJOINED"); // Already invited: the claim is refused.
    await app.store.setInvites("T1", "weekly", true);
    app.clock.t += 8 * 86400000;
    const post = app.slack.postMessage.bind(app.slack);
    app.slack.postMessage = async (...args) => {
      await post(...args);
      if (args[1] === "UJOINED") throw new SlackCallError("failed", "cannot_dm_bot");
    };
    roster(app, ["UADMIN", "UFIRST", "UJOINED"]);
    await invites.daily();
    assert.deepEqual(await log(), [
      ["UFIRST", "manual", "sent", null],
      ["UJOINED", "new_member", "sent", null],
      ["UJOINED", "new_member", "skipped", null],
      ["UFIRST", "weekly", "sent", null],
      ["UJOINED", "weekly", "failed", "cannot_dm_bot"],
    ]);
  });

  it("the last-sent backfill counts the old code's claims, never the new code's failed sends", async () => {
    const migration = readFileSync(
      new URL("../supabase/migrations/20261211180000_reactping_invite_log.sql", import.meta.url),
      "utf8",
    );
    const backfill = migration.slice(migration.lastIndexOf("insert into reactping_slack.invite_settings"));
    const oldSend = app.clock.t;
    await app.store.claimInvite("T1", "UOLD", false); // Old code: a claim, no log row.
    app.clock.t += 60000;
    await app.store.claimInvite("T1", "UNEW", false); // New code: the DM failed ambiguously, so the claim stays.
    await app.store.logInvite("T1", "UNEW", "manual", "failed", "request_failed");
    await db.pool().query(backfill);
    await db.pool().query(backfill); // Safe to repeat.
    assert.equal((await app.store.lastInviteSent("T1"))?.getTime(), oldSend);
  });

  it("still logs a refused invitation when releasing its claim fails", async () => {
    await db.pool().query("truncate reactping_slack.invite_log");
    await app.store.setInvites("T1", "new_members", true);
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: false });
    app.slack.postMessage = async () => {
      throw new SlackCallError("failed", "cannot_dm_bot");
    };
    app.store.releaseInvite = async () => {
      throw new Error("connection lost");
    };
    await assert.rejects(createInvites(app.store, app.slack, SITE).joined("T1", "UNEW"), /connection lost/);
    const { rows } = await db.pool().query("select result, error from reactping_slack.invite_log");
    assert.deepEqual(rows, [{ result: "failed", error: "cannot_dm_bot" }]);
  });

  it("a refused reminder keeps the earlier invitation, so it stays a weekly reminder", async () => {
    const first = (await app.store.claimInvite("T1", "UNEW", false))!;
    assert.equal(first.prior, null);
    app.clock.t += 8 * 86400000;
    const reminder = (await app.store.claimInvite("T1", "UNEW", true))!;
    assert.equal(reminder.prior?.getTime(), first.at.getTime());
    await app.store.releaseInvite("T1", "UNEW", reminder);
    assert.equal(await app.store.claimInvite("T1", "UNEW", false), undefined, "not a first invitation again");
    assert.equal((await app.store.claimInvite("T1", "UNEW", true))?.prior?.getTime(), first.at.getTime());
  });

  it("a request for an older scan can't advance, reset, or cancel a scan an admin restarted", async () => {
    await app.store.startInviteScan("T1");
    await app.store.advanceInviteScan("T1", (await app.store.pendingInviteScan("T1"))!, [], "page-2");
    const stale = (await app.store.pendingInviteScan("T1"))!;
    await app.store.startInviteScan("T1");
    const fresh = (await app.store.pendingInviteScan("T1"))!;
    assert.deepEqual([fresh.cursor, fresh.generation], [null, stale.generation + 1]);
    await app.store.advanceInviteScan("T1", { cursor: null, generation: stale.generation }, ["USTALE"], "page-9");
    await app.store.resetInviteScan("T1", stale);
    await app.store.cancelInviteScan("T1", stale);
    assert.deepEqual(await app.store.pendingInviteScan("T1"), fresh);
    assert.deepEqual(await app.store.invitedAmong("T1", ["USTALE"]), new Set());
  });

  it("shows admins how many reactions went to members who haven't connected in the last 7 days", async () => {
    asAdmin(app);
    roster(app, ["UADMIN"]);
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    assert.doesNotMatch(readable(lastPage(app)), /Last 7 days/, "nothing to say when nothing was missed");
    await app.store.countOutcome("T1", "not_connected");
    await app.store.countOutcome("T2", "not_connected"); // Another workspace's never counts here.
    await app.store.countOutcome("T1", "sent");
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    assert.match(readable(lastPage(app)), /Last 7 days: 1 reaction went to members who haven't connected\./);
    app.clock.t -= 3 * 86400000;
    await app.store.countOutcome("T1", "not_connected");
    app.clock.t -= 5 * 86400000; // Older than 7 days from now.
    await app.store.countOutcome("T1", "not_connected");
    app.clock.t += 8 * 86400000;
    assert.equal(await app.store.missedReactions("T1"), 2);
    app.slack.workspaceMember = async () => {
      throw new SlackCallError("failed", "missing_scope");
    };
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    assert.match(readable(lastPage(app)), /Last 7 days: 2 reactions went to members who haven't connected\./);
  });

  it("scan-only wakeups run no reconnect or announcement campaign", async () => {
    app.slack.authTest = async () => {
      throw new Error("must not run reconnect checks");
    };
    app.store.dueAnnouncement = async () => {
      throw new Error("must not run announcements");
    };
    const res = await daily(new Request(SITE + "?invitations=1", { headers: { authorization: "Bearer test" } }), {
      store: app.store,
      slack: app.slack,
      siteUrl: SITE,
      secret: "test",
    });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(await res.json()), ["invites"]);
  });
});
