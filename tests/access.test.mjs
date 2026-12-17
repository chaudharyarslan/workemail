import assert from "node:assert/strict";
import { generateKeyPair, sign as signBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import { test } from "node:test";
import app from "../apps/worker/src/index.ts";
import { createAccessTokenVerifier, getAccessIdentity } from "../apps/worker/src/access.ts";
import { d1Mailboxes } from "../packages/database/d1.ts";
import { schemaSql } from "./database/contract.mjs";
import { binding } from "./database/d1.mjs";
import { d1MailBinding } from "./database/d1-mail.mjs";

const generate = promisify(generateKeyPair);
const team = "https://sample.cloudflareaccess.com";
const aud = "workemail-preview-audience";
const b64 = value => Buffer.from(value).toString("base64url");

async function fixture() {
  const { publicKey, privateKey } = await generate("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" });
  const key = { ...jwk, kid: "key-1", alg: "RS256", use: "sig" };
  const now = 1_800_000_000_000;
  async function token(claimOverrides = {}, keyOverride = privateKey) {
    const header = b64(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "key-1" }));
    const claims = b64(JSON.stringify({ iss: team, aud: [aud], exp: now / 1000 + 300, nbf: now / 1000 - 10,
      type: "app", sub: "user-123", email: "user@example.test", name: "Preview User", ...claimOverrides }));
    const input = `${header}.${claims}`;
    const signature = signBytes("RSA-SHA256", Buffer.from(input), keyOverride);
    return `${input}.${signature.toString("base64url")}`;
  }
  const verifier = createAccessTokenVerifier(async () => Response.json({ keys: [key] }), () => now);
  return { token, verifier };
}

test("Access verifier accepts a correctly signed app token", async () => {
  const { token, verifier } = await fixture();
  assert.deepEqual(await verifier(await token(), team, aud), {
    issuer: team, sub: "user-123", email: "user@example.test", name: "Preview User",
  });
});

test("Access verifier rejects invalid audience, expiration, signature and team URL", async () => {
  const { token, verifier } = await fixture();
  await assert.rejects(verifier(await token({ aud: ["another-app"] }), team, aud));
  await assert.rejects(verifier(await token({ exp: 1 }), team, aud));
  const another = await generate("rsa", { modulusLength: 2048 });
  await assert.rejects(verifier(await token({}, another.privateKey), team, aud));
  await assert.rejects(verifier(await token(), "http://sample.cloudflareaccess.com", aud));
});

test("protected identity endpoint denies missing identity and returns a simulated Access identity", async () => {
  const env = { DATABASE_PROVIDER: "d1", EMAIL_PROVIDER: "cloudflare", STORAGE_PROVIDER: "r2", ACCESS_TEAM_DOMAIN: team };
  const denied = await app.request("/api/me", {}, env);
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("cache-control"), "no-store");

  const response = await app.fetch(new Request("https://workemail.test/api/me"), env, {
    access: { getIdentity: async () => ({ user_uuid: "local-user", email: "preview@workemail.test", name: "Local Preview" }) },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { email: "preview@workemail.test", name: "Local Preview" });
});

test("mailbox endpoint returns only the active signed-in member's granted mailboxes", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schemaSql("d1", "migrations"));
  db.exec(`
    INSERT INTO organizations VALUES ('org-a','Northwind'), ('org-b','Southwind'), ('org-c','Westwind');
    INSERT INTO members (organization_id, id, role) VALUES
      ('org-a','member-1','member'), ('org-a','member-2','member'),
      ('org-b','member-1','member'), ('org-c','member-1','member');
    INSERT INTO mailboxes VALUES
      ('org-a','personal','alex@example.test','personal'),
      ('org-a','support','support@example.test','shared'),
      ('org-a','other','other@example.test','personal'),
      ('org-b','shared','help@example.test','shared'),
      ('org-c','private','private@example.test','personal');
    INSERT INTO mailbox_grants VALUES
      ('org-a','personal','member-1'), ('org-a','support','member-1'),
      ('org-a','other','member-2'), ('org-b','shared','member-1'), ('org-c','private','member-1');
    INSERT INTO member_identities VALUES
      ('org-a','member-1','https://workemail-local.cloudflareaccess.com','local-user'),
      ('org-a','member-2','https://workemail-local.cloudflareaccess.com','other-user'),
      ('org-b','member-1','https://workemail-local.cloudflareaccess.com','local-user'),
      ('org-c','member-1','https://workemail-local.cloudflareaccess.com','local-user');
    UPDATE members SET status = 'suspended' WHERE organization_id = 'org-c' AND id = 'member-1';
  `);
  const env = {
    DATABASE_PROVIDER: "d1", EMAIL_PROVIDER: "cloudflare", STORAGE_PROVIDER: "r2",
    ACCESS_TEAM_DOMAIN: "https://workemail-local.cloudflareaccess.com", DB: binding(db),
  };
  const response = await app.fetch(new Request("https://workemail.test/api/mailboxes"), env, {
    access: { getIdentity: async () => ({ user_uuid: "local-user", email: "preview@workemail.test" }) },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), [
    { id: "personal", address: "alex@example.test", kind: "personal" },
    { id: "support", address: "support@example.test", kind: "shared" },
    { id: "shared", address: "help@example.test", kind: "shared" },
  ]);
  const denied = await app.request("/api/mailboxes", {}, env);
  assert.equal(denied.status, 401);
});

test("local seed creates only fictional, explicitly granted preview mailboxes", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schemaSql("d1", "migrations"));
  db.exec(readFileSync("packages/database/seed.local.sql", "utf8"));
  assert.deepEqual(await d1Mailboxes(binding(db)).listGrantedForIdentity(
    "https://workemail-local.cloudflareaccess.com", "local-preview",
  ), [
    { organizationId: "workemail-local-preview", id: "personal-local-preview", address: "preview@workemail.test", kind: "personal" },
    { organizationId: "workemail-local-preview", id: "support-local-preview", address: "support@workemail.test", kind: "shared" },
  ]);
});

