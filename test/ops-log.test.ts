import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import type { DailyDeps } from "../src/daily.ts";
import { daily } from "../src/daily.ts";
import { BOT_SCOPES, SlackCallError } from "../src/slack.ts";
import { dbSkip, SITE, seed, startApp, useDatabase, type TestApp } from "./helpers.ts";

const SECRET = "cron-secret-for-tests";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON read back from the database, for assertions.
type Row = { source: string; kind: string; summary: string; details: Record<string, any>; alerted: boolean };

/** The command a supabase/ops/ file schedules (its $$ … $$ body), to run against the test stand-ins. */
const jobCommand = (file: string) =>
  /\$\$([\s\S]*?)\$\$/.exec(readFileSync(new URL(`../supabase/ops/${file}`, import.meta.url), "utf8"))![1]!;

describe("ops log and worker failure alerts", { skip: dbSkip }, () => {
  const db = useDatabase();
  let app: TestApp;
  let alerts: string[];
  beforeEach(async () => {
    await db.pool().query("truncate reactping_slack.invites, reactping_slack.invite_settings, net.requests");
    app = startApp(db.pool());
    app.slack.botScopes = [...BOT_SCOPES];
    await seed(app, "T1", "UAUTHOR");
    alerts = [];
  });

  const deps = (overrides: Partial<DailyDeps> = {}): DailyDeps => ({
    store: app.store,
    slack: app.slack,
    siteUrl: SITE,
    secret: SECRET,
    alert: async (text) => {
      alerts.push(text);
      return true;
    },
    ...overrides,
  });
  const run = (invitations = false, overrides: Partial<DailyDeps> = {}) =>
    daily(
      new Request(`https://functions.example.test/reactping-daily${invitations ? "?invitations=1" : ""}`, {
        headers: { authorization: `Bearer ${SECRET}` },
      }),
      deps(overrides),
    );
  const events = async (): Promise<Row[]> =>
    (
      await db
        .pool()
        .query("select source, kind, summary, details, alerted from reactping_slack.ops_events order by id")
    ).rows;
  const failDatabase = () => {
    app.store.teams = async () => {
      throw Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" });
    };
  };

  describe("daily run", () => {
    it("records every run with its full result, and stays quiet in Slack when it succeeds", async () => {
      assert.equal((await run()).status, 200);
      const [row] = await events();
      assert.deepEqual(
        { ...row, details: undefined },
        {
          source: "daily",
          kind: "run",
          summary: "ReactPing daily run succeeded",
          details: undefined,
          alerted: false,
        },
      );
      assert.equal(row!.details.ok, true);
      assert.deepEqual(row!.details.result.reconnect, { workspaces: 1, outdated: 0, sent: 0, failed: 0 });
      assert.deepEqual(alerts, []);
    });

    it("a failed step posts one short Slack line and records an alert with the message and stack", async () => {
      app.store.dueAnnouncement = async () => {
        throw Object.assign(new Error('relation "announcements" does not exist'), { code: "42P01" });
      };
      assert.equal((await run()).status, 500);
      assert.equal(alerts.length, 1);
      assert.match(alerts[0]!, /^ReactPing daily run failed: daily_announcement: db_42P01\. Details: /);
      assert.doesNotMatch(alerts[0]!, /T1|UAUTHOR|xox|relation/, "Slack gets codes only");

      const [alert, runRow] = await events();
      assert.equal(alert!.kind, "alert");
      assert.equal(alert!.alerted, true);
      assert.equal(alert!.summary, "ReactPing daily run failed: daily_announcement: db_42P01");
      const [failure] = alert!.details.failures;
      assert.equal(failure.message, 'relation "announcements" does not exist');
      assert.match(failure.stack, /^Error: relation/);
      assert.deepEqual([runRow!.kind, runRow!.alerted, runRow!.details.ok], ["run", true, false]);
      assert.doesNotMatch(JSON.stringify(await events()), /xox/, "never a token");
    });

    it("counts DMs that failed to send as a failure, naming every failed step", async () => {
      await app.store.startInviteScan("T1");
      app.slack.workspaceMembers = async () => {
        throw new SlackCallError("rate_limited", "ratelimited");
      };
      const teams = app.store.teams.bind(app.store);
      let lookups = 0;
      app.store.teams = async () => {
        if (lookups++ === 0) throw new TypeError("bad response");
        return teams();
      };
      assert.equal((await run()).status, 500);
      assert.match(alerts[0]!, /failed: daily_reconnect: TypeError, daily_invites: sends_failed\. /);
    });

    it("alerts every time it fails, since it runs once a day", async () => {
      failDatabase();
      await run();
      app.clock.t += 5 * MINUTE;
      await run();
      assert.equal(alerts.length, 2);
    });

    it("a failed ops log write never stops the Slack alert or the response", async () => {
      failDatabase();
      app.store.recordOpsEvent = async () => {
        throw new Error("ops_events is missing");
      };
      assert.equal((await run()).status, 500);
      assert.equal(alerts.length, 1);
    });

    it("a failing alert poster never changes the response, and the alert is recorded as not delivered", async () => {
      failDatabase();
      const res = await run(false, {
        alert: async () => {
          throw new Error("vault unavailable");
        },
      });
      assert.equal(res.status, 500);
      assert.equal((await events()).find((row) => row.kind === "alert")?.alerted, false);
    });

    it("an unauthenticated request never alerts or records anything", async () => {
      failDatabase();
      const res = await daily(new Request("https://functions.example.test/reactping-daily"), deps());
      assert.equal(res.status, 401);
      assert.deepEqual(alerts, []);
      assert.deepEqual(await events(), []);
    });
  });

  describe("invite scan", () => {
    it("an idle wakeup writes nothing; a scan that did work writes a run row", async () => {
      assert.equal((await run(true)).status, 200);
      assert.deepEqual(await events(), [], "no row for an idle tick");

      await app.store.startInviteScan("T1");
      app.slack.workspaceMembers = async () => ({ members: [] });
      assert.equal((await run(true)).status, 200);
      const rows = await events();
      assert.deepEqual(
        rows.map((row) => [row.source, row.kind, row.summary]),
        [["invites", "run", "ReactPing invite scan succeeded"]],
      );
      assert.equal(rows[0]!.details.result.invites.scanned, 1);
      assert.deepEqual(alerts, []);
    });

    it("alerts once per failure streak, not every minute, while every failed tick is recorded", async () => {
      failDatabase();
      assert.equal((await run(true)).status, 500);
      assert.deepEqual(alerts, [
        "ReactPing invite scan failed: invite_batch: db_57P01. " +
          'Details: reactping_slack.ops_events; see "Worker failures" in docs/setup.md.',
      ]);
      for (let minute = 1; minute <= 90; minute++) {
        app.clock.t += MINUTE;
        assert.equal((await run(true)).status, 500);
      }
      assert.equal(alerts.length, 1, "one alert for a 90-minute streak");
      const rows = await events();
      assert.equal(rows.filter((row) => row.kind === "run").length, 91);
      assert.equal(rows.filter((row) => row.kind === "alert").length, 1);

      // An hour without a failed scan ends the streak, and the daily run's failures never quiet the scan's.
      app.clock.t += 61 * MINUTE;
      await run();
      assert.equal(alerts.length, 2, "the daily run's own alert");
      await run(true);
      assert.equal(alerts.length, 3);
    });

    it("alerts when a workspace's scan or invitations fail", async () => {
      await app.store.startInviteScan("T1");
      app.slack.workspaceMembers = async () => {
        throw new SlackCallError("rate_limited", "ratelimited");
      };
      assert.equal((await run(true)).status, 500);
      assert.match(alerts[0]!, /^ReactPing invite scan failed: invite_batch: sends_failed\. /);
      const [alert] = await events();
      assert.deepEqual(alert!.details.failures, [{ step: "invite_batch", error: "sends_failed", failed: 1 }]);
    });
  });

  describe("app alerts", () => {
    it("feedback posts the message to Slack but logs only a pointer to the feedback row", async () => {
      await app.handler(
        new Request(`${SITE}/api/feedback`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ message: "Private words", email: "sam@example.test" }).toString(),
        }),
      );
      await app.settle();
      assert.equal(app.alerts.length, 1);
      const { rows } = await db.pool().query("select id from reactping_slack.feedback");
      const [row] = await events();
      assert.deepEqual(row, {
        source: "feedback",
        kind: "alert",
        summary: "New ReactPing feedback (website)",
        details: {
          feedback_id: Number(rows[0].id),
          source: "website",
          characters: 13,
          has_name: false,
          has_email: true,
        },
        alerted: true,
      });
    });

    it("a failed ops log write never stops an app alert", async () => {
      app.store.recordOpsEvent = async () => {
        throw new Error("ops_events is missing");
      };
      await app.handler(
        new Request(`${SITE}/api/feedback`, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ message: "Still delivered" }).toString(),
        }),
      );
      await app.settle();
      assert.equal(app.alerts.length, 1);
    });
  });

  describe("ops SQL jobs", () => {
    const outcome = (hoursAgo: number, name: string, count: number) =>
      db
        .pool()
        .query(
          "insert into reactping_slack.reaction_outcomes (hour, outcome, count) values (date_trunc('hour', now() - make_interval(hours => $1)), $2, $3)",
          [hoursAgo, name, count],
        );

    it("the no-events job records each run, and alerts only when no reaction arrived in 24 hours", async () => {
      await db.pool().query("truncate reactping_slack.reaction_outcomes");
      await db.pool().query(jobCommand("daily-alert.sql"));
      let rows = await events();
      // Sorted by kind: Postgres doesn't define which of the job's two inserts runs first.
      assert.deepEqual(rows.map((row) => [row.source, row.kind, row.alerted, row.details.ok]).sort(), [
        ["no-events", "alert", true, undefined],
        ["no-events", "run", true, false],
      ]);
      assert.equal((await db.pool().query("select 1 from net.requests")).rowCount, 1, "posted to Slack");

      await db.pool().query("truncate reactping_slack.ops_events, net.requests");
      await outcome(2, "sent", 3);
      await outcome(3, "self", 1);
      await outcome(30, "sent", 9);
      await db.pool().query(jobCommand("daily-alert.sql"));
      rows = await events();
      assert.equal(rows.length, 1);
      assert.deepEqual(rows[0]!.details, { ok: true, events_24h: 4, by_outcome: { sent: 3, self: 1 } });
      assert.equal(rows[0]!.alerted, false);
      assert.equal((await db.pool().query("select 1 from net.requests")).rowCount, 0);
    });

    it("the cleanup job deletes logs older than 30 days, alerts and runs alike, and nothing newer", async () => {
      const at = (days: number) => new Date(Date.now() - days * DAY);
      for (const [kind, days] of [
        ["alert", 31],
        ["run", 31],
        ["alert", 29],
        ["run", 29],
      ] as const) {
        await db
          .pool()
          .query("insert into reactping_slack.ops_events (at, source, kind, summary) values ($1, 'daily', $2, $3)", [
            at(days),
            kind,
            `${kind} ${days}`,
          ]);
      }
      await db.pool().query("truncate cron.job_run_details");
      await db.pool().query("insert into cron.job_run_details (end_time) values ($1), ($2)", [at(31), at(29)]);
      await db.pool().query(jobCommand("cleanup.sql"));
      assert.deepEqual(
        (await events()).map((row) => row.summary),
        ["alert 29", "run 29"],
      );
      const { rows } = await db.pool().query("select end_time from cron.job_run_details");
      assert.equal(rows.length, 1);
    });
  });
});
