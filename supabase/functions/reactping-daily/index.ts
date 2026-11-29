/**
 * ReactPing's daily job (src/daily.ts) as a Supabase Edge Function, so it never uses Vercel's CPU allowance.
 * pg_cron calls it once a day (supabase/ops/daily-cron.sql) with the bearer secret it keeps in Vault.
 *
 * Secrets: ENCRYPTION_KEY (the same key Vercel uses); SUPABASE_DB_URL is provided by Supabase.
 * Deploy: supabase functions deploy reactping-daily --no-verify-jwt (it checks its own secret).
 */
import { Buffer } from "node:buffer";
import { deriveKey } from "../../../src/crypto.ts";
import { daily } from "../../../src/daily.ts";
import { createPool, Store } from "../../../src/db.ts";
import { log } from "../../../src/log.ts";
import { createSlackApi } from "../../../src/slack.ts";

/** Where reconnect links point. */
const SITE_URL = "https://reactping.com";

Deno.serve(async (request) => {
  const key = Buffer.from(Deno.env.get("ENCRYPTION_KEY")?.trim() ?? "", "base64");
  const databaseUrl = Deno.env.get("SUPABASE_DB_URL");
  if (key.length !== 32 || !databaseUrl) {
    log("error", "not_configured", { encryption_key: key.length === 32, database_url: !!databaseUrl });
    return new Response("not_configured", { status: 503 });
  }
  // Supabase's URL carries sslmode; createPool sets TLS itself (always verifying), so drop the URL's SSL options.
  const url = new URL(databaseUrl);
  for (const option of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"]) url.searchParams.delete(option);
  const pool = createPool(url.href);
  try {
    const { rows } = await pool.query(
      "select decrypted_secret from vault.decrypted_secrets where name = 'reactping_daily_secret'",
    );
    return await daily(request, {
      store: new Store(pool, deriveKey(key, "installation-tokens")),
      // Only bot-token calls (auth.test, chat.postMessage); OAuth credentials aren't needed.
      slack: createSlackApi({ clientId: "", clientSecret: "" }),
      siteUrl: SITE_URL,
      secret: rows[0]?.decrypted_secret,
    });
  } catch (error) {
    log("error", "daily_failed", { error: (error as Error)?.name });
    return new Response("error", { status: 500 });
  } finally {
    await pool.end();
  }
});
