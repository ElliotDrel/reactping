import { Buffer } from "node:buffer";
import { slackWebhook } from "./alert.ts";

export interface Config {
  /** Canonical public origin (no trailing slash). The OAuth redirect and Slack request URLs live under it. */
  siteUrl: string;
  databaseUrl: string;
  databaseCa?: string;
  verificationCommand?: boolean;
  slackClientId: string;
  slackClientSecret: string;
  slackSigningSecret: string;
  /** 32-byte master key. Purpose-specific keys are derived from it (token encryption, OAuth state cookie). */
  encryptionKey: Buffer;
  /** Set only while rotating keys: new tokens use it and stored ones are re-encrypted with it (src/vercel.ts). */
  nextEncryptionKey?: Buffer;
  /** Testing only: workspaces where your reactions to your own messages also notify you. */
  selfReactionTeams: string[];
  /** Optional Slack incoming webhook for operator alerts (new feedback, failed DMs). */
  alertWebhookUrl?: string;
}

export type ConfigResult = { ok: true; config: Config } | { ok: false; problems: string[] };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

export function isLocalDatabaseHost(host: string): boolean {
  return LOCAL_HOSTS.has(host) || host === "[::1]";
}

/** Parses an origin, requiring https except for local development hosts. */
export function parseOrigin(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) {
    throw new Error("must use https (http is allowed only for localhost)");
  }
  return url.origin;
}

/** TLS is configured explicitly, so URL parameters must not override certificate verification. */
export function parseDatabaseUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") throw new Error("must be a Postgres URL");
  for (const option of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert"]) {
    if (url.searchParams.has(option))
      throw new Error("must omit SSL query parameters; use DATABASE_CA for a custom CA");
  }
  return value;
}

/** Loads server configuration. Never throws: a missing or invalid value makes every route report not configured. */
export function loadConfig(env: Record<string, string | undefined> = process.env): ConfigResult {
  const problems: string[] = [];
  /** Reads a required value; `parse` validates it and may normalize it. */
  const read = (name: string, parse: (value: string) => string | void = () => {}): string => {
    const value = env[name]?.trim() ?? "";
    if (!value) {
      problems.push(`${name} is missing`);
      return "";
    }
    try {
      return parse(value) ?? value;
    } catch (error) {
      problems.push(`${name} ${(error as Error).message}`);
      return "";
    }
  };

  // A testing-only setting must never take the service down (Nov 17: a dashboard value the old strict check rejected
  // made every route 503). Workspace IDs separated by commas or spaces; anything that isn't one is ignored. In a
  // listed workspace the Home tab says "Testing mode is on", so a value that didn't take is visible.
  const selfReactionTeams = (env.SELF_REACTION_TEAMS ?? "")
    .split(/[\s,"']+/)
    .filter((id) => /^T[A-Z0-9]{1,31}$/.test(id));

  const encryptionKey = Buffer.from(
    read("ENCRYPTION_KEY", (v) => {
      if (Buffer.from(v, "base64").length !== 32) throw new Error("must be 32 bytes, base64-encoded");
    }),
    "base64",
  );
  const databaseUrl = read("DATABASE_URL", parseDatabaseUrl);
  const config: Config = {
    siteUrl: read("PUBLIC_SITE_URL", parseOrigin),
    databaseUrl,
    verificationCommand:
      env.REACTPING_VERIFICATION === "1" &&
      !env.VERCEL &&
      !!databaseUrl &&
      isLocalDatabaseHost(new URL(databaseUrl).hostname),
    databaseCa: env.DATABASE_CA?.trim() || undefined,
    slackClientId: read("SLACK_CLIENT_ID"),
    slackClientSecret: read("SLACK_CLIENT_SECRET"),
    slackSigningSecret: read("SLACK_SIGNING_SECRET"),
    encryptionKey,
    selfReactionTeams,
    // Optional, and like the setting above it never takes the service down: anything but a Slack webhook URL means off.
    alertWebhookUrl: slackWebhook(env.ALERT_WEBHOOK_URL),
    // Optional and never takes the service down: anything but canonical base64 of 32 bytes means no rotation. Node's
    // decoder skips invalid characters, so a typo could otherwise still decode to 32 bytes of the wrong key.
    nextEncryptionKey: ((value) => {
      const key = Buffer.from(value, "base64");
      return key.length === 32 && key.toString("base64") === value ? key : undefined;
    })(env.ENCRYPTION_KEY_NEXT?.trim() ?? ""),
  };
  return problems.length ? { ok: false, problems } : { ok: true, config };
}
