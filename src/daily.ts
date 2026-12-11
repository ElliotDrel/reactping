/**
 * The daily job: reconnect reminders, announcements and workspace invitations. It runs as a Supabase Edge Function on pg_cron
 * (supabase/functions/reactping-daily, supabase/ops/daily-cron.sql), not on Vercel, so it never uses Vercel's CPU
 * allowance. Plain Node-compatible code, so the tests run it directly.
 */
import { type AlertPoster, recordOpsEvent, sendAlert } from "./alert.ts";
import { createInvites } from "./invites.ts";
import { safeEqual } from "./crypto.ts";
import type { Store } from "./db.ts";
import { log } from "./log.ts";
import { installLink } from "./menu.ts";
import { announcementMessage, upgradeBlocks } from "./messages.ts";
import { REQUIRED_BOT_SCOPES, classifySlackError, SlackCallError, type SlackApi } from "./slack.ts";

/** Reconnect reminders for workspaces missing newer scopes: at most this many per person, this far apart. */
const RECONNECT_PROMPTS = 2;
const RECONNECT_GAP_MS = 7 * 24 * 3_600_000;

export interface DailyDeps {
  store: Store;
  slack: Pick<SlackApi, "authTest" | "postMessage" | "workspaceMembers" | "workspaceMember" | "respond">;
  siteUrl: string;
  /** Callers must send `Authorization: Bearer <secret>`; without a secret every request is refused. */
  secret: string | undefined;
  /** Posts to the operator alerts channel; without it a failed run is logged and recorded, not posted. */
  alert?: AlertPoster;
}

/** The ops log `source` of each run, and how alerts name it. */
const RUNS = { daily: "daily run", invites: "invite scan" } as const;
/** The invite scan alerts at most once per this period. */
const SCAN_ALERT_COOLDOWN_MS = 3_600_000;

/** A failed step for the ops log: the error code Slack shows, plus the message and stack agents need. */
interface Failure {
  step: string;
  error: string;
  message?: string;
  stack?: string;
  /** For `invites_failed`: the invitation batch's `failed` count (roster scans, member lookups, rate limits). */
  failed?: number;
}

/** Prefixes an object's keys, for flat log fields. */
const prefix = (p: string, o: Record<string, number>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [p + k, v]));

/**
 * A loggable code for an error, never its message: Slack client errors carry a "slack_*" code; Postgres errors a
 * five-character SQLSTATE (logged as `db_42P01`); anything else its name. failedStep logs it and yields undefined.
 */
export function errorCode(error: unknown): string {
  const code = String((error as { code?: unknown })?.code);
  if (error instanceof SlackCallError || code.startsWith("slack_")) return classifySlackError(error).message;
  return /^[0-9A-Z]{5}$/.test(code) ? `db_${code}` : String((error as Error)?.name);
}

const failedStep = (step: string) => (error: unknown) => {
  log("warn", "step_failed", { step, error: errorCode(error) });
  return undefined;
};

/**
 * Counts only. Each step is isolated; a failed step, or invitation work that failed (roster scan, member lookup, rate
 * limit), still lets the others run but makes the response a 500 and alerts the operator. Every failed reconnect,
 * announcement or invitation DM, whatever the cause (a refusal, a Slack outage), is counted in the result (invitations
 * as `dm_failed`) but not alerted: most are routine refusals such as deactivated users. Every run but an idle scan is recorded.
 */
export async function daily(request: Request, deps: DailyDeps): Promise<Response> {
  const { secret } = deps;
  if (!secret || !safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return new Response("unauthorized", { status: 401 });
  }
  const startedAt = Date.now();
  const failures: Failure[] = [];
  const step = <T>(name: string, task: () => Promise<T>) =>
    task().catch((error: unknown) => {
      failures.push({
        step: name,
        error: errorCode(error),
        message: String((error as Error)?.message ?? error).slice(0, 1000),
        stack: (error as Error)?.stack?.slice(0, 4000),
      });
      return failedStep(name)(error);
    });
  /** Failed invitation work fails the step, though it ran to the end. */
  const inviteStep = async (name: string) => {
    const invites = (await step(name, () => createInvites(deps.store, deps.slack, deps.siteUrl).daily())) ?? null;
    if (invites?.failed) failures.push({ step: name, error: "invites_failed", failed: invites.failed });
    return invites;
  };
  // Pending roster scans resume promptly because Slack cursors expire. This path never runs other campaigns.
  if (new URL(request.url).searchParams.get("invitations") === "1") {
    const invites = await inviteStep("invite_batch");
    log("info", "invite_batch", prefix("invite_", invites ?? {}));
    const idle =
      !!invites && invites.scanned + invites.sent + invites.failed + invites.skipped + invites.dm_failed === 0;
    return finish(deps, "invites", { invites }, failures, startedAt, idle);
  }
  const totals = {
    reconnect: (await step("daily_reconnect", () => reconnectReminders(deps))) ?? null,
    announcement: (await step("daily_announcement", () => announce(deps))) ?? null,
    invites: await inviteStep("daily_invites"),
  };
  log("info", "daily_cron", {
    ...totals.reconnect,
    ...prefix("announcement_", totals.announcement ?? {}),
    ...prefix("invite_", totals.invites ?? {}),
  });
  return finish(deps, "daily", totals, failures, startedAt, false);
}

