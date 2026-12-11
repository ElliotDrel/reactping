/**
 * ReactPing's daily job (src/daily.ts) as a Supabase Edge Function, so it never uses Vercel's CPU allowance.
 * pg_cron calls it once a day (supabase/ops/daily-cron.sql), and every minute in invitations-only mode while a roster
 * scan is pending (supabase/ops/invite-scans.sql), with the bearer secret it keeps in Vault. Runs are recorded in
 * reactping_slack.ops_events, and a failed run posts to the alerts webhook in Vault (`reactping_alert_webhook`).
 *
 * Secrets: ENCRYPTION_KEY (the same key Vercel uses), ENCRYPTION_KEY_NEXT only while rotating it, and optionally
 * PUBLIC_SITE_URL (default https://reactping.com); SUPABASE_DB_URL is provided by Supabase.
 * Deployed by .github/workflows/supabase-functions.yml on every merge that changes it or src/.
 */
import { Buffer } from "node:buffer";
import { postAlert, slackWebhook } from "../../../src/alert.ts";
import { parseOrigin } from "../../../src/config.ts";
import { deriveKey } from "../../../src/crypto.ts";
import { daily, errorCode } from "../../../src/daily.ts";
import { createPool, Store } from "../../../src/db.ts";
import { log } from "../../../src/log.ts";
import { createSlackApi } from "../../../src/slack.ts";

/** Same rule as src/config.ts: only canonical base64 of 32 bytes counts, so a typo can't become a wrong key. */
function readKey(name: string): Buffer | undefined {
  const value = Deno.env.get(name)?.trim() ?? "";
  const key = Buffer.from(value, "base64");
  return key.length === 32 && key.toString("base64") === value ? key : undefined;
}

const tokenKey = (key: Buffer) => deriveKey(key, "installation-tokens");

/** Kept for the worker's life: idle connections close after 5s, and an unauthenticated request costs no query. */
let pool: ReturnType<typeof createPool> | undefined;
let secret: Promise<string | undefined> | undefined;

Deno.serve(async (request) => {
  const key = readKey("ENCRYPTION_KEY");
  const next = readKey("ENCRYPTION_KEY_NEXT");
  const databaseUrl = Deno.env.get("SUPABASE_DB_URL");
  if (!key || !databaseUrl) {
    log("error", "not_configured", { encryption_key: !!key, database_url: !!databaseUrl });
    return new Response("not_configured", { status: 503 });
  }
  if (!pool) {
    // Supabase's URL carries sslmode; createPool sets TLS itself (always verifying), so drop the URL's SSL options.
    const url = new URL(databaseUrl);
    for (const option of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"]) url.searchParams.delete(option);
    pool = createPool(url.href);
  }
  try {
    secret ??= pool
      .query("select decrypted_secret from vault.decrypted_secrets where name = 'reactping_daily_secret'")
      .then(({ rows }) => rows[0]?.decrypted_secret);
    const db = pool;
    const cronSecret = await secret;
    // Without it every request gets 401, which no one would otherwise notice. Not cached, so creating it takes effect
    // on the next request.
    if (!cronSecret) {
      log("error", "daily_secret_missing");
      secret = undefined;
    }
    return await daily(request, {
      // While rotating (docs/setup.md), read rows on either key, like Vercel does.
      store: next ? new Store(db, tokenKey(next), Date.now, tokenKey(key)) : new Store(db, tokenKey(key)),
      // Only bot-token calls (auth.test, chat.postMessage); OAuth credentials aren't needed.
      slack: createSlackApi({ clientId: "", clientSecret: "" }),
      siteUrl: parseOrigin(Deno.env.get("PUBLIC_SITE_URL")?.trim() || "https://reactping.com"),
      secret: cronSecret,
      // A failed run alerts through the webhook the no-events cron job already uses (supabase/ops/daily-alert.sql),
      // read from Vault only when needed, so there is no second copy to keep in sync.
      alert: async (text) => {
        const { rows } = await db.query(
          "select decrypted_secret from vault.decrypted_secrets where name = 'reactping_alert_webhook'",
        );
        const url = slackWebhook(rows[0]?.decrypted_secret);
        if (url) return postAlert(url, text);
        log("warn", "alert_not_configured");
        return false;
      },
    });
  } catch (error) {
    // Only setup failures land here (daily() catches each step): the secret lookup, or an invalid PUBLIC_SITE_URL.
    // They are logged only: this runs before the request is authenticated, so alerting here would let anyone who can
    // reach the function's URL post to the ops channel.
    secret = undefined; // A failed lookup is retried on the next request.
    log("error", "daily_failed", { error: errorCode(error) });
    return new Response("error", { status: 500 });
  }
});
