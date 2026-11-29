import assert from "node:assert/strict";
import { it } from "node:test";
import { PHASE_PRODUCTION_BUILD } from "next/constants.js";
import { publicStats } from "../src/public-stats.ts";

it("keeps missing and failed statistics honest, while allowing ISR to retain the last successful page", async () => {
  const originalUrl = process.env.DATABASE_URL;
  const originalPhase = process.env.NEXT_PHASE;
  try {
    delete process.env.DATABASE_URL;
    assert.equal(await publicStats(), null, "unconfigured counts must not become zero");
    process.env.DATABASE_URL = "postgres://unavailable:unavailable@127.0.0.1:1/unavailable";
    process.env.NEXT_PHASE = PHASE_PRODUCTION_BUILD;
    assert.equal(await publicStats(), null, "an unavailable database must not prevent an initial site build");
    delete process.env.NEXT_PHASE;
    await assert.rejects(
      publicStats(),
      /Public usage statistics unavailable/,
      "runtime errors must fail regeneration so Next retains the old page",
    );
  } finally {
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
    if (originalPhase === undefined) delete process.env.NEXT_PHASE;
    else process.env.NEXT_PHASE = originalPhase;
  }
});
