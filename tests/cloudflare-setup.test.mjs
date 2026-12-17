import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import app from "../apps/worker/src/index.ts";
import { encryptCloudflareTokens } from "../packages/core/cloudflare-oauth.ts";
import { schemaSql } from "./database/contract.mjs";
import { d1MailBinding } from "./database/d1-mail.mjs";

test("Cloudflare connection is owner-scoped and powers permission-aware, confirmed domain setup", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schemaSql("d1", "migrations"));
  db.exec(`
    INSERT INTO organizations VALUES ('org-a','Northwind');
    INSERT INTO members (organization_id,id,role) VALUES ('org-a','owner-id','owner'), ('org-a','member-id','member');
    INSERT INTO member_identities VALUES
      ('org-a','owner-id','https://workemail-local.cloudflareaccess.com','owner-sub'),
      ('org-a','member-id','https://workemail-local.cloudflareaccess.com','member-sub');
    INSERT INTO mailboxes VALUES ('org-a','team-box','team@example.test','shared');
    INSERT INTO organization_domains (organization_id,id,domain,created_by,verification_token,verified_at,created_at)
      VALUES ('org-a','domain-id','example.test','owner-id','challenge',1,1);
  `);
  const env = {
    DATABASE_PROVIDER: "d1", EMAIL_PROVIDER: "cloudflare", STORAGE_PROVIDER: "r2",
    ACCESS_TEAM_DOMAIN: "https://workemail-local.cloudflareaccess.com",
    CLOUDFLARE_OAUTH_CLIENT_ID: "client-id", CLOUDFLARE_OAUTH_CLIENT_SECRET: "client-secret",
    CLOUDFLARE_OAUTH_SCOPES: "zone.read zone-settings.read zone-settings.write dns.read dns.write email-routing-rules.read email-routing-rules.write",
    CLOUDFLARE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    APP_ORIGIN: "https://workemail.test", DB: d1MailBinding(db),
    INBOUND_EMAIL_WORKER_NAME: "workemail-mail-inbound",
  };
  const ownerContext = { access: { getIdentity: async () => ({ user_uuid: "owner-sub", email: "owner@example.test" }) } };
  const memberContext = { access: { getIdentity: async () => ({ user_uuid: "member-sub", email: "member@example.test" }) } };
  const forbidden = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/authorize", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationId: "org-a" }),
  }), env, memberContext);
  assert.equal(forbidden.status, 403);

  const start = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/authorize", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationId: "org-a" }),
  }), env, ownerContext);
  assert.equal(start.status, 200);
  const cookie = start.headers.get("set-cookie").split(";")[0];
  const authUrl = new URL((await start.json()).authorizationUrl);
  assert.equal(authUrl.searchParams.get("redirect_uri"), "https://workemail.test/api/setup/cloudflare/callback");
  const state = authUrl.searchParams.get("state");

  const originalFetch = globalThis.fetch;
  const providerCalls = [];
  const requiredRoutingRecords = [
    { type: "MX", name: "example.test", content: "route1.mx.cloudflare.net", priority: 10, ttl: 1 },
    { type: "TXT", name: "example.test", content: "v=spf1 include:_spf.mx.cloudflare.net ~all", ttl: 1 },
    { type: "TXT", name: "cf2024-1._domainkey.example.test", content: "v=DKIM1; k=rsa; p=public-key", ttl: 1 },
  ];
  const currentDns = new Map();
  let useCurrentDns = false;
  let routingEnabled = false;
  let routingRules = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    providerCalls.push({ url, method });
    if (url.origin === "https://dash.cloudflare.com" && url.pathname.endsWith("/token")) {
      const form = new URLSearchParams(init.body);
      const accessToken = form.get("grant_type") === "authorization_code" ? "access-token" : "refreshed-token";
      if (form.get("grant_type") === "authorization_code") assert.equal(form.get("code"), "single-use-code");
      return Response.json({ access_token: accessToken, refresh_token: "refresh-token", expires_in: 3600,
        scope: env.CLOUDFLARE_OAUTH_SCOPES });
    }
    if (url.origin === "https://dash.cloudflare.com" && url.pathname.endsWith("/revoke")) return new Response(null, { status: 200 });
    assert.ok(["Bearer access-token", "Bearer refreshed-token"].includes(init.headers.Authorization));
    if (url.pathname === "/client/v4/zones") return Response.json({ success: true, result: [{ id: "zone-1", name: "example.test", status: "active", type: "full" }] });
    if (url.pathname === "/client/v4/zones/zone-1/email/routing/dns" && method === "GET") return Response.json({ success: true, result: requiredRoutingRecords });
    if (url.pathname === "/client/v4/zones/zone-1/email/routing" && method === "GET") return Response.json({ success: true, result: { enabled: routingEnabled, status: routingEnabled ? "ready" : "unconfigured" } });
    if (url.pathname === "/client/v4/zones/zone-1/email/routing/rules" && method === "GET") return Response.json({ success: true, result: routingRules });
    if (url.pathname === "/client/v4/zones/zone-1/email/routing/rules" && method === "POST") {
      const rule = { id: `rule-${routingRules.length + 1}`, ...JSON.parse(init.body) };
      routingRules.push(rule); return Response.json({ success: true, result: rule });
    }
    if (url.pathname === "/client/v4/zones/zone-1/email/routing/dns" && method === "POST") {
      routingEnabled = true;
      for (const record of requiredRoutingRecords) {
        const records = currentDns.get(record.name) ?? [];
        if (!records.some(item => item.type === record.type && item.content === record.content && item.priority === record.priority)) records.push(record);
        currentDns.set(record.name, records);
      }
      return Response.json({ success: true, result: { enabled: true, status: "ready" } });
    }
    if (url.pathname === "/client/v4/zones/zone-1/dns_records") {
      const name = url.searchParams.get("name");
      if (method === "POST") {
        const record = JSON.parse(init.body);
        const records = currentDns.get(record.name) ?? [];
        records.push(record); currentDns.set(record.name, records);
        return Response.json({ success: true, result: record });
      }
      if (useCurrentDns) return Response.json({ success: true, result: currentDns.get(name) ?? [] });
      if (currentDns.has(name)) return Response.json({ success: true, result: currentDns.get(name) });
      return Response.json({ success: true, result: name === "example.test" ? [
        { type: "MX", name: "example.test", content: "mx.google.com", priority: 1 },
        { type: "TXT", name: "example.test", content: "v=spf1 include:_spf.google.com ~all" },
      ] : name === "_dmarc.example.test" ? [{ type: "TXT", name, content: "v=DMARC1; p=none" }]
        : name === "cf2024-1._domainkey.example.test" ? [{ type: "TXT", name, content: "v=DKIM1; k=rsa; p=Public-Key" }] : [] });
    }
    throw new Error(`Unexpected provider request ${url}`);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const callback = await app.fetch(new Request(`https://workemail.test/api/setup/cloudflare/callback?code=single-use-code&state=${encodeURIComponent(state)}`, {
    headers: { cookie },
  }), env, ownerContext);
  assert.equal(callback.status, 303);
  assert.match(callback.headers.get("location"), /cloudflare=connected/);
  const stored = db.prepare("SELECT encrypted_tokens FROM cloudflare_connections WHERE organization_id='org-a'").get().encrypted_tokens;
  assert.ok(!stored.includes("access-token"));
  assert.ok(!stored.includes("refresh-token"));
  const permissionStatus = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/status?organizationId=org-a"), env, ownerContext);
  assert.deepEqual((await permissionStatus.json()).missingForAutomation, []);
  const crossOrigin = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/verify-domain", {
    method: "POST", headers: { origin: "https://evil.test", "content-type": "application/json" },
    body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id", confirmDomain: "example.test" }),
  }), env, ownerContext);
  assert.equal(crossOrigin.status, 403);
  const wrongConfirmation = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/verify-domain", {
    method: "POST", headers: { origin: "https://workemail.test", "content-type": "application/json" },
    body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id", confirmDomain: "other.test" }),
  }), env, ownerContext);
  assert.equal(wrongConfirmation.status, 400);

  const preview = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/preview", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id" }),
  }), env, ownerContext);
  assert.equal(preview.status, 200);
  const result = await preview.json();
  assert.equal(result.zone.name, "example.test");
  assert.equal(result.routingEnabled, false);
  assert.equal(result.changesPermitted, false);
  assert.equal(result.plan.required.length, 3);
  assert.equal(result.plan.conflicts.length, 3);
  assert.ok(result.plan.conflicts.some(value => value.includes("MX")));
  assert.ok(result.plan.conflicts.some(value => value.includes("SPF")));
  assert.ok(result.plan.conflicts.some(value => value.includes("_domainkey")));
  assert.ok(providerCalls.filter(call => call.url.origin === "https://api.cloudflare.com").every(call => call.method === "GET"));

  db.prepare("UPDATE organization_domains SET verified_at = NULL WHERE id = 'domain-id'").run();
  const verify = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/verify-domain", {
    method: "POST", headers: { origin: "https://workemail.test", "content-type": "application/json" },
    body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id", confirmDomain: "example.test" }),
  }), env, ownerContext);
  assert.equal(verify.status, 200);
  assert.equal((await verify.json()).verified, true);
  assert.equal(db.prepare("SELECT verified_at FROM organization_domains WHERE id='domain-id'").get().verified_at !== null, true);

  const blockedUntilWorkerReady = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/onboard", {
    method: "POST", headers: { origin: "https://workemail.test", "content-type": "application/json" },
    body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id", confirmDomain: "example.test" }),
  }), env, ownerContext);
  assert.equal(blockedUntilWorkerReady.status, 409);
  assert.equal((await blockedUntilWorkerReady.json()).error, "inbound_worker_not_ready");

  env.INBOUND_EMAIL_WORKER_READY = "true";
  const conflictBlocked = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/onboard", {
    method: "POST", headers: { origin: "https://workemail.test", "content-type": "application/json" },
    body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id", confirmDomain: "example.test" }),
  }), env, ownerContext);
  assert.equal(conflictBlocked.status, 409);
  assert.equal((await conflictBlocked.json()).error, "dns_conflicts_require_review");
  assert.equal(providerCalls.filter(call => call.method !== "GET" && call.url.origin === "https://api.cloudflare.com").length, 1);

  currentDns.clear();
  useCurrentDns = true;
  const onboarding = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/onboard", {
    method: "POST", headers: { origin: "https://workemail.test", "content-type": "application/json" },
    body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id", confirmDomain: "example.test" }),
  }), env, ownerContext);
  assert.equal(onboarding.status, 200, JSON.stringify(await onboarding.clone().json()));
  const onboardingResult = await onboarding.json();
  assert.equal(onboardingResult.enabled, true);
  assert.equal(onboardingResult.dnsReady, true);
  assert.equal(onboardingResult.mailboxRules, 1);
  assert.equal(routingRules.length, 1);
  assert.deepEqual(routingRules[0].actions, [{ type: "worker", value: ["workemail-mail-inbound"] }]);
  const replayOnboarding = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/onboard", {
    method: "POST", headers: { origin: "https://workemail.test", "content-type": "application/json" },
    body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id", confirmDomain: "example.test" }),
  }), env, ownerContext);
  assert.equal(replayOnboarding.status, 200);
  assert.equal(routingRules.length, 1);

  const expiredTokens = await encryptCloudflareTokens(env, { accessToken: "expired-token", refreshToken: "refresh-token", expiresAt: Date.now() - 1 }, "org-a");
  db.prepare("UPDATE cloudflare_connections SET encrypted_tokens = ?, token_expires_at = ? WHERE organization_id = 'org-a'")
    .run(expiredTokens, Date.now() - 1);
  const refreshedPreview = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/preview", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationId: "org-a", domainId: "domain-id" }),
  }), env, ownerContext);
  assert.equal(refreshedPreview.status, 200);
  assert.ok(providerCalls.some(call => call.url.origin === "https://dash.cloudflare.com" && call.method === "POST" && call.url.pathname.endsWith("/token")));

  const replay = await app.fetch(new Request(`https://workemail.test/api/setup/cloudflare/callback?code=single-use-code&state=${encodeURIComponent(state)}`, {
    headers: { cookie },
  }), env, ownerContext);
  assert.equal(replay.status, 303);
  assert.match(replay.headers.get("location"), /cloudflare=expired/);

  const disconnected = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/disconnect", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationId: "org-a" }),
  }), env, ownerContext);
  assert.equal(disconnected.status, 200);
  assert.equal((await disconnected.json()).providerRevoked, true);
  assert.equal(db.prepare("SELECT count(*) AS count FROM cloudflare_connections").get().count, 0);
});

test("Cloudflare callback rejects a state that is not bound to the browser cookie", async () => {
  const response = await app.fetch(new Request("https://workemail.test/api/setup/cloudflare/callback?code=x&state=attacker", {
    headers: { cookie: "__Host-workemail-cf-oauth=victim" },
  }), { ACCESS_TEAM_DOMAIN: "https://workemail-local.cloudflareaccess.com" }, {
    access: { getIdentity: async () => ({ user_uuid: "owner-sub", email: "owner@example.test" }) },
  });
  assert.equal(response.status, 303);
  assert.match(response.headers.get("location"), /cloudflare=failed/);
});