test("owner bootstrap is email-bound, one-time, and creates Access membership without a WorkEmail password", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schemaSql("d1", "migrations"));
  const env = {
    DATABASE_PROVIDER: "d1", EMAIL_PROVIDER: "cloudflare", STORAGE_PROVIDER: "r2",
    ACCESS_TEAM_DOMAIN: "https://workemail-local.cloudflareaccess.com",
    BOOTSTRAP_OWNER_EMAIL: "owner@example.test", DB: d1MailBinding(db),
  };
  const denied = await app.fetch(new Request("https://workemail.test/api/setup/bootstrap", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Northwind" }),
  }), env, { access: { getIdentity: async () => ({ user_uuid: "intruder", email: "other@example.test" }) } });
  assert.equal(denied.status, 403);

  const ownerContext = { access: { getIdentity: async () => ({ user_uuid: "owner-sub", email: "OWNER@example.test" }) } };
  const created = await app.fetch(new Request("https://workemail.test/api/setup/bootstrap", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Northwind Studio" }),
  }), env, ownerContext);
  assert.equal(created.status, 201);
  const { organization } = await created.json();
  assert.equal(organization.role, "owner");
  const organizations = await app.fetch(new Request("https://workemail.test/api/setup/organizations"), env, ownerContext);
  assert.deepEqual(await organizations.json(), [{ id: organization.id, name: "Northwind Studio", role: "owner" }]);
  const second = await app.fetch(new Request("https://workemail.test/api/setup/bootstrap", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Duplicate" }),
  }), env, ownerContext);
  assert.equal(second.status, 409);
  assert.equal(db.prepare("SELECT count(*) AS count FROM organizations").get().count, 1);
});

test("setup domains require organization admins, normalize names and verify through read-only DNS", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schemaSql("d1", "migrations"));
  const env = {
    DATABASE_PROVIDER: "d1", EMAIL_PROVIDER: "cloudflare", STORAGE_PROVIDER: "r2",
    ACCESS_TEAM_DOMAIN: "https://workemail-local.cloudflareaccess.com", BOOTSTRAP_OWNER_EMAIL: "owner@example.test",
    DB: d1MailBinding(db),
  };
  const ownerContext = { access: { getIdentity: async () => ({ user_uuid: "owner-sub", email: "owner@example.test" }) } };
  const bootstrap = await app.fetch(new Request("https://workemail.test/api/setup/bootstrap", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Northwind" }),
  }), env, ownerContext);
  const { organization } = await bootstrap.json();

  db.exec(`
    INSERT INTO members (organization_id,id,role) VALUES ('${organization.id}','member-id','member');
    INSERT INTO member_identities VALUES ('${organization.id}','member-id','https://workemail-local.cloudflareaccess.com','member-sub');
  `);
  const memberContext = { access: { getIdentity: async () => ({ user_uuid: "member-sub", email: "member@example.test" }) } };
  const denied = await app.fetch(new Request("https://workemail.test/api/setup/domains", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ organizationId: organization.id, domain: "example.test" }),
  }), env, memberContext);
  assert.equal(denied.status, 403);

  const added = await app.fetch(new Request("https://workemail.test/api/setup/domains", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ organizationId: organization.id, domain: "Exämple.test." }),
  }), env, ownerContext);
  assert.equal(added.status, 201);
  const domain = await added.json();
  assert.equal(domain.domain, "xn--exmple-cua.test");
  assert.equal(domain.verification.name, "_workemail-verification.xn--exmple-cua.test");
  assert.match(domain.verification.value, /^workemail-verification=[0-9a-f]{32}$/);

  const originalFetch = globalThis.fetch;
  const dnsNames = [];
  globalThis.fetch = async input => {
    const url = new URL(input);
    dnsNames.push(url.searchParams.get("name"));
    const name = url.searchParams.get("name");
    const type = url.searchParams.get("type");
    const tokenValue = domain.verification.value;
    const values = name === "xn--exmple-cua.test" && type === "MX" ? ["10 route1.mx.cloudflare.net"]
      : name === "xn--exmple-cua.test" && type === "TXT" ? [tokenValue, "v=spf1 include:_spf.mx.cloudflare.net ~all"]
      : name === "_dmarc.xn--exmple-cua.test" ? ["v=DMARC1; p=none"] : [];
    return Response.json({ Status: values.length ? 0 : 3, Answer: values.map(value => ({
      type: type === "MX" ? 15 : 16, data: type === "TXT" ? `"${value}"` : value,
    })) });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const checked = await app.fetch(new Request(`https://workemail.test/api/setup/domains/${domain.id}/check?organizationId=${organization.id}`, {
    method: "POST",
  }), env, ownerContext);
  assert.equal(checked.status, 200);
  const snapshot = await checked.json();
  assert.equal(snapshot.ownershipVerified, true);
  assert.equal(snapshot.mxStatus, "cloudflare");
  assert.equal(snapshot.spfStatus, "cloudflare");
  assert.equal(snapshot.dmarcPolicy, "none");
  assert.deepEqual(dnsNames.sort(), ["_dmarc.xn--exmple-cua.test", "xn--exmple-cua.test", "xn--exmple-cua.test"]);
  assert.equal(db.prepare("SELECT verified_at IS NOT NULL AS verified FROM organization_domains WHERE id = ?").get(domain.id).verified, 1);
});

test("identity helper fails closed when Access context or JWT configuration is absent", async () => {
  assert.equal(await getAccessIdentity(new Request("https://workemail.test"), undefined, {}), null);
});
