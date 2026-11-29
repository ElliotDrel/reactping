import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { Store } from "../src/db.ts";
import { Clock, dbSkip, useDatabase } from "./helpers.ts";

describe("installations table", { skip: dbSkip }, () => {
  const db = useDatabase();
  const install = (teamId: string, userId: string) => ({
    teamId,
    userId,
    workspaceUrl: "https://acme.slack.com/",
    botToken: `xoxb-${teamId}`,
    userToken: `xoxp-${teamId}-${userId}`,
  });

  it("is private: RLS on, no policies, and no privileges for anon or authenticated", async () => {
    const pool = db.pool();
    const { rows } = await pool.query(
      `select c.relrowsecurity as rls, (select count(*)::int from pg_policies p
         where p.schemaname = 'reactping_slack' and p.tablename = 'installations') as policies
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'reactping_slack' and c.relname = 'installations'`,
    );
    assert.deepEqual(rows, [{ rls: true, policies: 0 }]);
    for (const role of ["anon", "authenticated"]) {
      const privileges = await pool.query(
        `select has_schema_privilege($1, 'reactping_slack', 'usage') as usage,
                has_table_privilege($1, 'reactping_slack.installations', 'select,insert,update,delete') as any_table`,
        [role],
      );
      assert.deepEqual(privileges.rows, [{ usage: false, any_table: false }], role);
    }
    const client = await pool.connect();
    try {
      await client.query("set role anon");
      await assert.rejects(client.query("select * from reactping_slack.installations"), /permission denied/);
    } finally {
      await client.query("reset role");
      client.release();
    }
  });

  it("cleanup removes the legacy schema and preserves encrypted Slack installations", async () => {
    const pool = db.pool();
    const store = new Store(pool, randomBytes(32));
    await store.upsert(install("T1", "U1"));
    // Recreate the legacy objects alongside a connected Slack user, as during a rolling deployment.
    await pool.query(
      readFileSync(new URL("../supabase/migrations/20261110000000_reactping.sql", import.meta.url), "utf8"),
    );
    await pool.query(
      readFileSync(
        new URL("../supabase/migrations/20261114000000_remove_account_backend.sql", import.meta.url),
        "utf8",
      ),
    );
    const { rows } = await pool.query("select to_regnamespace('reactping') as legacy");
    assert.deepEqual(rows, [{ legacy: null }]);
    assert.equal((await store.get("T1", "U1"))?.userToken, "xoxp-T1-U1");
  });

  it("stores tokens only as ciphertext bound to their row and field", async () => {
    const key = randomBytes(32);
    const store = new Store(db.pool(), key, new Clock().now);
    await store.upsert(install("T1", "U1"));
    await store.upsert(install("T1", "U2"));
    const { rows } = await db.pool().query("select * from reactping_slack.installations order by user_id");
    assert.ok(!JSON.stringify(rows).includes("xox"));

    // Swap U2's ciphertext into U1's row, and the bot ciphertext into the user field: both fail to decrypt.
    await db.pool().query(
      `update reactping_slack.installations set user_token = (select user_token from reactping_slack.installations
         where user_id = 'U2') where user_id = 'U1'`,
    );
    await assert.rejects(store.get("T1", "U1"));
    await db.pool().query("update reactping_slack.installations set user_token = bot_token where user_id = 'U2'");
    await assert.rejects(store.get("T1", "U2"));
    // A different key cannot read anything.
    await store.upsert(install("T2", "U1"));
    await assert.rejects(new Store(db.pool(), randomBytes(32)).get("T2", "U1"));
  });

  it("rotates stored tokens to a new key without disconnecting anyone", async () => {
    const [oldKey, newKey] = [randomBytes(32), randomBytes(32)];
    await new Store(db.pool(), oldKey).upsert(install("T1", "U1"));
    await new Store(db.pool(), oldKey).upsert(install("T1", "U2"));
    const rotating = new Store(db.pool(), newKey, Date.now, oldKey);
    assert.equal((await rotating.get("T1", "U1"))?.botToken, "xoxb-T1", "reads old rows during the rotation");
    await rotating.upsert(install("T2", "U1"));

    assert.deepEqual(await rotating.rotateTokens(), { rotated: 2, current: 1, changed: 0, failed: 0 });
    assert.deepEqual(await rotating.rotateTokens(), { rotated: 0, current: 3, changed: 0, failed: 0 }, "idempotent");
    const after = new Store(db.pool(), newKey);
    assert.equal((await after.get("T1", "U2"))?.userToken, "xoxp-T1-U2", "the new key alone reads everything");
    await assert.rejects(new Store(db.pool(), oldKey).get("T1", "U1"));

    await new Store(db.pool(), randomBytes(32)).upsert(install("T3", "U1"));
    assert.deepEqual(
      await rotating.rotateTokens(),
      { rotated: 0, current: 3, changed: 0, failed: 1 },
      "an unknown key is counted",
    );
    const kept = await db.pool().query("select 1 from reactping_slack.installations where team_id = 'T3'");
    assert.equal(kept.rowCount, 1, "and never deleted");
  });

  it("reports a row reinstalled with the old key during rotation as changed, and rotates it on the next pass", async () => {
    const [oldKey, newKey] = [randomBytes(32), randomBytes(32)];
    const old = new Store(db.pool(), oldKey);
    await old.upsert(install("T1", "U1"));
    // An install finishing on the previous deployment writes between the rotation's read and its update.
    const pool = db.pool();
    const racing = Object.create(pool, {
      query: {
        value: async (text: string, values?: unknown[]) => {
          if (text.trimStart().startsWith("update")) await old.upsert(install("T1", "U1"));
          return pool.query(text, values);
        },
      },
    });
    const result = await new Store(racing, newKey, Date.now, oldKey).rotateTokens();
    assert.deepEqual(result, { rotated: 0, current: 0, changed: 1, failed: 0 });
    const rotating = new Store(db.pool(), newKey, Date.now, oldKey);
    assert.deepEqual(await rotating.rotateTokens(), { rotated: 1, current: 0, changed: 0, failed: 0 });
    assert.equal((await new Store(db.pool(), newKey).get("T1", "U1"))?.botToken, "xoxb-T1");
  });

  it("validates identities and workspace URLs in the schema as well", async () => {
    const store = new Store(db.pool(), randomBytes(32));
    await assert.rejects(store.upsert(install("t1", "U1")), /check constraint/);
    await assert.rejects(store.upsert(install("T1", "B1")), /check constraint/);
    await assert.rejects(
      store.upsert({ ...install("T1", "U1"), workspaceUrl: "https://evil.test/" }),
      /check constraint/,
    );
  });

  it("deletes by exact identity and workspace without touching others", async () => {
    const clock = new Clock();
    const store = new Store(db.pool(), randomBytes(32), clock.now);
    for (const [team, user] of [
      ["T1", "U1"],
      ["T1", "U2"],
      ["T2", "U1"],
    ] as const) {
      await store.upsert(install(team, user));
    }
    assert.equal((await store.delete("T1", "U1"))?.userToken, "xoxp-T1-U1");
    assert.equal(await store.delete("T1", "U1"), undefined);
    assert.equal(await store.deleteUsers("T2", ["U2"]), 0);
    assert.equal(await store.deleteTeam("T1"), 1);
    assert.ok(await store.get("T2", "U1"));

    const seen = (await store.get("T2", "U1"))!;
    clock.t += 1000;
    await store.upsert(install("T2", "U1"));
    assert.equal(await store.deleteIfUnchanged(seen), false, "a newer install survives");
    assert.equal(await store.deleteIfUnchanged((await store.get("T2", "U1"))!), true);
  });
});
