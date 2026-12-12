import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { loadConfig } from "../src/config.ts";
import { createPool } from "../src/db.ts";
import { createHandler } from "../src/handler.ts";

Object.assign(process.env, { NODE_ENV: "test" }); // Next types NODE_ENV as read-only.

const env = {
  PUBLIC_SITE_URL: "https://reactping.example.test",
  DATABASE_URL: "postgres://localhost/reactping",
  SLACK_CLIENT_ID: "test",
  SLACK_CLIENT_SECRET: "test",
  SLACK_SIGNING_SECRET: "test",
  ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
};

function config(overrides: Record<string, string | undefined> = {}) {
  const result = loadConfig({ ...env, ...overrides });
  if (!result.ok) throw new Error(result.problems.join("; "));
  return result.config;
}

describe("server configuration", () => {
  it("only enables the verification command for an opt-in local database outside Vercel", () => {
    const local = { REACTPING_VERIFICATION: "1" };
    assert.equal(config().verificationCommand, false);
    for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
      assert.equal(config({ ...local, DATABASE_URL: `postgres://${host}/reactping` }).verificationCommand, true);
    }
    assert.equal(config({ ...local, VERCEL: "1" }).verificationCommand, false);
    assert.equal(config({ ...local, DATABASE_URL: "postgres://db.example.test/reactping" }).verificationCommand, false);
  });

  it("turns on self-reactions only for listed workspaces, and never fails configuration over the setting", () => {
    assert.deepEqual(config().selfReactionTeams, []);
    assert.deepEqual(config({ SELF_REACTION_TEAMS: " T1, T2 T3\n" }).selfReactionTeams, ["T1", "T2", "T3"]);
    assert.deepEqual(config({ SELF_REACTION_TEAMS: '"T1"' }).selfReactionTeams, ["T1"]);
    // Anything that isn't a workspace ID is ignored, the safe default, rather than a site-wide 503.
    assert.deepEqual(config({ SELF_REACTION_TEAMS: "true, U1, t1, all" }).selfReactionTeams, []);
  });

  it("rotates keys only with a valid ENCRYPTION_KEY_NEXT, and never fails configuration over it", () => {
    assert.equal(config().nextEncryptionKey, undefined);
    assert.equal(config({ ENCRYPTION_KEY_NEXT: "short" }).nextEncryptionKey, undefined);
    const next = randomBytes(32);
    const typo = `${next.toString("base64").slice(0, 20)}!${next.toString("base64").slice(20)}`;
    assert.equal(
      config({ ENCRYPTION_KEY_NEXT: typo }).nextEncryptionKey,
      undefined,
      "decodes to 32 bytes, still a typo",
    );
    assert.deepEqual(
      config({
        ENCRYPTION_KEY_NEXT: ` ${next.toString("base64")}
`,
      }).nextEncryptionKey,
      next,
    );
  });

  it("has no install gate: removed launch flags are ignored", () => {
    const loaded = config({ PUBLIC_INSTALL_ENABLED: "false", REACTPING_INSTALLS_ENABLED: "false" });
    assert.deepEqual(Object.keys(loaded).sort(), [
      "alertWebhookUrl",
      "databaseCa",
      "databaseUrl",
      "encryptionKey",
      "nextEncryptionKey",
      "selfReactionTeams",
      "siteUrl",
      "slackClientId",
      "slackClientSecret",
      "slackSigningSecret",
      "verificationCommand",
    ]);
  });

  it("reports every missing or invalid value by name without echoing values", () => {
    const result = loadConfig({
      ...env,
      SLACK_CLIENT_SECRET: "",
      ENCRYPTION_KEY: "short",
      PUBLIC_SITE_URL: "http://example.com",
      DATABASE_URL: "postgres://user:pw@db.example.test/app?sslmode=disable",
    });
    assert.equal(result.ok, false);
    const problems = (result as { problems: string[] }).problems.join("\n");
    assert.match(problems, /SLACK_CLIENT_SECRET is missing/);
    assert.match(problems, /ENCRYPTION_KEY must be 32 bytes/);
    assert.match(problems, /PUBLIC_SITE_URL must use https/);
    assert.match(problems, /DATABASE_URL must omit SSL query parameters/);
    assert.ok(!problems.includes("short") && !problems.includes("pw"));
  });

  it("fails closed on every route when not configured", async () => {
    const handler = createHandler(null);
    for (const [method, path] of [
      ["GET", "/api/slack/install"],
      ["GET", "/api/slack/oauth/callback"],
      ["POST", "/api/slack/events"],
      ["POST", "/api/slack/interactions"],
    ] as const) {
      const res = await handler(new Request(`https://x.test${path}`, { method }));
      assert.deepEqual([res.status, await res.text()], [503, "not_configured"], path);
    }
  });
});

describe("database connections", () => {
  it("requires verified TLS for remote Postgres, supports an explicit CA, and leaves loopback usable", async () => {
    const remote = createPool("postgres://user:password@db.example.test/app");
    const custom = createPool("postgres://user:password@db.example.test/app", "provider-ca-pem");
    const local = createPool("postgres://postgres:postgres@127.0.0.1:54329/postgres");
    try {
      assert.deepEqual(remote.options.ssl, { rejectUnauthorized: true });
      assert.deepEqual(custom.options.ssl, { rejectUnauthorized: true, ca: "provider-ca-pem" });
      assert.equal(local.options.ssl, false);
      assert.equal(remote.options.query_timeout, 5_000);
      for (const option of ["ssl=false", "sslmode=disable", "sslrootcert=x", "sslcert=x", "sslkey=x"]) {
        assert.throws(() => createPool(`postgres://user:password@db.example.test/app?${option}`), /omit SSL query/);
      }
    } finally {
      await Promise.all([remote.end(), custom.end(), local.end()]);
    }
  });

  it("handles a dropped idle connection without an unhandled error", async () => {
    const pool = createPool("postgres://localhost/app");
    try {
      assert.doesNotThrow(() => pool.emit("error", new Error("sensitive provider detail")));
    } finally {
      await pool.end();
    }
  });
});
