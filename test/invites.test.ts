import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { daily } from "../src/daily.ts";
import { REQUIRED_BOT_SCOPES, SlackCallError } from "../src/slack.ts";
import { createInvites } from "../src/invites.ts";
import { dbSkip, seed, SITE, startApp, useDatabase, type TestApp } from "./helpers.ts";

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
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), false);
    app.clock.t += 7 * 86400000;
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), true);
  });
  it("never invites connected members, and isolates opt-outs by workspace", async () => {
    assert.equal(await app.store.claimInvite("T1", "UADMIN", false), false);
    await app.store.stopInvites("T1", "UNEW");
    app.clock.t += 30 * 86400000;
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), false);
    assert.equal(await app.store.claimInvite("T2", "UNEW", false), true);
  });
  it("rechecks admin authority and allows any member to stop reminders", async () => {
    const invites = createInvites(app.store, app.slack, SITE);
    await invites.action("T1", "UADMIN", "rp_invite_weekly_on");
    assert.equal((await app.store.inviteSettings("T1")).weekly, false);
    await invites.action("T1", "UNEW", "rp_invite_stop");
    assert.equal(await app.store.claimInvite("T1", "UNEW", true), false);
  });
  it("removes workspace settings and recipient records on uninstall", async () => {
    await app.store.setInvites("T1", "weekly", true);
    await app.store.stopInvites("T1", "UNEW");
    await app.store.deleteTeam("T1");
    assert.equal((await app.store.inviteSettings("T1")).weekly, false);
    assert.equal((await db.pool().query("select * from reactping_slack.invites")).rowCount, 0);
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
    app.slack.workspaceMembers = async (token) => {
      if (token.includes("T1")) throw new SlackCallError("failed", "missing_scope");
      return [{ id: "UNEW", team: "T2", active: true, admin: false }];
    };
    assert.equal(await createInvites(app.store, app.slack, SITE).daily(), true);
    assert.equal(app.slack.callsTo("postMessage").length, 1);
    const row = await db.pool().query("select team_id from reactping_slack.invites where sent_at is not null");
    assert.deepEqual(row.rows, [{ team_id: "T2" }]);
  });
});
