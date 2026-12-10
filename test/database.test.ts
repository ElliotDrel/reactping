import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { StaleInstallationError, Store, type NewInstallation } from "../src/db.ts";

import { Clock, dbSkip, useDatabase } from "./helpers.ts";

const persist = async (store: Store, value: NewInstallation) => store.upsert(value, await store.beginInstallation());

describe("installations table", { skip: dbSkip }, () => {
  const db = useDatabase();
  const install = (teamId: string, userId: string) => ({
    teamId,
    userId,
    workspaceUrl: "https://acme.slack.com/",
    botToken: `xoxb-${teamId}`,
    userToken: `xoxp-${teamId}-${userId}`,
  });

  it("keeps workspace cleanup markers private, with no API-role sequence access", async () => {
    const pool = db.pool();
    const { rows } = await pool.query(
      "select relrowsecurity as rls from pg_class where oid = 'reactping_slack.workspace_invalidations'::regclass",
    );
    assert.deepEqual(rows, [{ rls: true }]);
    for (const role of ["anon", "authenticated"]) {
      const result = await pool.query(
        `select has_table_privilege($1, 'reactping_slack.workspace_invalidations', 'select,insert,update,delete') as table_access,
        has_sequence_privilege($1, 'reactping_slack.installation_generation', 'usage,select,update') as sequence_access`,
        [role],
      );
      assert.deepEqual(result.rows, [{ table_access: false, sequence_access: false }]);
    }
  });

  it("invalidates attempts even without existing rows, permits reinstall, and remembers older duplicate events", async () => {
    const store = new Store(db.pool(), randomBytes(32));
    const old = await store.beginInstallation();
    assert.equal(await store.deleteTeam("T1", "EvFirst", Math.floor(Date.now() / 1000)), 0);
    await assert.rejects(store.upsert(install("T1", "U1"), old), StaleInstallationError);
    await store.upsert(install("T2", "U2"), old);
    await persist(store, install("T1", "U1"));
    assert.equal(await store.deleteTeam("T1", "EvSecond", Math.floor(Date.now() / 1000)), 1);
    await persist(store, install("T1", "U1"));
    for (const event of ["EvFirst", "EvSecond"])
      assert.equal(await store.deleteTeam("T1", event, Math.floor(Date.now() / 1000)), 0);
    assert.ok(await store.get("T1", "U1"));
    assert.ok(await store.get("T2", "U2"));
  });

  it("treats same-second chronology conservatively rather than preserving revoked credentials", async () => {
    const store = new Store(db.pool(), randomBytes(32));
    const attempt = await store.beginInstallation();
    const eventTime = Math.floor(attempt.startedAt.getTime() / 1000);
    await store.upsert(install("T1", "U1"), attempt);
    assert.equal(await store.deleteTeam("T1", "EvSameSecond", eventTime), 1);
    await assert.rejects(store.upsert(install("T1", "U1"), attempt), StaleInstallationError);
    assert.equal(await store.get("T1", "U1"), undefined);
  });

  it("does not replace newer credentials when an older callback finishes last, even with equal timestamps", async () => {
    const store = new Store(db.pool(), randomBytes(32));
    const old = await store.beginInstallation();
    const fresh = await store.beginInstallation();
    fresh.startedAt = old.startedAt;
    const current = { ...install("T1", "U1"), userToken: "xoxp-newest" };
    await store.upsert(current, fresh);
    await assert.rejects(store.upsert(install("T1", "U1"), old), StaleInstallationError);
    assert.equal((await store.get("T1", "U1"))?.userToken, current.userToken);
    const { rows } = await db
      .pool()
      .query("select oauth_generation::text as generation from reactping_slack.installations");
    assert.deepEqual(rows, [{ generation: fresh.generation }]);
  });

  it("keeps deployed main's plain workspace deletion compatible with the additive lifecycle schema", async () => {
    const pool = db.pool();
    const store = new Store(pool, randomBytes(32));
    await persist(store, install("T1", "U1"));
    await persist(store, install("T2", "U2"));
    // The released API has no workspace_invalidations INSERT; this is its exact cleanup statement.
    const result = await pool.query("delete from reactping_slack.installations where team_id = $1", ["T1"]);
    assert.equal(result.rowCount, 1);
    assert.ok(await store.get("T2", "U2"));
  });

  it("serializes concurrent cleanup and callback writes across Store instances", async () => {
    const key = randomBytes(32);
    const first = new Store(db.pool(), key);
    const second = new Store(db.pool(), key);
    for (let n = 0; n < 12; n++) {
      const generation = await first.beginInstallation();
      const results = await Promise.allSettled([
        first.upsert(install("T1", "U1"), generation),
        second.deleteTeam("T1", "EvRace" + n, Math.floor(Date.now() / 1000)),
      ]);
      assert.equal(results[1]!.status, "fulfilled");
      const write = results[0]!;
      if (write.status === "rejected") assert.ok(write.reason instanceof StaleInstallationError);
      assert.equal(await first.get("T1", "U1"), undefined);
    }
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
    await persist(store, install("T1", "U1"));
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
    await persist(store, install("T1", "U1"));
    await persist(store, install("T1", "U2"));
    const { rows } = await db.pool().query("select * from reactping_slack.installations order by user_id");
    // Match whole tokens: random base64url ciphertext occasionally contains "xox" by chance.
    const stored = JSON.stringify(rows);
    const tokens = [install("T1", "U1"), install("T1", "U2")].flatMap((i) => [i.botToken, i.userToken]);
    for (const token of tokens) assert.ok(!stored.includes(token), token);

    // Swap U2's ciphertext into U1's row, and the bot ciphertext into the user field: both fail to decrypt.
    await db.pool().query(
      `update reactping_slack.installations set user_token = (select user_token from reactping_slack.installations
         where user_id = 'U2') where user_id = 'U1'`,
    );
    await assert.rejects(store.get("T1", "U1"));
    await db.pool().query("update reactping_slack.installations set user_token = bot_token where user_id = 'U2'");
    await assert.rejects(store.get("T1", "U2"));
    // A different key cannot read anything.
    await persist(store, install("T2", "U1"));
    await assert.rejects(new Store(db.pool(), randomBytes(32)).get("T2", "U1"));
  });

  it("rotates stored tokens to a new key without disconnecting anyone", async () => {
    const [oldKey, newKey] = [randomBytes(32), randomBytes(32)];
    await persist(new Store(db.pool(), oldKey), install("T1", "U1"));
    await persist(new Store(db.pool(), oldKey), install("T1", "U2"));
    const rotating = new Store(db.pool(), newKey, Date.now, oldKey);
    assert.equal((await rotating.get("T1", "U1"))?.botToken, "xoxb-T1", "reads old rows during the rotation");
    await persist(rotating, install("T2", "U1"));

    assert.deepEqual(await rotating.rotateTokens(), { rotated: 2, current: 1, changed: 0, failed: 0 });
    assert.deepEqual(await rotating.rotateTokens(), { rotated: 0, current: 3, changed: 0, failed: 0 }, "idempotent");
    const after = new Store(db.pool(), newKey);
    assert.equal((await after.get("T1", "U2"))?.userToken, "xoxp-T1-U2", "the new key alone reads everything");
    await assert.rejects(new Store(db.pool(), oldKey).get("T1", "U1"));

    await persist(new Store(db.pool(), randomBytes(32)), install("T3", "U1"));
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
    await persist(old, install("T1", "U1"));
    // An install finishing on the previous deployment writes between the rotation's read and its update.
    const pool = db.pool();
    const racing = Object.create(pool, {
      query: {
        value: async (text: string, values?: unknown[]) => {
          if (text.trimStart().startsWith("update")) await persist(old, install("T1", "U1"));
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
    await assert.rejects(persist(store, install("t1", "U1")), /check constraint/);
    await assert.rejects(persist(store, install("T1", "B1")), /check constraint/);
    await assert.rejects(
      persist(store, { ...install("T1", "U1"), workspaceUrl: "https://evil.test/" }),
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
      await persist(store, install(team, user));
    }
    assert.equal((await store.delete("T1", "U1"))?.userToken, "xoxp-T1-U1");
    assert.equal(await store.delete("T1", "U1"), undefined);
    assert.equal(await store.deleteUsers("T2", ["U2"], "EvUser", Math.floor(Date.now() / 1000)), 0);
    assert.equal(await store.deleteTeam("T1", "EvDirectTest", Math.floor(Date.now() / 1000)), 1);
    assert.ok(await store.get("T2", "U1"));

    const seen = (await store.get("T2", "U1"))!;
    clock.t += 1000;
    await persist(store, install("T2", "U1"));
    assert.equal(await store.deleteIfUnchanged(seen), false, "a newer install survives");
    assert.equal(await store.deleteIfUnchanged((await store.get("T2", "U1"))!), true);
  });
});
