import { Buffer } from "node:buffer";
import pg from "pg";
import { parseDatabaseUrl } from "./config.ts";
import { decrypt, encrypt } from "./crypto.ts";
import { log } from "./log.ts";

/** One Slack user's installation in one workspace. Identity is Slack's own (team ID + user ID). */
export interface Installation {
  teamId: string;
  userId: string;
  workspaceUrl: string;
  botToken: string;
  userToken: string;
  /** Changes on every reinstall; lets a stale failure avoid deleting a fresh grant. */
  updatedAt: Date;
}

export type NewInstallation = Omit<Installation, "updatedAt">;

const TABLE = "reactping_slack.installations";
type Row = Record<string, unknown>;

export function createPool(connectionString: string, ca?: string): pg.Pool {
  const url = new URL(parseDatabaseUrl(connectionString));
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  // Remote connections always verify certificates. Use the provider's CA when system trust is insufficient.
  const pool = new pg.Pool({
    connectionString,
    ssl: local ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: 2,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
  });
  pool.on("error", (error: Error) => log("warn", "pool_idle_error", { error: error.name }));
  return pool;
}

export interface InstallationAttempt {
  generation: string;
  /** Database time, taken before exchanging the OAuth code. */
  startedAt: Date;
}

export class StaleInstallationError extends Error {
  override name = "StaleInstallationError";
}

export class Store {
  readonly pool: pg.Pool;
  private readonly tokenKey: Buffer;
  private readonly now: () => number;
  /** During a key rotation: the key older rows are still encrypted with, until rotateTokens rewrites them. */
  private readonly previousTokenKey?: Buffer;

  constructor(pool: pg.Pool, tokenKey: Buffer, now: () => number = Date.now, previousTokenKey?: Buffer) {
    this.pool = pool;
    this.tokenKey = tokenKey;
    this.now = now;
    this.previousTokenKey = previousTokenKey;
  }

  private decryptToken(payload: string, aad: string): string {
    try {
      return decrypt(this.tokenKey, payload, aad);
    } catch (error) {
      if (!this.previousTokenKey) throw error;
      return decrypt(this.previousTokenKey, payload, aad);
    }
  }

  /**
   * Re-encrypts every row still on the previous key with the current one. Idempotent. A row written meanwhile (an
   * install finishing on the previous deployment can still use the old key) is left alone and counted as `changed`;
   * the next pass picks it up. Only a pass that finds every row `current` proves the old key can go. Counts only.
   */
  async rotateTokens(): Promise<{ rotated: number; current: number; changed: number; failed: number }> {
    const totals = { rotated: 0, current: 0, changed: 0, failed: 0 };
    const { rows } = await this.pool.query(`select team_id, user_id, bot_token, user_token from ${TABLE}`);
    for (const row of rows as Row[]) {
      const teamId = String(row.team_id);
      const userId = String(row.user_id);
      const fields = [
        [String(row.bot_token), this.aad(teamId, userId, "bot")],
        [String(row.user_token), this.aad(teamId, userId, "user")],
      ] as const;
      const onCurrent = fields.every(([payload, aad]) => {
        try {
          decrypt(this.tokenKey, payload, aad);
          return true;
        } catch {
          return false;
        }
      });
      if (onCurrent) {
        totals.current++;
        continue;
      }
      let bot: string, user: string;
      try {
        [bot, user] = fields.map(([payload, aad]) => encrypt(this.tokenKey, this.decryptToken(payload, aad), aad)) as [
          string,
          string,
        ];
      } catch {
        // Readable with neither key: counted, never deleted. Database errors below reject the pass, so it retries.
        totals.failed++;
        continue;
      }
      const result = await this.pool.query(
        `update ${TABLE} set bot_token = $3, user_token = $4
         where team_id = $1 and user_id = $2 and bot_token = $5 and user_token = $6`,
        [teamId, userId, bot, user, row.bot_token, row.user_token],
      );
      if (result.rowCount === 1) totals.rotated++;
      else totals.changed++;
    }
    return totals;
  }

  /** Associated data binds each ciphertext to its workspace, user, and field. */
  private aad(teamId: string, userId: string, field: "bot" | "user"): string {
    return `${TABLE}:${teamId}:${userId}:${field}`;
  }

