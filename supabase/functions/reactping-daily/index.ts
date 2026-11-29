/**
 * ReactPing's daily job (src/daily.ts) as a Supabase Edge Function, so it never uses Vercel's CPU allowance.
 * pg_cron calls it once a day (supabase/ops/daily-cron.sql) with the bearer secret it keeps in Vault.
 *
 * Secrets: ENCRYPTION_KEY (the same key Vercel uses), ENCRYPTION_KEY_NEXT only while rotating it, and optionally
 * PUBLIC_SITE_URL (default https://reactping.com); SUPABASE_DB_URL is provided by Supabase.
 * Deployed by .github/workflows/supabase-functions.yml on every merge that changes it or src/.
 */
import { Buffer } from "node:buffer";
import { parseOrigin } from "../../../src/config.ts";
import { deriveKey } from "../../../src/crypto.ts";
import { daily } from "../../../src/daily.ts";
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

Deno.serve(async (request) => {
  const key = readKey("ENCRYPTION_KEY");
  const next = readKey("ENCRYPTION_KEY_NEXT");
  const databaseUrl = Deno.env.get("SUPABASE_DB_URL");
  if (!key || !databaseUrl) {
    log("error", "not_configured", { encryption_key: !!key, database_url: !!databaseUrl });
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
      // While rotating (docs/setup.md), read rows on either key, like Vercel does.
      store: next ? new Store(pool, tokenKey(next), Date.now, tokenKey(key)) : new Store(pool, tokenKey(key)),
      // Only bot-token calls (auth.test, chat.postMessage); OAuth credentials aren't needed.
      slack: createSlackApi({ clientId: "", clientSecret: "" }),
      siteUrl: parseOrigin(Deno.env.get("PUBLIC_SITE_URL")?.trim() || "https://reactping.com"),
      secret: rows[0]?.decrypted_secret,
    });
  } catch (error) {
    log("error", "daily_failed", { error: (error as Error)?.name });
    return new Response("error", { status: 500 });
  } finally {
    await pool.end();
  }
});
