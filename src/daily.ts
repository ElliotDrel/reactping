/**
 * The daily job: reconnect reminders, announcements and workspace invitations. It runs as a Supabase Edge Function on pg_cron
 * (supabase/functions/reactping-daily, supabase/ops/daily-cron.sql), not on Vercel, so it never uses Vercel's CPU
 * allowance. Plain Node-compatible code, so the tests run it directly.
 */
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
  /** Posts to the operator alerts channel; without it a failed run is only logged. */
  alert?: (text: string) => Promise<void>;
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
 * Counts only. Each step is isolated; a failed one still lets the others run, makes the response a 500, and alerts
 * the operator with the step names and error codes (never IDs or message content).
 */
export async function daily(request: Request, deps: DailyDeps): Promise<Response> {
  const { secret } = deps;
  if (!secret || !safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return new Response("unauthorized", { status: 401 });
  }
  /** `step: error code` for each failed step, and for invitations that failed to send. */
  const failures: string[] = [];
  const step = <T>(name: string, task: () => Promise<T>) =>
    task().catch((error: unknown) => {
      failures.push(`${name}: ${errorCode(error)}`);
      return failedStep(name)(error);
    });
  const inviteStep = async (name: string) => {
    const invites = (await step(name, () => createInvites(deps.store, deps.slack, deps.siteUrl).daily())) ?? null;
    if (invites?.failed) failures.push(`${name}: invites_failed`);
    return invites;
  };
  const respond = async (run: Run, body: object) => {
    if (failures.length) await alertFailure(deps, run, failures);
    return new Response(JSON.stringify(body), {
      status: failures.length ? 500 : 200,
      headers: { "content-type": "application/json" },
    });
  };
  // Pending roster scans resume promptly because Slack cursors expire. This path never runs other campaigns.
  if (new URL(request.url).searchParams.get("invitations") === "1") {
    const invites = await inviteStep("invite_batch");
    log("info", "invite_batch", prefix("invite_", invites ?? {}));
    return respond("invite scan", { invites });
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
  return respond("daily run", totals);
}

type Run = "daily run" | "invite scan";

/**
 * Alerts the operator that a run failed. The daily run happens once a day, so it always alerts. The invite scan runs
 * every minute while a roster scan is pending, so it alerts only when no worker request failed in the previous hour:
 * once per failure streak, and again only after an hour without failures. Never throws.
 */
async function alertFailure(deps: DailyDeps, run: Run, failures: string[]): Promise<void> {
  if (!deps.alert) return;
  try {
    if (run === "invite scan" && (await deps.store.workerFailedRecently())) return;
    await deps.alert(
      `ReactPing ${run} failed: ${failures.join(", ")}. See "Worker failures" in docs/setup.md; ` +
        "the reactping-daily function logs are kept about a day.",
    );
  } catch (error) {
    log("warn", "alert_failed", { error: errorCode(error) });
  }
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
 * DMs the newest due announcement once to everyone connected before it was created who hasn't muted them.
 * Claimed before sending, so overlapping runs can't double-send and a failed DM isn't retried.
 */
async function announce({ store, slack }: DailyDeps) {
  const totals = { id: 0, sent: 0, failed: 0 };
  const announcement = await store.dueAnnouncement();
  if (!announcement) return totals;
  totals.id = announcement.id;
  const message = announcementMessage(announcement.text);
  const people = await store.claimAnnouncement(announcement.id, announcement.createdAt);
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