/**
 * Alerts on failure, records the run in the ops log, and responds. Slack and the alert row get one short line; the run
 * row gets the full result and every failure's message and stack. The daily run alerts every time it fails.
 * The invite scan runs every minute while a roster scan is pending, so it alerts at most once an hour: a persistent
 * failure re-alerts hourly. Idle scans (nothing scanned, sent, skipped, failed or dm_failed) leave no run row.
 */
async function finish(
  deps: DailyDeps,
  source: keyof typeof RUNS,
  result: object,
  failures: Failure[],
  startedAt: number,
  idle: boolean,
): Promise<Response> {
  const ok = failures.length === 0;
  const summary = ok
    ? `ReactPing ${RUNS[source]} succeeded`
    : `ReactPing ${RUNS[source]} failed: ${failures.map((f) => `${f.step}: ${f.error}`).join(", ")}`;
  const details = { ok, status: ok ? 200 : 500, duration_ms: Date.now() - startedAt, result, failures };
  let alerted = false;
  if (!ok) {
    // If the cooldown can't be checked, stay quiet: alerting anyway could post every minute. The run row records it.
    const quiet =
      source === "invites" &&
      (await deps.store.alertedRecently(source, SCAN_ALERT_COOLDOWN_MS).catch((error: unknown) => {
        log("warn", "ops_gate_failed", { source, error: errorCode(error) });
        return true;
      }));
    if (!quiet) {
      const text = `${summary}. Details: reactping_slack.ops_events; see "Ops log" in docs/setup.md.`;
      alerted = await sendAlert(deps.store, deps.alert, { source, text, summary });
    }
  }
  if (!ok || !idle) await recordOpsEvent(deps.store, { source, kind: "run", summary, details, alerted });
  return new Response(JSON.stringify(result), {
    status: details.status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Records each workspace's bot scopes (so a SQL query shows who still needs to reconnect) and DMs people in
 * workspaces missing newer scopes a reconnect link, at most twice and a week apart.
 */
async function reconnectReminders({ store, slack, siteUrl }: DailyDeps) {
  const totals = { workspaces: 0, outdated: 0, sent: 0, failed: 0 };
  // Workspaces run in parallel so a few slow Slack calls can't use up the function's time limit.
  const remind = async (teamId: string) => {
    totals.workspaces++;
    const bot = await store.workspaceBot(teamId);
    const scopes = bot
      ? await slack.authTest(bot).then((r) => r.scopes, failedStep("reconnect_scope_check"))
      : undefined;
    if (!scopes) return;
    await store.setBotScopes(teamId, scopes, REQUIRED_BOT_SCOPES);
    if (REQUIRED_BOT_SCOPES.every((scope) => scopes.includes(scope))) return;
    totals.outdated++;
    const link = installLink(siteUrl, teamId);
    const text = `New: mention @ReactPing or type /reactping to send yourself a test notification or share ReactPing with teammates. Reconnect to turn it on: ${link}`;
    // Claimed before sending, so a failed DM uses up that reminder; the follow-up still comes a week later.
    for (const person of await store.claimReconnectPrompts(
      teamId,
      REQUIRED_BOT_SCOPES,
      RECONNECT_PROMPTS,
      RECONNECT_GAP_MS,
    )) {
      await slack.postMessage(person.botToken, person.userId, text, { blocks: upgradeBlocks(link) }).then(
        () => totals.sent++,
        (error: unknown) => (failedStep("reconnect_dm")(error), totals.failed++),
      );
    }
  };
  await Promise.all((await store.teams()).map(remind));
  return totals;
}

/**
 * DMs the latest-scheduled due announcement once to everyone connected by the time it became due who hasn't muted them.
 * Claimed before sending, so overlapping runs can't double-send and a failed DM isn't retried.
 */
async function announce({ store, slack }: DailyDeps) {
  const totals = { id: 0, sent: 0, failed: 0 };
  const announcement = await store.dueAnnouncement();
  if (!announcement) return totals;
  totals.id = announcement.id;
  const message = announcementMessage(announcement.text);
  const people = await store.claimAnnouncement(announcement.id, announcement.dueAt);
  await Promise.all(
    people.map((person) =>
      slack.postMessage(person.botToken, person.userId, message.text, { blocks: message.blocks }).then(
        () => totals.sent++,
        (error: unknown) => (failedStep("announcement_dm")(error), totals.failed++),
      ),
    ),
  );
  return totals;
}
