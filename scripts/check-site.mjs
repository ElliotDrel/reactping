import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import pg from "pg";

const root = fileURLToPath(new URL("../", import.meta.url));
const adminUrl = process.env.TEST_DATABASE_URL;
if (!adminUrl) throw new Error("Set TEST_DATABASE_URL to a disposable local Postgres database before npm run check.");
const url = new URL(adminUrl);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
  throw new Error("Site build fixtures require a local TEST_DATABASE_URL");
}
const database = "reactping_site_" + randomBytes(6).toString("hex");
const admin = new pg.Client(adminUrl);
await admin.connect();
let created = false;

function run(args, env) {
  const result = spawnSync(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Site verification command failed with exit " + result.status);
}

try {
  // This private database contains only aggregate fixtures, never Slack credentials or real installations.
  await admin.query('create database "' + database + '"');
  created = true;
  url.pathname = "/" + database;
  const fixture = new pg.Client(url.href);
  await fixture.connect();
  try {
    await fixture.query(`
      create schema reactping_slack;
      create table reactping_slack.installations (team_id text, user_id text, primary key (team_id, user_id));
      create table reactping_slack.counters (name text primary key, value bigint);
      insert into reactping_slack.installations values ('TEXAMPLE1', 'UEXAMPLE1'), ('TEXAMPLE1', 'UEXAMPLE2'), ('TEXAMPLE2', 'UEXAMPLE1');
      insert into reactping_slack.counters values ('notifications_sent', 1234);
    `);
  } finally {
    await fixture.end();
  }

  // Separate builds prove both states. Finish with the healthy build for the full suite and local previews.
  const unavailable = { DATABASE_URL: "postgres://unavailable:unavailable@127.0.0.1:1/unavailable", DATABASE_CA: "" };
  run(["node_modules/next/dist/bin/next", "build"], unavailable);
  run(["--test", "--test-reporter=spec", "test/site.test.ts"], { REACTPING_SITE_STATS: "unavailable" });

  run(["node_modules/next/dist/bin/next", "build"], { DATABASE_URL: url.href, DATABASE_CA: "" });
  run(["--test", "--test-reporter=spec", "test/**/*.test.ts"], { REACTPING_SITE_STATS: "fixture" });
} finally {
  // The name is generated here, and cleanup is limited to this runner's local fixture database.
  if (created) await admin.query('drop database "' + database + '" with (force)');
  await admin.end();
}
