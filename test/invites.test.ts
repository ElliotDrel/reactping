import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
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
});
