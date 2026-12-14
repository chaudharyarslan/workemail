import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import app from "../apps/worker/src/index.ts";
import { deploymentMode } from "../packages/core/mode.ts";
import { d1Mailboxes } from "../packages/database/repository.ts";

const defaults = JSON.parse(readFileSync("apps/worker/wrangler.jsonc", "utf8")).vars;
const full = { ...defaults, DATABASE_PROVIDER: "postgres", EMAIL_PROVIDER: "stalwart" };
const sql = readFileSync("packages/database/migrations/d1/0001_workspace.sql", "utf8");

test("configuration keeps the two modes separate", () => {
  assert.equal(deploymentMode(defaults), "cloudflare");
  assert.equal(deploymentMode(full), "full-server");
  assert.throws(() => deploymentMode({ ...full, DATABASE_PROVIDER: "d1" }));
  assert.throws(() => deploymentMode({ ...defaults, DATABASE_PROVIDER: "postgres" }));
  assert.throws(() => deploymentMode({ ...defaults, STORAGE_PROVIDER: "" }));
});

test("health requires initialized storage and rejects the unfinished server mode", async () => {
  const db = new DatabaseSync(":memory:");
  const env = {
    ...defaults,
    DB: { prepare: query => ({ first: () => db.prepare(query).get() }) },
    MAIL: { head: async () => null },
  };
  const health = bindings => app.request("/api/health", {}, bindings);
  assert.equal((await health(env)).status, 503);
  db.exec(sql);
  const ok = await health(env);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { status: "ready", mode: "cloudflare" });
  assert.equal((await health({ ...env, MAIL: undefined })).status, 503);
  assert.equal((await health({ ...env, ...full })).status, 503);
  db.close();
});

test("grants isolate organizations, even with reused mailbox and member IDs", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(sql);
  db.exec(`
    INSERT INTO organizations VALUES ('a','North'), ('b','South');
    INSERT INTO members VALUES ('a','1','owner'),('a','2','admin'),('b','1','member');
    INSERT INTO mailboxes VALUES ('a','m','one@example.com','personal'),
      ('b','m','two@example.com','shared'),('b','n','other@example.com','personal');
    INSERT INTO mailbox_grants VALUES ('a','m','1'),('b','m','1');
  `);
  assert.throws(() => db.exec("INSERT INTO mailbox_grants VALUES ('a','n','1')"), /FOREIGN KEY/);
  const repo = d1Mailboxes({
    prepare: query => ({ bind: (...params) => ({
      all: async () => ({ results: db.prepare(query).all(...params) }),
    }) }),
  });
  assert.deepEqual((await repo.listGranted("a","1")).map(m => m.address), ["one@example.com"]);
  assert.deepEqual(await repo.listGranted("a","2"), []);
  db.exec("DELETE FROM mailbox_grants WHERE organization_id = 'a'");
  assert.deepEqual(await repo.listGranted("a","1"), []);
  db.close();
});
