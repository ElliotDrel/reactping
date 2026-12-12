import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { feedbackLink } from "../src/menu.ts";
import { dbSkip, eventEnvelope, seed, signedEvent, SITE, startApp, useDatabase, type TestApp } from "./helpers.ts";

describe("feedback", { skip: dbSkip }, () => {
  const db = useDatabase();
  let app: TestApp;
  beforeEach(() => {
    app = startApp(db.pool());
  });

  const saved = async () =>
    (await db.pool().query(`select source, name, email, message, status from reactping_slack.feedback order by id`))
      .rows;

  // A person: the page's script reports the page has been open for 5 seconds. Tests override it to act as a bot.
  const HUMAN = { elapsed: "5000" };

  const post = (fields: Record<string, string>, referer?: string) =>
    app.handler(
      new Request(`${SITE}/api/feedback`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          ...(referer ? { referer } : {}),
        },
        body: new URLSearchParams({ ...HUMAN, ...fields }).toString(),
      }),
    );

  it("saves website feedback with optional name and email as new, and thanks the sender", async () => {
    const res = await post({ message: "Great app", name: " Sam ", email: "sam@example.test" }, `${SITE}/feedback`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Thanks for the feedback!/);
    assert.equal((await post({ message: "No contact", name: "", email: "" })).status, 200);
    const blank = await post({ message: "   " });
    assert.equal(blank.status, 400);
    assert.match(await blank.text(), /Enter a message/);
    const large = await post({ message: "a".repeat(33000) });
    assert.equal(large.status, 413);
    assert.match(await large.text(), /shorten your message/);
    assert.deepEqual(await saved(), [
      { source: "website", name: "Sam", email: "sam@example.test", message: "Great app", status: "new" },
      { source: "website", name: null, email: null, message: "No contact", status: "new" },
    ]);
  });

  it("posts each new feedback to the alerts channel, escaped, after responding", async () => {
    await post({ message: "Line one <!channel>\nLine two", email: "sam@example.test" });
    assert.deepEqual(app.alerts, []);
    await app.settle();
    assert.deepEqual(app.alerts, [
      "New ReactPing feedback (website) from sam@example.test:\n>Line one &lt;!channel&gt;\n>Line two",
    ]);
  });

  it("saves suspected bots as declined for review, thanks them like anyone, and never alerts", async () => {
    const pool = db.pool();
    const bots: Record<string, string>[] = [
      { message: "honeypot", contact_pref: "https://spam.test" },
      { message: "too fast", elapsed: "1200" },
      { message: "just under", elapsed: "2999" },
      { message: "junk", elapsed: "Infinity" },
      { message: "no script", elapsed: "" },
    ];
    for (const fields of bots) {
      const res = await post(fields);
      assert.equal(res.status, 200);
      assert.match(await res.text(), /Thanks for the feedback!/);
    }
    // A plain POST straight to the endpoint, like the December spam, sends no elapsed field at all.
    const direct = await app.handler(
      new Request(`${SITE}/api/feedback`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "message=direct",
      }),
    );
    assert.equal(direct.status, 200);
    await app.settle();
    assert.deepEqual(app.alerts, []);
    const rows = (await pool.query(`select message, status, status_at, note from reactping_slack.feedback order by id`))
      .rows;
    assert.deepEqual(
      rows.map(({ message, status, note }) => ({ message, status, note })),
      ["honeypot", "too fast", "just under", "junk", "no script", "direct"].map((message) => ({
        message,
        status: "declined",
        note: "Suspected bot (auto)",
      })),
    );
    for (const row of rows) assert.ok(row.status_at instanceof Date);
  });

  it("alerts a person who took long enough and left the honeypot empty", async () => {
    await post({ message: "Real", contact_pref: "", elapsed: "3000" });
    await app.settle();
    assert.deepEqual(app.alerts, ["New ReactPing feedback (website):\n>Real"]);
    const [row] = (await db.pool().query(`select status, status_at, note from reactping_slack.feedback`)).rows;
    assert.deepEqual(row, { status: "new", status_at: null, note: null });
  });

  it("records which Slack link opened the form, and treats anything else as the website", async () => {
    await post({ message: "a" }, feedbackLink(SITE, "welcome_dm"));
    await post({ message: "b" }, feedbackLink(SITE, "home_tab"));
    await post({ message: "c" }, `${SITE}/feedback?utm_source=slack&utm_medium=__proto__`);
    await post({ message: "d" }, "https://elsewhere.test/feedback?utm_source=slack&utm_medium=welcome_dm");
    await post({ message: "e" }, "not a url");
    await post({ message: "f" }, `${SITE}/feedback?utm_source=slack&utm_medium=slack_menu`);
    assert.deepEqual(
      (await saved()).map((row) => row.source),
      ["slack_welcome", "slack_home", "website", "website", "website", "slack_menu"],
    );
  });

  it("stamps status_at when Elliot changes a status", async () => {
    await post({ message: "a" });
    const pool = db.pool();
    assert.equal((await pool.query(`select status_at from reactping_slack.feedback`)).rows[0].status_at, null);
    await pool.query(`update reactping_slack.feedback set status = 'resolved', note = 'Shipped'`);
    const [row] = (await pool.query(`select status, status_at, note from reactping_slack.feedback`)).rows;
    assert.equal(row.status, "resolved");
    assert.ok(row.status_at instanceof Date);
    await assert.rejects(pool.query(`update reactping_slack.feedback set status = 'done'`), /check constraint/);
  });

  it("no longer reads DMs to ReactPing: message events are acknowledged and ignored", async () => {
    await seed(app, "T1", "UAUTHOR");
    const res = await signedEvent(
      app,
      eventEnvelope("T1", { type: "message", channel_type: "im", channel: "D123ABC", user: "UAUTHOR", text: "hi" }),
    );
    assert.equal(res.status, 200);
    await app.settle();
    assert.deepEqual(await saved(), []);
    assert.equal(app.slack.callsTo("postMessage").length, 0);
  });
});
