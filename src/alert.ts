import type { OpsEvent, Store } from "./db.ts";
import { log } from "./log.ts";

/** Posts text to the ops channel and says whether Slack accepted it. */
export type AlertPoster = (text: string) => Promise<boolean>;

/** The value as an alerts webhook, or undefined: anything but a Slack incoming webhook URL means alerts are off. */
export function slackWebhook(value: unknown): string | undefined {
  const url = typeof value === "string" ? value.trim() : "";
  if (url.startsWith("https://hooks.slack.com/")) return url;
  if (url) log("warn", "alert_webhook_invalid"); // Never the value itself.
  return undefined;
}

/** Posts a message to the operator's alerts channel (a Slack incoming webhook). Failures are logged, never thrown. */
export async function postAlert(webhookUrl: string, text: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) log("warn", "alert_failed", { status: res.status });
    return res.ok;
  } catch (error) {
    log("warn", "alert_failed", { error: (error as Error)?.name });
    return false;
  }
}

/** Appends to the ops log; a failed write is logged and never stops the caller. */
export async function recordOpsEvent(store: Pick<Store, "recordOpsEvent">, event: OpsEvent): Promise<void> {
  await store
    .recordOpsEvent(event)
    .catch((error: unknown) =>
      log("warn", "ops_event_failed", { source: event.source, kind: event.kind, error: (error as Error)?.name }),
    );
}

/**
 * Every ops alert goes through here: Slack gets the short `text` first (when a poster is configured), then the ops
 * log gets an `alert` row with `summary` (default: the text) and any `details` that no run row already holds.
 * Never throws.
 */
export async function sendAlert(
  store: Pick<Store, "recordOpsEvent">,
  post: AlertPoster | undefined,
  alert: { source: string; text: string; summary?: string; details?: Record<string, unknown> },
): Promise<boolean> {
  const alerted = post
    ? await post(alert.text).catch((error: unknown) => {
        log("warn", "alert_failed", { source: alert.source, error: (error as Error)?.name });
        return false;
      })
    : false;
  await recordOpsEvent(store, {
    source: alert.source,
    kind: "alert",
    summary: alert.summary ?? alert.text,
    details: alert.details ?? {},
    alerted,
  });
  return alerted;
}
