import { attachDatabasePool, waitUntil } from "@vercel/functions";
import { postAlert } from "./alert.ts";
import { captureInstall } from "./analytics.ts";
import { loadConfig } from "./config.ts";
import { deriveKey } from "./crypto.ts";
import { createPool, Store } from "./db.ts";
import { createHandler, type Handler } from "./handler.ts";
import { log } from "./log.ts";
import { createSlackApi } from "./slack.ts";

let handler: Handler | undefined;
/** Started on the first request after a deploy with ENCRYPTION_KEY_NEXT set; one pass per instance is enough. */
let rotation: (() => Promise<void>) | undefined;

/** Builds the shared handler once per function instance from environment variables. */
function getHandler(): Handler {
  if (handler) return handler;
  const loaded = loadConfig(process.env);
  if (!loaded.ok) {
    // Names and reasons only; values are never logged.
    log("error", "not_configured", { problems: loaded.problems.join("; ") });
    return (handler = createHandler(null));
  }
  const { config } = loaded;
  // The same public token and host the browser SDK uses (instrumentation-client.ts).
  const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  const pool = createPool(config.databaseUrl, config.databaseCa);
  // Lets Fluid compute release idle clients before an instance suspends.
  attachDatabasePool(pool);
  const tokenKey = (key: Buffer) => deriveKey(key, "installation-tokens");
  const next = config.nextEncryptionKey;
  const store = next
    ? new Store(pool, tokenKey(next), Date.now, tokenKey(config.encryptionKey))
    : new Store(pool, tokenKey(config.encryptionKey));
  if (next) {
    const pass = (): Promise<void> =>
      store.rotateTokens().then(
        (totals) => log("info", "key_rotation", totals),
        (error: unknown) => {
          log("error", "key_rotation_failed", { error: (error as Error)?.name });
          rotation = pass; // A transient failure retries on this instance's next request.
        },
      );
    rotation = pass;
  }
  return (handler = createHandler({
    config,
    store,
    slack: createSlackApi({ clientId: config.slackClientId, clientSecret: config.slackClientSecret }),
    background: (task) => waitUntil(task()),
    alert: config.alertWebhookUrl ? (text) => postAlert(config.alertWebhookUrl!, text) : undefined,
    analytics:
      posthogToken && posthogHost ? (cookies) => captureInstall(posthogToken, posthogHost, cookies) : undefined,
  }));
}

/** Entry for src/app/api/[...path]/route.ts: the shared handler checks method and path. */
export function handle(request: Request): Promise<Response> {
  const run = getHandler();
  if (rotation) {
    waitUntil(rotation());
    rotation = undefined;
  }
  return run(request);
}
