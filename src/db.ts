import { Buffer } from "node:buffer";
// @ts-types="npm:@types/pg@8.23.1"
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

  async connectedUsers(team: string): Promise<Set<string>> {
    const { rows } = await this.pool.query(`select user_id from ${TABLE} where team_id = $1`, [team]);
    return new Set(rows.map((r) => String(r.user_id)));
  }

  async queueInvites(team: string, users: string[]): Promise<void> {
    await this.pool.query(
      `insert into reactping_slack.invites (team_id, user_id)
      select $1, unnest($2::text[]) on conflict do nothing`,
      [team, users],
    );
  }

  async invitedUsers(team: string, weekly: boolean): Promise<string[]> {
    const { rows } = await this.pool.query(
      `select i.user_id from reactping_slack.invites i
      where i.team_id = $1 and not i.opted_out
        and (i.sent_at is null or ($2 and i.sent_at <= $3))
        and not exists (select 1 from ${TABLE} c where c.team_id = i.team_id and c.user_id = i.user_id)
      order by i.sent_at nulls first limit 100`,
      [team, weekly, new Date(this.now() - 7 * 86400000)],
    );
    return rows.map((r) => String(r.user_id));
  }

  async removeInactiveInvite(team: string, user: string): Promise<void> {
    await this.pool.query("delete from reactping_slack.invites where team_id = $1 and user_id = $2 and not opted_out", [
      team,
      user,
    ]);
  }

  /**
   * Members included in an invitation round: queued by a roster scan or sent an invitation. A scan stamps opted-out
   * members on its page at the same moment it queues everyone else (`advanceInviteScan`), and an opt-out keeps a
   * queued member's place (`stopInvites`), so this never reveals who opted out.
   */
  async invitedAmong(team: string, users: string[]): Promise<Set<string>> {
    const { rows } = await this.pool.query(
      `select user_id from reactping_slack.invites
      where team_id = $1 and user_id = any($2::text[]) and (sent_at is not null or not opted_out)`,
      [team, users],
    );
    return new Set(rows.map((r) => String(r.user_id)));
  }

  /**
   * The latest invitation Slack confirmed sending (see logInvite). Claims, failed sends, and opt-outs never move it,
   * so it can't show a send that didn't happen or reveal who opted out.
   */
  async lastInviteSent(team: string): Promise<Date | undefined> {
    const { rows } = await this.pool.query(
      "select last_sent_at as at from reactping_slack.invite_settings where team_id = $1",
      [team],
    );
    return rows[0]?.at ?? undefined;
  }

  /**
   * Appends one invitation DM attempt to `invite_log` (kept 30 days). A confirmed send also moves the workspace's
   * "Last invitations sent" time, in the same statement. Skipped if the workspace uninstalled while the DM was in
   * flight, so a late send can't recreate records that uninstall deleted.
   */
  async logInvite(
    team: string,
    user: string,
    kind: InviteKind,
    result: "sent" | "failed" | "skipped",
    error?: string,
  ): Promise<void> {
    await this.pool.query(
      `with installed as (
        select exists (select 1 from ${TABLE} where team_id = $2) as yes
      ), log as (
        insert into reactping_slack.invite_log (at, team_id, user_id, kind, result, error)
        select $1, $2, $3, $4, $5, $6 from installed where yes
      ) insert into reactping_slack.invite_settings (team_id, last_sent_at)
      select $2, $1 from installed where yes and $5 = 'sent'
      on conflict (team_id) do update set last_sent_at = greatest(invite_settings.last_sent_at, excluded.last_sent_at)`,
      [new Date(this.now()), team, user, kind, result, result === "failed" ? (error || "unknown").slice(0, 60) : null],
    );
  }

  async inviteSettings(team: string): Promise<{ weekly: boolean; new_members: boolean }> {
    const { rows } = await this.pool.query(
      "select weekly, new_members from reactping_slack.invite_settings where team_id = $1",
      [team],
    );
    return rows[0] ?? { weekly: false, new_members: false };
  }

  async setInvites(team: string, field: "weekly" | "new_members", enabled: boolean): Promise<void> {
    await this.pool.query(
      `insert into reactping_slack.invite_settings (team_id, ${field}) values ($1, $2)
      on conflict (team_id) do update set ${field} = excluded.${field}`,
      [team, enabled],
    );
  }

  /** Opts out for good. A member already in a round keeps its place there, so the admin view can't tell. */
  async stopInvites(team: string, user: string, client: Pick<pg.Pool, "query"> = this.pool): Promise<void> {
    await client.query(
      `insert into reactping_slack.invites (team_id, user_id, opted_out) values ($1, $2, true)
      on conflict (team_id, user_id) do update set opted_out = true, sent_at = coalesce(invites.sent_at, '-infinity')`,
      [team, user],
    );
  }

  /**
   * Claim before sending. Ambiguous network failures consume this week's attempt. `prior` is the previous claim
   * (the statement's snapshot, from before this update), so a reminder can be told apart from a first invitation.
   */
  async claimInvite(team: string, user: string, weekly: boolean): Promise<InviteClaim | undefined> {
    const claimedAt = new Date(this.now());
    const { rows } = await this.pool.query(
      `with prior as (select sent_at from reactping_slack.invites where team_id = $1 and user_id = $2)
      insert into reactping_slack.invites (team_id, user_id, sent_at)
      select $1, $2, $3 where not exists (select 1 from ${TABLE} where team_id = $1 and user_id = $2)
      on conflict (team_id, user_id) do update set sent_at = excluded.sent_at
      where not invites.opted_out and (invites.sent_at is null or ($4 and invites.sent_at <= $5))
      returning (select sent_at from prior) as prior`,
      [team, user, claimedAt, weekly, new Date(this.now() - 7 * 86400000)],
    );
    return rows[0] ? { at: claimedAt, prior: rows[0].prior ?? null } : undefined;
  }

  /**
   * Undo only this attempt after Slack explicitly rejected it, restoring the previous claim so a failed reminder
   * doesn't turn into a first invitation. Newer claims and opt-outs are kept.
   */
  async releaseInvite(team: string, user: string, claim: InviteClaim): Promise<void> {
    await this.pool.query(
      "update reactping_slack.invites set sent_at = $4 where team_id = $1 and user_id = $2 and sent_at = $3 and not opted_out",
      [team, user, claim.at, claim.prior],
    );
  }

  /**
   * Starts discovery from the first roster page as a new scan generation, so a request still in flight for the
   * previous scan can't advance, reset, or cancel this one. Members already queued stay queued.
   */
  async startInviteScan(team: string): Promise<void> {
    await this.pool.query(
      `insert into reactping_slack.invite_settings (team_id, scan_pending) values ($1,true)
      on conflict (team_id) do update set scan_cursor = null, scan_pending = true,
        scan_generation = invite_settings.scan_generation + 1`,
      [team],
    );
  }

  /** Stop short-interval discovery when permissions disappear, only if no newer scan started. */
  async cancelInviteScan(team: string, scan: InviteScan): Promise<void> {
    await this.pool.query(
      `update reactping_slack.invite_settings set scan_pending = false, scan_cursor = null
      where team_id = $1 and scan_generation = $2`,
      [team, scan.generation],
    );
  }

  async pendingInviteScan(team: string): Promise<InviteScan | undefined> {
    const { rows } = await this.pool.query(
      `select scan_cursor as cursor, scan_generation::int as generation from reactping_slack.invite_settings
      where team_id = $1 and scan_pending`,
      [team],
    );
    return rows[0];
  }

  async resetInviteScan(team: string, scan: InviteScan): Promise<void> {
    await this.pool.query(
      `update reactping_slack.invite_settings set scan_cursor = null
      where team_id = $1 and scan_pending and scan_generation = $2 and scan_cursor = $3`,
      [team, scan.generation, scan.cursor],
    );
  }

  /**
   * Advance a roster page and queue its members together. Concurrent scans cannot move an advanced cursor back.
   * Opted-out members on the page are stamped as covered by this round without a DM, in the same statement that
   * queues everyone else, so the admin view moves them to "Invited" together. ON CONFLICT DO UPDATE sees the latest
   * row, including an opt-out committed while this statement ran.
   */
  async advanceInviteScan(team: string, scan: InviteScan, users: string[], nextCursor?: string): Promise<void> {
    await this.pool.query(
      `with scan as (
      update reactping_slack.invite_settings set scan_cursor=$3, scan_pending=$3::text is not null
      where team_id=$1 and scan_pending and scan_generation=$5 and scan_cursor is not distinct from $2::text
      returning team_id
    ) insert into reactping_slack.invites (team_id,user_id)
      select scan.team_id, member from scan cross join unnest($4::text[]) as member
      on conflict (team_id,user_id) do update set sent_at='-infinity' where invites.opted_out and invites.sent_at is null`,
      [team, scan.cursor, nextCursor ?? null, users, scan.generation],
    );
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

  /**
   * The due announcement scheduled latest (by send_after, then id), if any. Ordering by schedule, not id, lets an
   * announcement written early for a late date go out after one written later for an earlier date.
   */
  async dueAnnouncement(): Promise<{ id: number; text: string } | undefined> {
    const { rows } = await this.pool.query(
      `select id, text from reactping_slack.announcements where send_after <= $1 and created_at <= $1
       order by send_after desc, id desc limit 1`,
      [new Date(this.now())],
    );
    const row = rows[0];
    return row ? { id: Number(row.id), text: String(row.text) } : undefined;
  }

  /**
   * Atomically claims everyone who should get this announcement: connected by the time it became due (the later of
   * send_after and created_at), not muted, and whose last announcement isn't this one or one scheduled after it. So
   * overlapping runs can't both send, and a stale run can't roll a newer marker back. A deleted last announcement
   * counts as none, so deleting a sent one would resend the previous one. The check is a scalar subquery, not `not
   * exists`: Postgres plans `not exists` as an anti-join, which its recheck of a row a concurrent run just claimed
   * doesn't re-evaluate, so overlapping runs could both claim it.
   */
  async claimAnnouncement(id: number): Promise<Installation[]> {
    const { rows } = await this.pool.query(
      `with a as (select id, send_after, greatest(send_after, created_at) as due_at
                  from reactping_slack.announcements where id = $1)
       update ${TABLE} i set last_announcement_id = a.id from a
       where not i.announcements_muted and i.created_at <= a.due_at
         and coalesce((
           select (prev.send_after, prev.id) < (a.send_after, a.id)
           from reactping_slack.announcements prev where prev.id = i.last_announcement_id
         ), true)
       returning i.*`,
      [id],
    );
    return rows.map((r) => this.toInstallation(r as Row));
  }

  /** Appends to the ops log (an alert, or a worker run with its full result). */
  async recordOpsEvent(event: OpsEvent): Promise<void> {
    await this.pool.query(
      `insert into reactping_slack.ops_events (at, source, kind, summary, details, alerted)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        new Date(this.now()),
        event.source,
        event.kind,
        event.summary.slice(0, 1000),
        JSON.stringify(event.details),
        event.alerted,
      ],
    );
  }

  /** Whether `source` recorded an alert (delivered or not) within the last `withinMs`. */
  async alertedRecently(source: string, withinMs: number): Promise<boolean> {
    const { rows } = await this.pool.query(
      `select exists (
         select 1 from reactping_slack.ops_events where source = $1 and kind = 'alert' and at > $2
       ) as alerted`,
      [source, new Date(this.now() - withinMs)],
    );
    return rows[0]?.alerted === true;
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
    await this.stopInvites(teamId, userId);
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
         and ($3::text[] is null or user_id = any($3::text[])) returning user_id`,
        [teamId, eventTime, userIds ?? null],
      );
      if (userIds) {
        // Opt out only connections this event actually removed; stale events must preserve later reinstalls.
        for (const row of result.rows) {
          await this.stopInvites(teamId, String(row.user_id), client);
        }
      } else if ((await client.query(`select 1 from ${TABLE} where team_id=$1 limit 1`, [teamId])).rowCount === 0) {
        await client.query("delete from reactping_slack.invites where team_id=$1", [teamId]);
        await client.query("delete from reactping_slack.invite_settings where team_id=$1", [teamId]);
        await client.query("delete from reactping_slack.invite_log where team_id=$1", [teamId]);
      }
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

  /** Adds one to this hour's total for a reaction outcome in a workspace. Only the hour, workspace, and outcome. */
  async countOutcome(team: string, outcome: ReactionOutcome): Promise<void> {
    await this.pool.query(
      `insert into reactping_slack.reaction_outcomes (hour, team_id, outcome, count)
       values (date_trunc('hour', $1::timestamptz), $2, $3, 1)
       on conflict (hour, team_id, outcome) do update set count = reaction_outcomes.count + 1`,
      [new Date(this.now()), team, outcome],
    );
  }

  /** Reactions in the last 7 days to messages by members of this workspace who haven't connected. */
  async missedReactions(team: string): Promise<number> {
    const { rows } = await this.pool.query(
      `select coalesce(sum(count), 0)::int as missed from reactping_slack.reaction_outcomes
      where team_id = $1 and outcome = 'not_connected' and hour > $2::timestamptz - interval '7 days'`,
      [team, new Date(this.now())],
    );
    return Number(rows[0].missed);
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

  /**
   * Stores one piece of feedback from the website form, with the optional name and email the person gave. A suspected
   * bot is stored already declined, with the note the weekly check-in reviews. Returns the new row's ID.
   */
  async saveFeedback(feedback: Feedback): Promise<number> {
    const bot = !!feedback.suspectedBot;
    const { rows } = await this.pool.query(
      `insert into reactping_slack.feedback (source, name, email, message, status, status_at, note)
       values ($1, $2, $3, $4, $5, case when $6::boolean then now() end, $7) returning id`,
      [
        feedback.source,
        feedback.name ?? null,
        feedback.email ?? null,
        feedback.message,
        bot ? "declined" : "new",
        bot,
        bot ? SUSPECTED_BOT_NOTE : null,
      ],
    );
    return Number(rows[0].id);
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

/** Why an invitation went out: an admin's round, a weekly reminder, or a member joining. */
export type InviteKind = "manual" | "weekly" | "new_member";
/** A claimed invitation: when, and the previous claim it replaced (null for a first invitation). */
export interface InviteClaim {
  at: Date;
  prior: Date | null;
}
/** A pending roster scan: its saved Slack cursor, and which scan it is (see startInviteScan). */
export interface InviteScan {
  cursor: string | null;
  generation: number;
}

/** Where the feedback form was opened from: the website itself, or the link in ReactPing's welcome DM or Home tab. */
export type FeedbackSource = "website" | "slack_welcome" | "slack_home" | "slack_menu";

/** The note on feedback the form's spam checks flagged; the weekly check-in confirms each and sets "Confirmed bot". */
export const SUSPECTED_BOT_NOTE = "Suspected bot (auto)";

export interface Feedback {
  source: FeedbackSource;
  message: string;
  name?: string;
  email?: string;
  /** Tripped the form's honeypot or minimum fill time: saved as declined and never alerted. */
  suspectedBot?: boolean;
}

export type ActivityEvent = "connected" | "disconnected" | "uninstalled";
export interface Stats {
  /** One active connection per (workspace, user); not unique people across workspaces. */
  users: number;
  workspaces: number;
  notifications: number;
}

/**
 * One ops log row (reactping_slack.ops_events). `details` is for agents and may carry IDs, error messages and stacks;
 * never intentionally tokens, OAuth codes, emails or Slack message content.
 */
export interface OpsEvent {
  /** What wrote it: daily, invites, no-events, feedback, dm. */
  source: string;
  kind: "alert" | "run";
  /** The short line Slack shows (or would show). */
  summary: string;
  details: Record<string, unknown>;
  /** An alert: whether Slack accepted it. A run: whether the run posted an alert. */
  alerted: boolean;
}
