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
