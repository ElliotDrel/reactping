import { attachDatabasePool } from "@vercel/functions";
import { PHASE_PRODUCTION_BUILD } from "next/constants.js";
import { createPool, readStats, type Stats } from "./db.ts";
import { log } from "./log.ts";

let pool: ReturnType<typeof createPool> | undefined;

/** The homepage's ISR cache owns freshness; avoid a second cache that would delay updated totals. */
export async function publicStats(): Promise<Stats | null> {
  if (!process.env.DATABASE_URL?.trim()) return null;
  try {
    pool ??= createPool(process.env.DATABASE_URL, process.env.DATABASE_CA?.trim() || undefined);
    attachDatabasePool(pool);
    return await readStats(pool);
  } catch (error) {
    log("warn", "public_stats_unavailable", { error: (error as Error).name });
    // A build must still produce the website during an outage. Runtime refresh errors keep the last good ISR page.
    if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return null;
    throw new Error("Public usage statistics unavailable", { cause: error });
  }
}