  private toInstallation(row: Row): Installation {
    const teamId = String(row.team_id);
    const userId = String(row.user_id);
    return {
      teamId,
      userId,
      workspaceUrl: String(row.workspace_url),
      botToken: this.decryptToken(String(row.bot_token), this.aad(teamId, userId, "bot")),
      userToken: this.decryptToken(String(row.user_token), this.aad(teamId, userId, "user")),
      updatedAt: row.updated_at as Date,
    };
  }

  /** Reserve before exchanging the OAuth code, while the authorized workspace is still unknown. */
  async beginInstallation(): Promise<InstallationAttempt> {
    const { rows } = await this.pool.query(
      "select nextval('reactping_slack.installation_generation')::text as generation, clock_timestamp() as started_at",
    );
    return { generation: String(rows[0]!.generation), startedAt: rows[0]!.started_at as Date };
  }

  /** A short, workspace-scoped transaction. No Slack calls run while this lock is held. */
  private async workspaceWrite<T>(teamId: string, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let discard = false;
    try {
      // A fresh snapshot after waiting for the lock is required for the lifecycle guard.
      await client.query("begin isolation level read committed");
      await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", ["reactping:workspace:" + teamId]);
      const value = await work(client);
      await client.query("commit");
      return value;
    } catch (error) {
      try {
        await client.query("rollback");
      } catch {
        discard = true;
      }
      throw error;
    } finally {
      client.release(discard);
    }
  }

  /** Complete only an OAuth attempt that predates no cleanup of its authorized workspace. */
  async upsert(install: NewInstallation, attempt: InstallationAttempt): Promise<Installation> {
    return this.workspaceWrite(install.teamId, async (client) => {
      const { teamId, userId } = install;
      const now = new Date(this.now());
      const { rows } = await client.query(
        `insert into ${TABLE} (team_id, user_id, workspace_url, bot_token, user_token, created_at, updated_at, oauth_started_at, oauth_generation)
         select $1, $2, $3, $4, $5, $6, $6, $8, $7
         where not exists (
           select 1 from reactping_slack.workspace_invalidations where team_id = $1 and generation > $7::bigint
             and event_time >= floor(extract(epoch from $8::timestamptz))
         )
         on conflict (team_id, user_id) do update set
           workspace_url = excluded.workspace_url, bot_token = excluded.bot_token,
           user_token = excluded.user_token, updated_at = excluded.updated_at, oauth_started_at = excluded.oauth_started_at,
           oauth_generation = excluded.oauth_generation
         where installations.oauth_generation < excluded.oauth_generation
         returning *`,
        [
          teamId,
          userId,
          install.workspaceUrl,
          encrypt(this.tokenKey, install.botToken, this.aad(teamId, userId, "bot")),
          encrypt(this.tokenKey, install.userToken, this.aad(teamId, userId, "user")),
          now,
          attempt.generation,
          attempt.startedAt,
        ],
      );
      if (!rows[0]) throw new StaleInstallationError("OAuth attempt was removed or superseded");
      return this.toInstallation(rows[0] as Row);
    });
  }

  async get(teamId: string, userId: string): Promise<Installation | undefined> {
    const { rows } = await this.pool.query(`select * from ${TABLE} where team_id = $1 and user_id = $2`, [
      teamId,
      userId,
    ]);
    return rows[0] ? this.toInstallation(rows[0] as Row) : undefined;
  }

  /** Workspaces with at least one connection. */
  async teams(): Promise<string[]> {
    const { rows } = await this.pool.query(`select distinct team_id from ${TABLE}`);
    return rows.map((r) => String(r.team_id));
  }

  /**
   * Records the workspace bot's scopes on every row of the workspace. A set covering `required` clears reminder
   * counts (so a future scope addition starts fresh); an incomplete set never overwrites a complete one, so a slow
   * check can't undo a reconnect that landed meanwhile.
   */
  async setBotScopes(teamId: string, scopes: string[], required: readonly string[]): Promise<void> {
    await this.pool.query(
      `update ${TABLE} set bot_scopes = $2::text[],
         reconnect_prompts = case when $2::text[] @> $3::text[] then 0 else reconnect_prompts end,
         reconnect_prompted_at = case when $2::text[] @> $3::text[] then null else reconnect_prompted_at end
       where team_id = $1 and ($2::text[] @> $3::text[] or bot_scopes is null or not bot_scopes @> $3::text[])`,
      [teamId, scopes, required],
    );
  }

