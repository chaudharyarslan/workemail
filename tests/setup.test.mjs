import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import app from "../apps/worker/src/index.ts";
import { deploymentMode } from "../packages/core/mode.ts";
import { binding } from "./database/d1.mjs";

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
    DB: binding(db),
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

test("Workers Builds previews serve the demo without production storage", async () => {
  const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  assert.deepEqual(config.previews, {}, "Declare a demo preview without binding production resources");
  assert.equal(config.assets.directory, "./apps/web/out");
  const health = await app.request("/api/health", {}, config.previews.vars ?? {});
  assert.equal(health.status, 503);
  assert.deepEqual(await health.json(), { status: "unavailable" });
});
