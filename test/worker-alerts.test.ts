import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { daily } from "../src/daily.ts";
import { BOT_SCOPES, SlackCallError } from "../src/slack.ts";
import { dbSkip, seed, SITE, startApp, useDatabase, type TestApp } from "./helpers.ts";

const SECRET = "cron-secret-for-tests";
const MINUTE = 60_000;

describe("daily worker failure alerts", { skip: dbSkip }, () => {
  const db = useDatabase();
  let app: TestApp;
  let alerts: string[];
  beforeEach(async () => {
    await db.pool().query("truncate net._http_response, reactping_slack.invites, reactping_slack.invite_settings");
    app = startApp(db.pool());
    app.slack.botScopes = [...BOT_SCOPES];
    await seed(app, "T1", "UAUTHOR");
    alerts = [];
  });

  const run = (invitations = false) =>
    daily(
      new Request(`https://functions.example.test/reactping-daily${invitations ? "?invitations=1" : ""}`, {
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      {
        store: app.store,
        slack: app.slack,
        siteUrl: SITE,
        secret: SECRET,
        alert: async (text) => {
          alerts.push(text);
        },
      },
    );
  /** A response pg_net recorded `minutesAgo` before the test clock's now. */
  const recorded = (status: number, minutesAgo: number) =>
    db
      .pool()
      .query("insert into net._http_response (status_code, created) values ($1, $2)", [
        status,
        new Date(app.clock.t - minutesAgo * MINUTE),
      ]);
  const failDatabase = () => {
    app.store.teams = async () => {
      throw Object.assign(new Error("terminating connection"), { code: "57P01" });
    };
  };

  it("alerts once with the failed step and error code when a daily step fails", async () => {
    app.store.dueAnnouncement = async () => {
      throw Object.assign(new Error("relation does not exist"), { code: "42P01" });
    };
    assert.equal((await run()).status, 500);
    assert.deepEqual(alerts.length, 1);
    assert.match(alerts[0]!, /^ReactPing daily run failed: daily_announcement: db_42P01\. /);
    assert.doesNotMatch(alerts[0]!, /T1|UAUTHOR|xox/, "no Slack IDs or tokens");
  });

  it("names every failed daily step, including invitations that failed to send", async () => {
    await app.store.startInviteScan("T1");
    app.slack.workspaceMembers = async () => {
      throw new SlackCallError("rate_limited", "ratelimited");
    };
    // The reconnect step's workspace lookup fails; the invite step's succeeds, then its workspace fails to send.
    const teams = app.store.teams.bind(app.store);
    let lookups = 0;
    app.store.teams = async () => {
      if (lookups++ === 0) throw new TypeError("bad response");
      return teams();
    };
    assert.equal((await run()).status, 500);
    assert.match(alerts[0]!, /failed: daily_reconnect: TypeError, daily_invites: invites_failed\. /);
  });

  it("stays quiet when every step succeeds", async () => {
    assert.equal((await run()).status, 200);
    assert.equal((await run(true)).status, 200);
    assert.deepEqual(alerts, []);
  });

  it("the daily run alerts even when the worker failed within the hour: it runs once a day", async () => {
    await recorded(500, 5);
    failDatabase();
    assert.equal((await run()).status, 500);
    assert.equal(alerts.length, 1);
  });

  it("the every-minute invite scan alerts once per failure streak, not every minute", async () => {
    failDatabase();
    assert.equal((await run(true)).status, 500);
    assert.deepEqual(alerts, [
      'ReactPing invite scan failed: invite_batch: db_57P01. See "Worker failures" in docs/setup.md; ' +
        "the reactping-daily function logs are kept about a day.",
    ]);

    // pg_net logs that 500; the following minutes' failures stay quiet while any failure is under an hour old.
    for (let minute = 1; minute <= 90; minute++) {
      await recorded(500, 1);
      app.clock.t += MINUTE;
      assert.equal((await run(true)).status, 500);
    }
    assert.equal(alerts.length, 1, "one alert for a 90-minute streak");

    // An hour with no failures ends the streak, so the next failure alerts again.
    app.clock.t += 61 * MINUTE;
    await recorded(200, 1);
    assert.equal((await run(true)).status, 500);
    assert.equal(alerts.length, 2);
  });

  it("the invite scan alerts when a workspace's invitations fail to send", async () => {
    await recorded(404, 5); // Not a worker failure: only 5xx responses count.
    await app.store.startInviteScan("T1");
    app.slack.workspaceMembers = async () => {
      throw new SlackCallError("rate_limited", "ratelimited");
    };
    assert.equal((await run(true)).status, 500);
    assert.match(alerts[0]!, /^ReactPing invite scan failed: invite_batch: invites_failed\. /);
  });

  it("a failing alert never changes the response", async () => {
    failDatabase();
    const res = await daily(
      new Request("https://functions.example.test/reactping-daily", {
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      {
        store: app.store,
        slack: app.slack,
        siteUrl: SITE,
        secret: SECRET,
        alert: async () => {
          throw new Error("vault unavailable");
        },
      },
    );
    assert.equal(res.status, 500);
  });

  it("an unauthenticated request never alerts", async () => {
    failDatabase();
    const res = await daily(new Request("https://functions.example.test/reactping-daily"), {
      store: app.store,
      slack: app.slack,
      siteUrl: SITE,
      secret: SECRET,
      alert: async (text) => {
        alerts.push(text);
      },
    });
    assert.equal(res.status, 401);
    assert.deepEqual(alerts, []);
  });
});