  /**
   * Atomically claims the people due a reconnect reminder (scopes still missing `required`, fewer than `max` sent,
   * the last at least `gapMs` ago) by counting the reminder before it is sent, so overlapping runs can't both send.
   */
  async claimReconnectPrompts(
    teamId: string,
    required: readonly string[],
    max: number,
    gapMs: number,
  ): Promise<Installation[]> {
    const { rows } = await this.pool.query(
      `update ${TABLE} set reconnect_prompts = reconnect_prompts + 1, reconnect_prompted_at = $5
       where team_id = $1 and not coalesce(bot_scopes @> $2::text[], false) and reconnect_prompts < $3
         and (reconnect_prompted_at is null or reconnect_prompted_at <= $4)
       returning *`,
      [teamId, required, max, new Date(this.now() - gapMs), new Date(this.now())],
    );
    return rows.map((r) => this.toInstallation(r as Row));
  }

  /** The newest announcement whose send time has come, if any. */
  async dueAnnouncement(): Promise<{ id: number; text: string; createdAt: Date } | undefined> {
    const { rows } = await this.pool.query(
      `select id, text, created_at from reactping_slack.announcements where send_after <= $1 order by id desc limit 1`,
      [new Date(this.now())],
    );
    const row = rows[0];
    return row ? { id: Number(row.id), text: String(row.text), createdAt: new Date(row.created_at) } : undefined;
  }

  /**
   * Atomically claims everyone who should get this announcement (connected before it was created, not muted, not
   * already sent it or a newer one), so overlapping runs can't both send.
   */
  async claimAnnouncement(id: number, createdAt: Date): Promise<Installation[]> {
    const { rows } = await this.pool.query(
      `update ${TABLE} set last_announcement_id = $1
       where last_announcement_id < $1 and not announcements_muted and created_at <= $2
       returning *`,
      [id, createdAt],
    );
    return rows.map((r) => this.toInstallation(r as Row));
  }

  async muteAnnouncements(teamId: string, userId: string): Promise<void> {
    await this.pool.query(`update ${TABLE} set announcements_muted = true where team_id = $1 and user_id = $2`, [
      teamId,
      userId,
    ]);
  }

  /** The workspace's bot token, from its most recent installation; none once everyone has disconnected. */
  async workspaceBot(teamId: string): Promise<string | undefined> {
    const { rows } = await this.pool.query(
      `select * from ${TABLE} where team_id = $1 order by updated_at desc limit 1`,
      [teamId],
    );
    return rows[0] ? this.toInstallation(rows[0] as Row).botToken : undefined;
  }

  /** Deletes exactly this installation and returns it (for revoking its user grant), if it existed. */
  async delete(teamId: string, userId: string): Promise<Installation | undefined> {
    const { rows } = await this.pool.query(`delete from ${TABLE} where team_id = $1 and user_id = $2 returning *`, [
      teamId,
      userId,
    ]);
    return rows[0] ? this.toInstallation(rows[0] as Row) : undefined;
  }

