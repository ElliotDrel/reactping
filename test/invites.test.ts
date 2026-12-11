import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { daily } from "../src/daily.ts";
import { REQUIRED_BOT_SCOPES, SlackCallError } from "../src/slack.ts";
import { createInvites } from "../src/invites.ts";
import { dbSkip, seed, SITE, startApp, useDatabase, type TestApp } from "./helpers.ts";

function actionText(options: unknown, actionId: string): string {
  const { blocks } = options as { blocks: { elements?: { action_id: string; text: { text: string } }[] }[] };
  const action = blocks.flatMap((block) => block.elements ?? []).find((element) => element.action_id === actionId);
  assert.ok(action, `Missing admin button: ${actionId}`);
  return action.text.text;
}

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
  it("explains workspace-wide admin authority and each invitation control with current settings", async () => {
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    const off = JSON.stringify(app.slack.callsTo("postMessage")[0]!.args);
    assert.match(off, /Any Slack workspace admin or owner can edit/);
    assert.match(off, /Remind invited members weekly until they connect or opt out/);
    assert.match(off, /No invitations sent yet/);
    assert.equal(actionText(app.slack.callsTo("postMessage")[0]!.args[3], "rp_invite_list"), "📤 Review and invite");

    assert.match(off, /Weekly invitation reminders: Off/);
    assert.match(off, /Turn on weekly reminders/);
    for (const actionId of ["rp_invite_weekly_on", "rp_invite_new_on"])
      assert.ok(
        actionText(app.slack.callsTo("postMessage")[0]!.args[3], actionId).startsWith("⚪"),
        `${actionId} should show the off emoji`,
      );
    await app.store.setInvites("T1", "weekly", true);
    await app.store.setInvites("T1", "new_members", true);
    await app.store.claimInvite("T1", "UNEW", false);
    await invites.action("T1", "UADMIN", "rp_invite_manage");
    const on = JSON.stringify(app.slack.callsTo("postMessage")[1]!.args);
    assert.match(on, /Last invitations sent <!date\^/);
    assert.match(on, /Weekly invitation reminders: On/);
    assert.match(on, /Turn off weekly reminders/);
    for (const actionId of ["rp_invite_weekly_off", "rp_invite_new_off"])
      assert.ok(
        actionText(app.slack.callsTo("postMessage")[1]!.args[3], actionId).startsWith("🟢"),
        `${actionId} should show the on emoji`,
      );
    assert.match(on, /Invite new members automatically: On/);
    assert.match(on, /Turn off new-member invites/);
  });

  it("removes workspace settings and recipient records on uninstall", async () => {
    await app.store.setInvites("T1", "weekly", true);
    await app.store.stopInvites("T1", "UNEW");
    await app.store.deleteTeam("T1", "EvINVITEUNINSTALL", Math.floor(app.clock.t / 1000));
    assert.equal((await app.store.inviteSettings("T1")).weekly, false);
    assert.equal((await db.pool().query("select * from reactping_slack.invites")).rowCount, 0);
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
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    app.slack.workspaceMembers = async () => ({
      members: Array.from({ length: 120 }, (_, i) => ({ id: "UMEMBER" + i, team: "T1", active: true, admin: false })),
      nextCursor: "next",
    });
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_list");
    const first = app.slack.callsTo("postMessage")[0]!.args;
    assert.equal(app.slack.callsTo("postMessage").length, 1);
    assert.match(JSON.stringify(first[3]), /UMEMBER119/);
    assert.match(JSON.stringify(first[3]), /Next members/);
    assert.equal(actionText(first[3], "rp_invite_confirm"), "📤 Invite everyone not yet invited");
    await app.store.stopInvites("T1", "UMEMBER1");
    await invites.action("T1", "UADMIN", "rp_invite_list");
    assert.deepEqual(app.slack.callsTo("postMessage")[1]!.args, first);
  });

  it("reviews and invites on one screen, sends first invitations only, then shows who is already invited", async () => {
    const roster = ["UADMIN", "UNEWA", "UNEWB", "UOLD"];
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    app.slack.workspaceMembers = async () => ({
      members: roster.map((id) => ({ id, team: "T1", active: true, admin: id === "UADMIN" })),
    });
    await app.store.setInvites("T1", "weekly", true);
    await app.store.claimInvite("T1", "UOLD", false);
    // UOLD's weekly reminder is due, but only the weekly schedule may send it.
    app.clock.t += 8 * 86400000;
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_list");
    const review = app.slack.callsTo("postMessage")[0]!.args[3];
    assert.match(JSON.stringify(review), /Not invited yet \(2\)\*\\n<@UNEWA>, <@UNEWB>/);
    assert.match(JSON.stringify(review), /Invited, not connected yet \(1\)\*\\n<@UOLD>/);
    assert.match(JSON.stringify(review), /Last invitations sent <!date\^\d+\^\{date_short_pretty\} \(\{ago\}\)\|/);
    assert.equal(actionText(review, "rp_invite_confirm"), "📤 Invite 2 members");

    await invites.action("T1", "UADMIN", "rp_invite_confirm");
    const sent = app.slack.callsTo("postMessage").slice(1);
    assert.deepEqual(
      sent.filter((call) => call.args[1] !== "UADMIN").map((call) => call.args[1]),
      ["UNEWA", "UNEWB"],
    );
    const after = JSON.stringify(sent.at(-1)!.args[3]);
    assert.match(after, /Invitations sent\./);
    assert.match(after, /Everyone who hasn't connected has been invited\.\*/);
    assert.match(after, /Invited, not connected yet \(3\)/);
    assert.doesNotMatch(after, /rp_invite_confirm|rp_invite_weekly_on/);
  });

  it("shows an everyone-connected state and offers weekly reminders once everyone is invited", async () => {
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    const members = [{ id: "UADMIN", team: "T1", active: true, admin: true }];
    app.slack.workspaceMembers = async () => ({ members });
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_list");
    const connected = JSON.stringify(app.slack.callsTo("postMessage")[0]!.args[3]);
    assert.match(connected, /Everyone in this workspace has connected/);
    assert.match(connected, /No invitations sent yet/);
    assert.doesNotMatch(connected, /rp_invite_confirm|rp_invite_weekly_on/);

    members.push({ id: "UOLD", team: "T1", active: true, admin: false });
    await app.store.claimInvite("T1", "UOLD", false);
    await invites.action("T1", "UADMIN", "rp_invite_list");
    const invited = app.slack.callsTo("postMessage")[1]!.args[3];
    assert.match(JSON.stringify(invited), /Turn on weekly reminders to nudge them/);
    assert.match(JSON.stringify(invited), /"action_id":"rp_invite_weekly_on","value":"list"/);
    await invites.action("T1", "UADMIN", "rp_invite_weekly_on", "list");
    assert.equal((await app.store.inviteSettings("T1")).weekly, true);
    const saved = JSON.stringify(app.slack.callsTo("postMessage")[2]!.args[3]);
    assert.match(saved, /Weekly reminder setting saved/);
    assert.match(saved, /Weekly reminders are on/);
    assert.doesNotMatch(saved, /rp_invite_weekly_on/);
  });

  it("moves opted-out members to invited with the same round, without DMing them", async () => {
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: true });
    app.slack.workspaceMembers = async () => ({
      members: ["UADMIN", "UNEW", "UQUIT"].map((id) => ({ id, team: "T1", active: true, admin: id === "UADMIN" })),
    });
    // UQUIT connected once and disconnected, which opts them out without an invitation timestamp.
    await app.store.stopInvites("T1", "UQUIT");
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_list");
    assert.match(JSON.stringify(app.slack.callsTo("postMessage")[0]!.args[3]), /Not invited yet \(2\)/);
    await invites.action("T1", "UADMIN", "rp_invite_confirm");
    const sent = app.slack.callsTo("postMessage").slice(1);
    assert.deepEqual(
      sent.filter((call) => call.args[1] !== "UADMIN").map((call) => call.args[1]),
      ["UNEW"],
    );
    assert.match(JSON.stringify(sent.at(-1)!.args[3]), /Invited, not connected yet \(2\)\*\\n<@UNEW>, <@UQUIT>/);
    app.clock.t += 8 * 86400000;
    assert.equal(await app.store.claimInvite("T1", "UQUIT", true), undefined);
  });

  it("skips optional-scope admin welcome failures and rejects malformed identities in storage", async () => {
    app.slack.workspaceMember = async () => {
      throw new SlackCallError("failed", "missing_scope");
    };
    await createInvites(app.store, app.slack, SITE).welcome("T1", "UADMIN", "test");
    assert.equal(app.slack.callsTo("postMessage").length, 0);
    await assert.rejects(app.store.stopInvites("bad", "UNEW"), { code: "23514" });
    await assert.rejects(app.store.stopInvites("T1", "bad"), { code: "23514" });
  });
  it("recovers expired roster cursors without deleting already queued recipients", async () => {
    await app.store.startInviteScan("T1");
    await app.store.advanceInviteScan("T1", null, ["UNEWA"], "expired");
    app.slack.workspaceMembers = async () => {
      throw new SlackCallError("failed", "invalid_cursor");
    };
    app.slack.workspaceMember = async (_token, user) => ({ id: user, team: "T1", active: true, admin: false });
    assert.equal((await createInvites(app.store, app.slack, SITE).daily()).sent, 1);
    assert.equal((await app.store.pendingInviteScan("T1"))?.cursor, null);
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
