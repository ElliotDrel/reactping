import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Browser, dbSkip, eventEnvelope, seed, signedEvent, startApp, useDatabase, type TestApp } from "./helpers.ts";

describe("OAuth callback lifecycle ordering", { skip: dbSkip }, () => {
  const db = useDatabase();
  let app: TestApp;
  beforeEach(() => {
    app = startApp(db.pool());
  });

  for (const event of [{ type: "app_uninstalled" }, { type: "tokens_revoked", tokens: { bot: ["UBOT"] } }]) {
    it("does not recreate a connection after " + event.type + " completes in another instance", async () => {
      await seed(app, "T2", "UOTHER");
      const entered = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      const persist = app.store.upsert.bind(app.store);
      app.store.upsert = async (...args) => {
        entered.resolve();
        await resume.promise;
        return persist(...args);
      };
      const pending = new Browser(app).connect("T1", "UAUTHOR");
      await entered.promise;
      try {
        const otherInstance = startApp(db.pool(), app.config);
        assert.equal((await signedEvent(otherInstance, eventEnvelope("T1", event))).status, 200);
      } finally {
        resume.resolve();
      }
      assert.equal((await pending).status, 409);
      assert.equal(await app.store.get("T1", "UAUTHOR"), undefined);
      assert.deepEqual(await app.store.stats(), { users: 1, workspaces: 1, notifications: 0 });
      await app.settle();
      assert.equal(app.installs.length, 0);
      assert.equal(app.slack.callsTo("postMessage").length, 0);
      assert.equal(app.slack.callsTo("publishHome").length, 0);
    });
  }

  it("rejects a callback already exchanging its code when uninstall arrives", async () => {
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const exchange = app.slack.oauthAccess.bind(app.slack);
    app.slack.oauthAccess = async (...args) => {
      entered.resolve();
      await resume.promise;
      return exchange(...args);
    };
    const pending = new Browser(app).connect("T1", "UAUTHOR");
    await entered.promise;
    try {
      await signedEvent(startApp(db.pool(), app.config), eventEnvelope("T1", { type: "app_uninstalled" }));
    } finally {
      resume.resolve();
    }
    assert.equal((await pending).status, 409);
    assert.equal(await app.store.get("T1", "UAUTHOR"), undefined);
  });

  it("preserves a genuine reinstall and never revokes its reused token when an old callback resumes", async () => {
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const persist = app.store.upsert.bind(app.store);
    app.store.upsert = async (...args) => {
      entered.resolve();
      await resume.promise;
      return persist(...args);
    };
    const pending = new Browser(app).connect("T1", "UAUTHOR");
    await entered.promise;
    const uninstall = eventEnvelope("T1", { type: "app_uninstalled" });
    const fresh = startApp(db.pool(), app.config);
    try {
      await signedEvent(fresh, uninstall);
      assert.equal((await new Browser(fresh).connect("T1", "UAUTHOR")).status, 200);
    } finally {
      resume.resolve();
    }
    assert.equal((await pending).status, 409);
    assert.ok(await app.store.get("T1", "UAUTHOR"));
    assert.equal(app.slack.callsTo("revoke").length, 0, "an old callback must not revoke a newer grant");
    await signedEvent(fresh, uninstall, { "x-slack-retry-num": "1" });
    assert.ok(await app.store.get("T1", "UAUTHOR"), "duplicate uninstall must not delete the later reinstall");
  });

  it("invalidates a pending revoked user's callback without deleting other connected users", async () => {
    await seed(app, "T1", "UOTHER");
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const persist = app.store.upsert.bind(app.store);
    app.store.upsert = async (...args) => {
      entered.resolve();
      await resume.promise;
      return persist(...args);
    };
    const pending = new Browser(app).connect("T1", "UAUTHOR");
    await entered.promise;
    try {
      await signedEvent(
        startApp(db.pool(), app.config),
        eventEnvelope("T1", { type: "tokens_revoked", tokens: { oauth: ["UAUTHOR"] } }),
      );
    } finally {
      resume.resolve();
    }
    assert.equal((await pending).status, 409);
    assert.equal(await app.store.get("T1", "UAUTHOR"), undefined);
    assert.ok(await app.store.get("T1", "UOTHER"));
  });

  it("preserves a later reinstall against distinct delayed cleanup events, both before and after persistence", async () => {
    const eventTime = Math.floor(Date.now() / 1000) - 10;
    await seed(app, "T1", "UAUTHOR");
    await db
      .pool()
      .query("update reactping_slack.installations set oauth_started_at = to_timestamp($1)", [eventTime - 5]);
    await signedEvent(app, { ...eventEnvelope("T1", { type: "app_uninstalled" }), event_time: eventTime });
    assert.equal(await app.store.get("T1", "UAUTHOR"), undefined);
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const persist = app.store.upsert.bind(app.store);
    app.store.upsert = async (...args) => {
      entered.resolve();
      await resume.promise;
      return persist(...args);
    };
    const pending = new Browser(app).connect("T1", "UAUTHOR");
    await entered.promise;
    try {
      await signedEvent(startApp(db.pool(), app.config), {
        ...eventEnvelope("T1", { type: "tokens_revoked", tokens: { bot: ["UBOT"] } }),
        event_time: eventTime,
      });
    } finally {
      resume.resolve();
    }
    assert.equal((await pending).status, 200);
    await signedEvent(app, {
      ...eventEnvelope("T1", { type: "tokens_revoked", tokens: { oauth: ["UAUTHOR"] } }),
      event_time: eventTime,
    });
    await signedEvent(app, { ...eventEnvelope("T1", { type: "app_uninstalled" }), event_time: eventTime });
    assert.ok(await app.store.get("T1", "UAUTHOR"));
  });

  for (const rejection of ["enterprise", "identity", "scopes", "auth.test"] as const) {
    it(
      "discards a rejected " + rejection + " grant after cleanup while a reused-token reinstall is still pending",
      async () => {
        const entered = Promise.withResolvers<void>();
        const resume = Promise.withResolvers<void>();
        const exchange = app.slack.oauthAccess.bind(app.slack);
        app.slack.oauthAccess = async (...args) => {
          entered.resolve();
          await resume.promise;
          return exchange(...args);
        };
        if (rejection === "auth.test")
          app.slack.authTest = async () => {
            throw new Error("invalid_auth");
          };
        const overrides =
          rejection === "enterprise"
            ? { isEnterpriseInstall: true }
            : rejection === "identity"
              ? { userId: "invalid" }
              : rejection === "scopes"
                ? { botScopes: [] }
                : {};
        const old = new Browser(app).connect("T1", "UAUTHOR", overrides);
        await entered.promise;
        const fresh = startApp(db.pool(), app.config);
        await signedEvent(fresh, eventEnvelope("T1", { type: "app_uninstalled" }));
        const freshEntered = Promise.withResolvers<void>();
        const freshResume = Promise.withResolvers<void>();
        const persist = fresh.store.upsert.bind(fresh.store);
        fresh.store.upsert = async (...args) => {
          freshEntered.resolve();
          await freshResume.promise;
          return persist(...args);
        };
        const later = new Browser(fresh).connect("T1", "UAUTHOR");
        await freshEntered.promise;
        try {
          resume.resolve();
          assert.ok([400, 502].includes((await old).status));
          assert.equal(app.slack.callsTo("revoke").length, 0);
        } finally {
          resume.resolve();
          freshResume.resolve();
        }
        assert.equal((await later).status, 200);
        assert.ok(await fresh.store.get("T1", "UAUTHOR"));
      },
    );
  }

  it("returns retry when an older callback finishes after a newer same-user callback", async () => {
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const persist = app.store.upsert.bind(app.store);
    app.store.upsert = async (...args) => {
      entered.resolve();
      await resume.promise;
      return persist(...args);
    };
    const old = new Browser(app).connect("T1", "UAUTHOR");
    await entered.promise;
    const fresh = startApp(db.pool(), app.config);
    try {
      assert.equal(
        (await new Browser(fresh).connect("T1", "UAUTHOR", { userToken: "xoxp-latest", botToken: "xoxb-T1-latest" }))
          .status,
        200,
      );
    } finally {
      resume.resolve();
    }
    assert.equal((await old).status, 409);
    assert.equal((await fresh.store.get("T1", "UAUTHOR"))?.userToken, "xoxp-latest");
    assert.equal((await fresh.store.get("T1", "UAUTHOR"))?.botToken, "xoxb-T1-latest");
    await app.settle();
    assert.equal(app.installs.length, 0);
    assert.equal(app.slack.callsTo("postMessage").length, 0);
  });

  it("does not invalidate a callback for a different workspace", async () => {
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const persist = app.store.upsert.bind(app.store);
    app.store.upsert = async (...args) => {
      entered.resolve();
      await resume.promise;
      return persist(...args);
    };
    const pending = new Browser(app).connect("T2", "UAUTHOR");
    await entered.promise;
    try {
      await signedEvent(startApp(db.pool(), app.config), eventEnvelope("T1", { type: "app_uninstalled" }));
    } finally {
      resume.resolve();
    }
    assert.equal((await pending).status, 200);
    assert.ok(await app.store.get("T2", "UAUTHOR"));
  });
});