  /** Deletes the installation only if it was not reinstalled since `seen` was read. */
  async deleteIfUnchanged(seen: Installation): Promise<boolean> {
    const result = await this.pool.query(
      `delete from ${TABLE} where team_id = $1 and user_id = $2 and updated_at = $3`,
      [seen.teamId, seen.userId, seen.updatedAt],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /** User revocation deletes only those users, while conservatively invalidating pending workspace attempts. */
  async deleteUsers(teamId: string, userIds: string[], eventId: string, eventTime: number): Promise<number> {
    if (userIds.length === 0) return 0;
    return this.cleanup(teamId, eventId, eventTime, userIds);
  }

  async deleteTeam(teamId: string, eventId: string, eventTime: number): Promise<number> {
    return this.cleanup(teamId, eventId, eventTime);
  }

  /** Serialize every lifecycle deletion with writes, remembering exact duplicates and Slack's event chronology. */
  private async cleanup(teamId: string, eventId: string, eventTime: number, userIds?: string[]): Promise<number> {
    return this.workspaceWrite(teamId, async (client) => {
      const invalidation = await client.query(
        `insert into reactping_slack.workspace_invalidations (team_id, event_id, generation, event_time)
         values ($1, $2, nextval('reactping_slack.installation_generation'), $3)
         on conflict (team_id, event_id) do nothing returning generation`,
        [teamId, eventId, eventTime],
      );
      if (invalidation.rowCount === 0) return 0;
      // Slack event_time has one-second precision. Preserve attempts begun in a conclusively later second.
      // Same-second ambiguity favors cleanup; a person can retry instead of retaining a revoked connection.
      const result = await client.query(
        `delete from ${TABLE} where team_id = $1
         and oauth_started_at < to_timestamp($2::double precision + 1)
         and ($3::text[] is null or user_id = any($3::text[]))`,
        [teamId, eventTime, userIds ?? null],
      );
      return result.rowCount ?? 0;
    });
  }

  /** Logs a connection change for a workspace. No user IDs: only the workspace, the event, and how many installs. */
  async recordActivity(teamId: string, event: ActivityEvent, installs = 1): Promise<void> {
    if (installs < 1) return;
    await this.pool.query(`insert into reactping_slack.activity (team_id, event, installs) values ($1, $2, $3)`, [
      teamId,
      event,
      installs,
    ]);
  }

  /** Adds one to the delivered-notification total. Nothing about the notification itself is stored. */
  async countNotification(): Promise<void> {
    await this.pool.query(`update reactping_slack.counters set value = value + 1 where name = 'notifications_sent'`);
  }

  /** Adds one to this hour's total for a reaction outcome. Only the hour and outcome are stored. */
  async countOutcome(outcome: ReactionOutcome): Promise<void> {
    await this.pool.query(
      `insert into reactping_slack.reaction_outcomes (hour, outcome, count)
       values (date_trunc('hour', $1::timestamptz), $2, 1)
       on conflict (hour, outcome) do update set count = reaction_outcomes.count + 1`,
      [new Date(this.now()), outcome],
    );
  }

  /** Reaction outcome totals for the last 24 hours and for the last 2 hours. */
  async outcomes(): Promise<{ day: Record<string, number>; recent: Record<string, number> }> {
    const { rows } = await this.pool.query(
      `select outcome,
              sum(count)::int as day,
              coalesce(sum(count) filter (where hour >= date_trunc('hour', $1::timestamptz) - interval '1 hour'), 0)::int
                as recent
         from reactping_slack.reaction_outcomes
        where hour > $1::timestamptz - interval '24 hours'
        group by outcome`,
      [new Date(this.now())],
    );
    const day: Record<string, number> = {};
    const recent: Record<string, number> = {};
    for (const row of rows as Row[]) {
      day[String(row.outcome)] = Number(row.day);
      recent[String(row.outcome)] = Number(row.recent);
    }
    return { day, recent };
  }

  /** Stores one piece of feedback from the website form, with the optional name and email the person gave. */
  async saveFeedback(feedback: Feedback): Promise<void> {
    await this.pool.query(
      `insert into reactping_slack.feedback (source, name, email, message) values ($1, $2, $3, $4)`,
      [feedback.source, feedback.name ?? null, feedback.email ?? null, feedback.message],
    );
  }

  /** Current per-workspace connections and workspaces; delivered reaction DMs all time. */
  async stats(): Promise<Stats> {
    return readStats(this.pool);
  }
}

/** Aggregate-only query shared by the public homepage and legacy stats image. Never reads tokens or identities. */
export async function readStats(pool: pg.Pool): Promise<Stats> {
  const { rows } = await pool.query(
    `select count(*)::int as users, count(distinct team_id)::int as workspaces,
            (select value from reactping_slack.counters where name = 'notifications_sent')::bigint as notifications
       from ${TABLE}`,
  );
  const row = rows[0] as Row;
  return {
    users: Number(row.users ?? 0),
    workspaces: Number(row.workspaces ?? 0),
    notifications: Number(row.notifications ?? 0),
  };
}

/**
 * What happened to one reaction_added event: a DM was sent; Slack refused it (`failed:` + Slack's error code); the code
 * threw (`error:` + the error's name); it was skipped because the reactor is the author, the author hasn't connected,
 * or it isn't a reaction to a message; or it was a Slack retry, which is never acted on.
 */
export type ReactionOutcome =
  "sent" | "self" | "not_connected" | "ignored" | "retry" | `failed:${string}` | `error:${string}`;

/** Where the feedback form was opened from: the website itself, or the link in ReactPing's welcome DM or Home tab. */
export type FeedbackSource = "website" | "slack_welcome" | "slack_home" | "slack_menu";

export interface Feedback {
  source: FeedbackSource;
  message: string;
  name?: string;
  email?: string;
}

export type ActivityEvent = "connected" | "disconnected" | "uninstalled";
export interface Stats {
  /** One active connection per (workspace, user); not unique people across workspaces. */
  users: number;
  workspaces: number;
  notifications: number;
}
