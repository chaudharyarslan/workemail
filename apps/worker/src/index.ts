import { checkWorkspace, d1Mailboxes } from "../../../packages/database/d1.ts";
import { Hono } from "hono";
import { deploymentMode, type Providers } from "../../../packages/core/mode.ts";
import { inspectDomainDns, normalizeDomain } from "../../../packages/core/domain-setup.ts";
import {
  cloudflareApi, cloudflareApiRequest, cloudflareAuthorizationUrl, cloudflareRedirectUri, decryptCloudflareTokens,
  encryptCloudflareTokens, exchangeCloudflareCode, newOAuthState, refreshCloudflareToken,
  missingCloudflareScopes, revokeCloudflareToken, sha256Hex, type CloudflareDnsRecord, type CloudflareOAuthEnv, type CloudflareTokens,
} from "../../../packages/core/cloudflare-oauth.ts";
import { getAccessIdentity, type AccessContext, type AccessEnv } from "./access.ts";

type Bindings = Providers & AccessEnv & CloudflareOAuthEnv & {
  DB: D1Database; MAIL: R2Bucket; BOOTSTRAP_OWNER_EMAIL?: string;
  INBOUND_EMAIL_WORKER_NAME?: string; INBOUND_EMAIL_WORKER_READY?: string;
};
const app = new Hono<{ Bindings: Bindings }>();
const CLOUDFLARE_ROUTING_SCOPES = ["zone.read", "zone-settings.read", "zone-settings.write", "dns.read", "dns.write", "email-routing-rules.write"];

function sameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

async function identityFor(c: { req: { raw: Request }; executionCtx: unknown; env: Bindings }) {
  return getAccessIdentity(c.req.raw, (c.executionCtx as unknown as { access?: AccessContext }).access, c.env);
}

async function canManageOrganization(db: D1Database, organizationId: string, issuer: string, subject: string) {
  const membership = await db.prepare(`
    SELECT m.id, m.role FROM members m
    JOIN member_identities i ON i.organization_id = m.organization_id AND i.member_id = m.id
    WHERE m.organization_id = ? AND i.issuer = ? AND i.subject = ? AND m.status = 'active'
  `).bind(organizationId, issuer, subject).first<{ id: string; role: string }>();
  return membership && (membership.role === "owner" || membership.role === "admin") ? membership : null;
}

function normalizeMailboxLocalPart(input: string) {
  const local = input.trim().toLowerCase();
  if (local.length > 64 || !/^[a-z0-9][a-z0-9._+-]*$/.test(local) || local.endsWith(".") || local.includes("..")) {
    throw new Error("Enter a mailbox name using letters, numbers, dots, underscores, hyphens or plus signs.");
  }
  return local;
}

function stateCookie(state: string, maxAge: number) {
  return `__Host-workemail-cf-oauth=${state}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

function cookieValue(request: Request, name: string) {
  const cookies = request.headers.get("cookie")?.split(";") ?? [];
  const entry = cookies.map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  return entry?.slice(name.length + 1) ?? "";
}

async function cloudflareConnection(db: D1Database, env: Bindings, organizationId: string) {
  const connection = await db.prepare(`SELECT encrypted_tokens AS encryptedTokens, token_expires_at AS tokenExpiresAt,
    granted_scopes AS grantedScopes
    FROM cloudflare_connections WHERE organization_id = ?`).bind(organizationId).first<{
      encryptedTokens: string; tokenExpiresAt: number; grantedScopes: string;
    }>();
  if (!connection) return null;
  let tokens = await decryptCloudflareTokens(env, connection.encryptedTokens, organizationId);
  if (tokens.expiresAt < Date.now() + 60_000) {
    if (!tokens.refreshToken) throw new Error("Cloudflare authorization expired; reconnect the account.");
    const refreshed = await refreshCloudflareToken(env, tokens.refreshToken);
    tokens = { accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken ?? tokens.refreshToken, expiresAt: refreshed.expiresAt };
    const grantedScopes = refreshed.scope || connection.grantedScopes;
    const ciphertext = await encryptCloudflareTokens(env, tokens, organizationId);
    await db.prepare("UPDATE cloudflare_connections SET encrypted_tokens = ?, token_expires_at = ?, granted_scopes = ?, updated_at = ? WHERE organization_id = ?")
      .bind(ciphertext, tokens.expiresAt, grantedScopes, Date.now(), organizationId).run();
    connection.grantedScopes = grantedScopes;
  }
  return { ...connection, tokens };
}

function recordIdentity(record: CloudflareDnsRecord) {
  const type = record.type?.toUpperCase() ?? "";
  const content = record.content?.trim() ?? "";
  return [type, record.name?.toLowerCase().replace(/\.$/, "") ?? "",
    type === "MX" ? content.toLowerCase() : content, record.priority ?? ""].join("|");
}

function mailRecordName(record: CloudflareDnsRecord, domain: string) {
  const name = (record.name ?? "").toLowerCase().replace(/\.$/, "");
  return name === "@" ? domain : name === domain || name.endsWith(`.${domain}`) ? name : `${name}.${domain}`;
}

function routingDnsPlan(domain: string, requiredRecords: CloudflareDnsRecord[], existingRecords: CloudflareDnsRecord[]) {
  const required = requiredRecords.filter(record => ["MX", "TXT"].includes(record.type?.toUpperCase() ?? ""))
    .map(record => ({ ...record, name: mailRecordName(record, domain) }));
  const existing = existingRecords.filter(record => ["MX", "TXT"].includes(record.type?.toUpperCase() ?? ""))
    .map(record => ({ ...record, name: mailRecordName(record, domain) }));
  const conflicts: string[] = [];
  const apexMx = existing.filter(record => record.type?.toUpperCase() === "MX" && record.name === domain);
  const requiredMxIds = new Set(required.filter(record => record.type?.toUpperCase() === "MX").map(recordIdentity));
  if (apexMx.some(record => !requiredMxIds.has(recordIdentity(record)))) conflicts.push("Existing apex MX records route mail to another provider.");
  const apexSpf = existing.filter(record => record.type?.toUpperCase() === "TXT" && record.name === domain && /^v=spf1(?:\s|$)/i.test(record.content ?? ""));
  if (apexSpf.length > 1) conflicts.push("Multiple apex SPF records exist; merge them before routing.");
  else if (apexSpf.length === 1) {
    const expectedSpf = required.find(record => record.type?.toUpperCase() === "TXT" && record.name === domain && /^v=spf1(?:\s|$)/i.test(record.content ?? ""));
    if (!expectedSpf || recordIdentity(expectedSpf) !== recordIdentity(apexSpf[0])) conflicts.push("Existing SPF must be reviewed and merged with the routing provider value.");
  }
  for (const expected of required.filter(record => record.type?.toUpperCase() === "TXT" && !/^v=spf1(?:\s|$)/i.test(record.content ?? ""))) {
    const collision = existing.some(record => record.type?.toUpperCase() === "TXT" && record.name === expected.name && recordIdentity(record) !== recordIdentity(expected));
    if (collision) conflicts.push(`An existing TXT value at ${expected.name} differs from the provider requirement.`);
  }
  const present = required.filter(record => existing.some(current => recordIdentity(current) === recordIdentity(record)));
  const hasMx = required.some(record => record.type?.toUpperCase() === "MX" && record.name === domain);
  const hasSpf = required.some(record => record.type?.toUpperCase() === "TXT" && record.name === domain && /^v=spf1(?:\s|$)/i.test(record.content ?? ""));
  const hasDkim = required.some(record => record.type?.toUpperCase() === "TXT" && record.name.includes("_domainkey") && /^v=DKIM1(?:;|\s|$)/i.test(record.content ?? ""));
  if (!hasMx || !hasSpf || !hasDkim) conflicts.push("Cloudflare did not return a complete inbound MX, SPF, and DKIM record set.");
  return { required, present, missing: required.filter(record => !existing.some(current => recordIdentity(current) === recordIdentity(record))), conflicts,
    canEnable: conflicts.length === 0, existing: existing.filter(record => record.name === domain || record.name === `_dmarc.${domain}` || record.name.includes("_domainkey")) };
}

async function findCloudflareZone(token: string, domain: string) {
  const query = new URLSearchParams({ name: domain, status: "active", per_page: "50", page: "1" });
  const zones = await cloudflareApi<Array<{ id: string; name: string; status?: string; type?: string }>>(token, `/zones?${query}`);
  return zones.find(item => item.name.toLowerCase() === domain && item.status === "active" && item.type === "full") ?? null;
}

async function getCloudflareMailRecords(token: string, zoneId: string, domain: string, required: CloudflareDnsRecord[]) {
  const names = new Set([domain, `_dmarc.${domain}`]);
  for (const record of required) if (record.name) names.add(mailRecordName(record, domain));
  const groups = await Promise.all([...names].map(name => {
    const query = new URLSearchParams({ name, per_page: "100", page: "1" });
    return cloudflareApi<CloudflareDnsRecord[]>(token, `/zones/${encodeURIComponent(zoneId)}/dns_records?${query}`);
  }));
  return groups.flat();
}

function cloudflareRuleForAddress(rules: CloudflareRoutingRule[], address: string) {
  return rules.find(rule => rule.matchers?.some(matcher => matcher.type === "literal" && matcher.field === "to" && matcher.value?.toLowerCase() === address));
}

type CloudflareRoutingRule = {
  id?: string; name?: string; enabled?: boolean; source?: string;
  matchers?: Array<{ type?: string; field?: string; value?: string }>;
  actions?: Array<{ type?: string; value?: string[] }>;
};

app.get("/api/me", async (c) => {
  c.header("Cache-Control", "no-store");
  let identity;
  try {
    identity = await getAccessIdentity(c.req.raw, (c.executionCtx as unknown as { access?: AccessContext }).access, c.env);
  } catch {
    identity = null;
  }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  return c.json({ email: identity.email, name: identity.name });
});

app.get("/api/mailboxes", async (c) => {
  c.header("Cache-Control", "no-store");
  let identity;
  try {
    identity = await getAccessIdentity(c.req.raw, (c.executionCtx as unknown as { access?: AccessContext }).access, c.env);
  } catch {
    identity = null;
  }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  try {
    const granted = await d1Mailboxes(c.env.DB).listGrantedForIdentity(identity.issuer, identity.sub);
    return c.json(granted.map(({ id, address, kind }) => ({ id, address, kind })));
  } catch {
    return c.json({ error: "mailbox_list_unavailable" }, 503);
  }
});

app.get("/api/setup/organizations", async (c) => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  try {
    const { results } = await c.env.DB.prepare(`
      SELECT o.id, o.name, m.role FROM organizations o
      JOIN members m ON m.organization_id = o.id
      JOIN member_identities i ON i.organization_id = m.organization_id AND i.member_id = m.id
      WHERE i.issuer = ? AND i.subject = ? AND m.status = 'active'
      ORDER BY o.name
    `).bind(identity.issuer, identity.sub).all<{ id: string; name: string; role: string }>();
    return c.json(results);
  } catch {
    return c.json({ error: "setup_unavailable" }, 503);
  }
});

app.post("/api/setup/bootstrap", async (c) => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  const bootstrapEmail = c.env.BOOTSTRAP_OWNER_EMAIL?.trim().toLowerCase();
  if (!bootstrapEmail) return c.json({ error: "bootstrap_disabled" }, 403);
  if (!identity.email || identity.email.trim().toLowerCase() !== bootstrapEmail) {
    return c.json({ error: "owner_identity_not_allowed" }, 403);
  }
  let body: { name?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid_json" }, 400); }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 120) return c.json({ error: "invalid_organization_name" }, 400);

  const organizationId = crypto.randomUUID();
  const memberId = crypto.randomUUID();
  try {
    const results = await c.env.DB.batch([
      c.env.DB.prepare(`
        INSERT INTO setup_bootstrap_lock (slot, organization_id)
        SELECT 1, ? WHERE NOT EXISTS (SELECT 1 FROM organizations)
        ON CONFLICT (slot) DO NOTHING
      `).bind(organizationId),
      c.env.DB.prepare(`
        INSERT INTO organizations (id, name)
        SELECT ?, ? WHERE EXISTS (SELECT 1 FROM setup_bootstrap_lock WHERE slot = 1 AND organization_id = ?)
      `).bind(organizationId, name, organizationId),
      c.env.DB.prepare(`
        INSERT INTO members (organization_id, id, role, status)
        SELECT ?, ?, 'owner', 'active' WHERE EXISTS (SELECT 1 FROM setup_bootstrap_lock WHERE slot = 1 AND organization_id = ?)
      `).bind(organizationId, memberId, organizationId),
      c.env.DB.prepare(`
        INSERT INTO member_identities (organization_id, member_id, issuer, subject)
        SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM setup_bootstrap_lock WHERE slot = 1 AND organization_id = ?)
      `).bind(organizationId, memberId, identity.issuer, identity.sub, organizationId),
    ]);
    if (!results[0]?.meta?.changes) return c.json({ error: "bootstrap_already_completed" }, 409);
    return c.json({ organization: { id: organizationId, name, role: "owner" } }, 201);
  } catch {
    return c.json({ error: "bootstrap_failed" }, 503);
  }
});

app.get("/api/setup/domains", async (c) => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  const organizationId = c.req.query("organizationId") ?? "";
  if (!await canManageOrganization(c.env.DB, organizationId, identity.issuer, identity.sub)) {
    return c.json({ error: "admin_access_required" }, 403);
  }
  try {
    const { results } = await c.env.DB.prepare(`
      SELECT id, domain, verification_token AS verificationToken, verified_at AS verifiedAt,
        last_checked_at AS lastCheckedAt, created_at AS createdAt
      FROM organization_domains WHERE organization_id = ? ORDER BY domain
    `).bind(organizationId).all<{
      id: string; domain: string; verificationToken: string; verifiedAt: number | null;
      lastCheckedAt: number | null; createdAt: number;
    }>();
    return c.json(results.map(domain => ({
      id: domain.id, domain: domain.domain, verified: domain.verifiedAt !== null,
      verification: { type: "TXT", name: `_workemail-verification.${domain.domain}`, value: `workemail-verification=${domain.verificationToken}` },
      lastCheckedAt: domain.lastCheckedAt,
    })));
  } catch {
    return c.json({ error: "domain_list_unavailable" }, 503);
  }
});

app.post("/api/setup/domains", async (c) => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  let body: { organizationId?: unknown; domain?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid_json" }, 400); }
  if (typeof body.organizationId !== "string" || !body.organizationId || typeof body.domain !== "string") {
    return c.json({ error: "organization_and_domain_required" }, 400);
  }
  const member = await canManageOrganization(c.env.DB, body.organizationId, identity.issuer, identity.sub);
  if (!member) return c.json({ error: "admin_access_required" }, 403);
  let domain: string;
  try { domain = normalizeDomain(body.domain); }
  catch (error) { return c.json({ error: "invalid_domain", message: error instanceof Error ? error.message : "Invalid domain." }, 400); }
  const id = crypto.randomUUID();
  const verificationToken = crypto.randomUUID().replaceAll("-", "");
  const now = Date.now();
  try {
    await c.env.DB.prepare(`
      INSERT INTO organization_domains (organization_id, id, domain, created_by, verification_token, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(body.organizationId, id, domain, member.id, verificationToken, now).run();
    return c.json({
      id, domain, verified: false,
      verification: { type: "TXT", name: `_workemail-verification.${domain}`, value: `workemail-verification=${verificationToken}` },
    }, 201);
  } catch {
    return c.json({ error: "domain_already_registered_or_unavailable" }, 409);
  }
});

app.get("/api/setup/mailboxes", async c => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  const organizationId = c.req.query("organizationId") ?? "";
  if (!await canManageOrganization(c.env.DB, organizationId, identity.issuer, identity.sub)) return c.json({ error: "admin_access_required" }, 403);
  try {
    const { results } = await c.env.DB.prepare(`SELECT id, address, kind FROM mailboxes
      WHERE organization_id = ? ORDER BY address`).bind(organizationId).all<{ id: string; address: string; kind: string }>();
    return c.json(results);
  } catch { return c.json({ error: "mailbox_list_unavailable" }, 503); }
});

app.post("/api/setup/mailboxes", async c => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  if (!sameOriginRequest(c.req.raw)) return c.json({ error: "same_origin_required" }, 403);
  let body: { organizationId?: unknown; domainId?: unknown; localPart?: unknown; kind?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid_json" }, 400); }
  if (typeof body.organizationId !== "string" || typeof body.domainId !== "string" || typeof body.localPart !== "string") {
    return c.json({ error: "organization_domain_and_mailbox_required" }, 400);
  }
  const membership = await canManageOrganization(c.env.DB, body.organizationId, identity.issuer, identity.sub);
  if (!membership) return c.json({ error: "admin_access_required" }, 403);
  const domain = await c.env.DB.prepare(`SELECT domain FROM organization_domains WHERE organization_id = ? AND id = ? AND verified_at IS NOT NULL`)
    .bind(body.organizationId, body.domainId).first<{ domain: string }>();
  if (!domain) return c.json({ error: "verified_domain_required" }, 409);
  if (body.kind !== undefined && body.kind !== "personal" && body.kind !== "shared") return c.json({ error: "invalid_mailbox_kind" }, 400);
  let localPart: string;
  try { localPart = normalizeMailboxLocalPart(body.localPart); }
  catch (error) { return c.json({ error: "invalid_mailbox_name", message: error instanceof Error ? error.message : "Invalid mailbox name." }, 400); }
  const address = `${localPart}@${domain.domain}`;
  if (address.length > 254) return c.json({ error: "mailbox_address_too_long" }, 400);
  const id = crypto.randomUUID();
  const kind = body.kind === "shared" ? "shared" : "personal";
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO mailboxes (organization_id, id, address, kind) VALUES (?, ?, ?, ?)`)
        .bind(body.organizationId, id, address, kind),
      c.env.DB.prepare(`INSERT INTO mailbox_grants (organization_id, member_id, mailbox_id) VALUES (?, ?, ?)`)
        .bind(body.organizationId, membership.id, id),
    ]);
    return c.json({ id, address, kind }, 201);
  } catch { return c.json({ error: "mailbox_already_exists_or_setup_failed" }, 409); }
});

app.post("/api/setup/domains/:id/check", async (c) => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  const organizationId = c.req.query("organizationId") ?? "";
  if (!await canManageOrganization(c.env.DB, organizationId, identity.issuer, identity.sub)) {
    return c.json({ error: "admin_access_required" }, 403);
  }
  const row = await c.env.DB.prepare(`
    SELECT domain, verification_token AS verificationToken FROM organization_domains
    WHERE organization_id = ? AND id = ?
  `).bind(organizationId, c.req.param("id")).first<{ domain: string; verificationToken: string }>();
  if (!row) return c.json({ error: "domain_not_found" }, 404);
  let snapshot;
  try { snapshot = await inspectDomainDns(row.domain, row.verificationToken); }
  catch { return c.json({ error: "dns_lookup_unavailable" }, 502); }
  const now = Date.now();
  await c.env.DB.prepare(`
    UPDATE organization_domains SET verified_at = CASE WHEN ? = 1 THEN COALESCE(verified_at, ?) ELSE verified_at END,
      last_checked_at = ? WHERE organization_id = ? AND id = ?
  `).bind(snapshot.ownershipVerified ? 1 : 0, now, now, organizationId, c.req.param("id")).run();
  return c.json({ ...snapshot, checkedAt: now });
});

app.get("/api/setup/cloudflare/status", async c => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  const organizationId = c.req.query("organizationId") ?? "";
  if (!await canManageOrganization(c.env.DB, organizationId, identity.issuer, identity.sub)) return c.json({ error: "admin_access_required" }, 403);
  const row = await c.env.DB.prepare(`SELECT granted_scopes AS grantedScopes FROM cloudflare_connections WHERE organization_id = ?`)
    .bind(organizationId).first<{ grantedScopes: string }>();
  const grantedScopes = row?.grantedScopes ?? "";
  return c.json({ connected: Boolean(row), grantedScopes: grantedScopes.split(/[\s,]+/).filter(Boolean),
    missingForAutomation: row ? missingCloudflareScopes(grantedScopes, CLOUDFLARE_ROUTING_SCOPES) : CLOUDFLARE_ROUTING_SCOPES });
});

app.post("/api/setup/cloudflare/authorize", async c => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  let body: { organizationId?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid_json" }, 400); }
  if (typeof body.organizationId !== "string" || !body.organizationId) return c.json({ error: "organization_required" }, 400);
  const member = await canManageOrganization(c.env.DB, body.organizationId, identity.issuer, identity.sub);
  if (!member) return c.json({ error: "admin_access_required" }, 403);
  try {
    const state = newOAuthState();
    const now = Date.now();
    const stateHash = await sha256Hex(state);
    await c.env.DB.prepare("DELETE FROM cloudflare_oauth_states WHERE expires_at < ?").bind(now).run();
    await c.env.DB.prepare(`INSERT INTO cloudflare_oauth_states (state_hash, organization_id, member_id, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)`)
      .bind(stateHash, body.organizationId, member.id, now + 10 * 60_000, now).run();
    const authorizationUrl = cloudflareAuthorizationUrl(c.env, state);
    c.header("Set-Cookie", stateCookie(state, 600));
    return c.json({ authorizationUrl });
  } catch {
    return c.json({ error: "cloudflare_oauth_not_configured" }, 503);
  }
});

app.get("/api/setup/cloudflare/callback", async c => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  const state = c.req.query("state") ?? "";
  const code = c.req.query("code") ?? "";
  const browserState = cookieValue(c.req.raw, "__Host-workemail-cf-oauth");
  const clearCookie = stateCookie("", 0);
  if (!state || state.length > 128 || !browserState || browserState !== state || !code || code.length > 4096) {
    c.header("Set-Cookie", clearCookie);
    return c.redirect("/workspace/setup?cloudflare=failed", 303);
  }
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  const now = Date.now();
  try {
    const stateHash = await sha256Hex(state);
    const saved = await c.env.DB.prepare(`DELETE FROM cloudflare_oauth_states WHERE state_hash = ? AND expires_at > ?
      RETURNING organization_id AS organizationId, member_id AS memberId`).bind(stateHash, now).first<{ organizationId: string; memberId: string }>();
    if (!saved) {
      c.header("Set-Cookie", clearCookie);
      return c.redirect("/workspace/setup?cloudflare=expired", 303);
    }
    const membership = await canManageOrganization(c.env.DB, saved.organizationId, identity.issuer, identity.sub);
    if (!membership || membership.id !== saved.memberId) {
      c.header("Set-Cookie", clearCookie);
      return c.redirect("/workspace/setup?cloudflare=denied", 303);
    }
    const grant = await exchangeCloudflareCode(c.env, code);
    const tokens: CloudflareTokens = { accessToken: grant.accessToken, refreshToken: grant.refreshToken, expiresAt: grant.expiresAt };
    const encryptedTokens = await encryptCloudflareTokens(c.env, tokens, saved.organizationId);
    const scopes = grant.scope || c.env.CLOUDFLARE_OAUTH_SCOPES || "zone.read zone-settings.read zone-settings.write dns.read dns.write email-routing-rules.read email-routing-rules.write";
    await c.env.DB.prepare(`INSERT INTO cloudflare_connections (organization_id, encrypted_tokens, token_expires_at, granted_scopes, connected_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (organization_id) DO UPDATE SET
      encrypted_tokens = excluded.encrypted_tokens,
      token_expires_at = excluded.token_expires_at, granted_scopes = excluded.granted_scopes,
      connected_by = excluded.connected_by, updated_at = excluded.updated_at`)
      .bind(saved.organizationId, encryptedTokens, tokens.expiresAt, scopes, membership.id, now, now).run();
    c.header("Set-Cookie", clearCookie);
    return c.redirect("/workspace/setup?cloudflare=connected", 303);
  } catch {
    c.header("Set-Cookie", clearCookie);
    return c.redirect("/workspace/setup?cloudflare=failed", 303);
  }
});

app.post("/api/setup/cloudflare/verify-domain", async c => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  if (!sameOriginRequest(c.req.raw)) return c.json({ error: "same_origin_required" }, 403);
  let body: { organizationId?: unknown; domainId?: unknown; confirmDomain?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid_json" }, 400); }
  if (typeof body.organizationId !== "string" || typeof body.domainId !== "string" || typeof body.confirmDomain !== "string") {
    return c.json({ error: "organization_domain_confirmation_required" }, 400);
  }
  if (!await canManageOrganization(c.env.DB, body.organizationId, identity.issuer, identity.sub)) return c.json({ error: "admin_access_required" }, 403);
  const domain = await c.env.DB.prepare(`SELECT domain, verification_token AS verificationToken, verified_at AS verifiedAt
    FROM organization_domains WHERE organization_id = ? AND id = ?`)
    .bind(body.organizationId, body.domainId).first<{ domain: string; verificationToken: string; verifiedAt: number | null }>();
  if (!domain) return c.json({ error: "domain_not_found" }, 404);
  if (body.confirmDomain.trim().toLowerCase() !== domain.domain) return c.json({ error: "domain_confirmation_mismatch" }, 400);
  try {
    const connection = await cloudflareConnection(c.env.DB, c.env, body.organizationId);
    if (!connection) return c.json({ error: "cloudflare_account_not_connected" }, 409);
    const missing = missingCloudflareScopes(connection.grantedScopes, ["zone.read", "dns.read", "dns.write"]);
    if (missing.length) return c.json({ error: "cloudflare_permissions_missing", missingScopes: missing }, 409);
    const zone = await findCloudflareZone(connection.tokens.accessToken, domain.domain);
    if (!zone) return c.json({ error: "matching_active_cloudflare_zone_required" }, 409);
    const recordName = `_workemail-verification.${domain.domain}`;
    const query = new URLSearchParams({ type: "TXT", name: recordName, per_page: "100", page: "1" });
    let records = await cloudflareApi<CloudflareDnsRecord[]>(connection.tokens.accessToken,
      `/zones/${encodeURIComponent(zone.id)}/dns_records?${query}`);
    const expectedValue = `workemail-verification=${domain.verificationToken}`;
    let createdChallenge = false;
    if (!records.some(record => record.type?.toUpperCase() === "TXT" && record.name?.toLowerCase().replace(/\.$/, "") === recordName && record.content?.trim().replace(/^"|"$/g, "") === expectedValue)) {
      await cloudflareApiRequest(connection.tokens.accessToken, `/zones/${encodeURIComponent(zone.id)}/dns_records`, {
        method: "POST", body: { type: "TXT", name: recordName, content: expectedValue, ttl: 1, comment: "WorkEmail domain ownership verification" },
      });
      createdChallenge = true;
      records = await cloudflareApi<CloudflareDnsRecord[]>(connection.tokens.accessToken,
        `/zones/${encodeURIComponent(zone.id)}/dns_records?${query}`);
    }
    const verified = records.some(record => record.type?.toUpperCase() === "TXT" && record.name?.toLowerCase().replace(/\.$/, "") === recordName && record.content?.trim().replace(/^"|"$/g, "") === expectedValue);
    if (!verified) return c.json({ error: "cloudflare_challenge_record_not_visible" }, 502);
    const now = Date.now();
    await c.env.DB.prepare(`UPDATE organization_domains SET verified_at = COALESCE(verified_at, ?), last_checked_at = ?
      WHERE organization_id = ? AND id = ?`).bind(now, now, body.organizationId, body.domainId).run();
    return c.json({ domain: domain.domain, verified: true, verificationRecordCreated: createdChallenge });
  } catch (error) {
    return error instanceof Error && error.message === "Cloudflare API request failed"
      ? c.json({ error: "cloudflare_operation_denied" }, 403)
      : c.json({ error: "cloudflare_domain_verification_failed" }, 502);
  }
});

app.post("/api/setup/cloudflare/preview", async c => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  let body: { organizationId?: unknown; domainId?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid_json" }, 400); }
  if (typeof body.organizationId !== "string" || typeof body.domainId !== "string") return c.json({ error: "organization_and_domain_required" }, 400);
  if (!await canManageOrganization(c.env.DB, body.organizationId, identity.issuer, identity.sub)) return c.json({ error: "admin_access_required" }, 403);
  const domain = await c.env.DB.prepare(`SELECT domain FROM organization_domains WHERE organization_id = ? AND id = ? AND verified_at IS NOT NULL`)
    .bind(body.organizationId, body.domainId).first<{ domain: string }>();
  if (!domain) return c.json({ error: "verified_domain_required" }, 409);
  try {
    const connection = await cloudflareConnection(c.env.DB, c.env, body.organizationId);
    if (!connection) return c.json({ error: "cloudflare_account_not_connected" }, 409);
    const missingReadScopes = missingCloudflareScopes(connection.grantedScopes, ["zone.read", "zone-settings.read", "dns.read"]);
    if (missingReadScopes.length) return c.json({ error: "cloudflare_permissions_missing", missingScopes: missingReadScopes }, 409);
    const zone = await findCloudflareZone(connection.tokens.accessToken, domain.domain);
    if (!zone) return c.json({ error: "matching_active_cloudflare_zone_required" }, 409);

    const required = await cloudflareApi<CloudflareDnsRecord[]>(connection.tokens.accessToken, `/zones/${encodeURIComponent(zone.id)}/email/routing/dns`);
    const existing = await getCloudflareMailRecords(connection.tokens.accessToken, zone.id, domain.domain, required);
    const plan = routingDnsPlan(domain.domain, required, existing);
    const missingScopes = missingCloudflareScopes(connection.grantedScopes, CLOUDFLARE_ROUTING_SCOPES);
    const workerReady = c.env.INBOUND_EMAIL_WORKER_READY === "true" && Boolean(c.env.INBOUND_EMAIL_WORKER_NAME?.trim());
    const mailboxCount = await c.env.DB.prepare(`SELECT count(*) AS count FROM mailboxes
      WHERE organization_id = ? AND lower(substr(address, instr(address, '@') + 1)) = ?`)
      .bind(body.organizationId, domain.domain).first<{ count: number }>();
    const settings = await cloudflareApi<{ enabled?: boolean; status?: string }>(connection.tokens.accessToken, `/zones/${encodeURIComponent(zone.id)}/email/routing`);
    return c.json({ domain: domain.domain, zone: { id: zone.id, name: zone.name }, routingEnabled: settings.enabled === true,
      workerReady, mailboxCount: mailboxCount?.count ?? 0, missingScopes,
      changesPermitted: plan.canEnable && !missingScopes.length && workerReady && (mailboxCount?.count ?? 0) > 0, plan });
  } catch (error) {
    return error instanceof Error && error.message === "Cloudflare API request failed"
      ? c.json({ error: "cloudflare_operation_denied" }, 403)
      : c.json({ error: "cloudflare_preview_unavailable" }, 502);
  }
});

app.post("/api/setup/cloudflare/onboard", async c => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  if (!sameOriginRequest(c.req.raw)) return c.json({ error: "same_origin_required" }, 403);
  let body: { organizationId?: unknown; domainId?: unknown; confirmDomain?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid_json" }, 400); }
  if (typeof body.organizationId !== "string" || typeof body.domainId !== "string" || typeof body.confirmDomain !== "string") {
    return c.json({ error: "organization_domain_confirmation_required" }, 400);
  }
  if (!await canManageOrganization(c.env.DB, body.organizationId, identity.issuer, identity.sub)) return c.json({ error: "admin_access_required" }, 403);
  const domain = await c.env.DB.prepare(`SELECT domain FROM organization_domains
    WHERE organization_id = ? AND id = ? AND verified_at IS NOT NULL`)
    .bind(body.organizationId, body.domainId).first<{ domain: string }>();
  if (!domain) return c.json({ error: "verified_domain_required" }, 409);
  if (body.confirmDomain.trim().toLowerCase() !== domain.domain) return c.json({ error: "domain_confirmation_mismatch" }, 400);
  const workerName = c.env.INBOUND_EMAIL_WORKER_NAME?.trim();
  if (c.env.INBOUND_EMAIL_WORKER_READY !== "true" || !workerName) return c.json({ error: "inbound_worker_not_ready" }, 409);
  try {
    const connection = await cloudflareConnection(c.env.DB, c.env, body.organizationId);
    if (!connection) return c.json({ error: "cloudflare_account_not_connected" }, 409);
    const missing = missingCloudflareScopes(connection.grantedScopes, CLOUDFLARE_ROUTING_SCOPES);
    if (missing.length) return c.json({ error: "cloudflare_permissions_missing", missingScopes: missing }, 409);
    const zone = await findCloudflareZone(connection.tokens.accessToken, domain.domain);
    if (!zone) return c.json({ error: "matching_active_cloudflare_zone_required" }, 409);

    const required = await cloudflareApi<CloudflareDnsRecord[]>(connection.tokens.accessToken, `/zones/${encodeURIComponent(zone.id)}/email/routing/dns`);
    const beforeRecords = await getCloudflareMailRecords(connection.tokens.accessToken, zone.id, domain.domain, required);
    const plan = routingDnsPlan(domain.domain, required, beforeRecords);
    if (!plan.canEnable) return c.json({ error: "dns_conflicts_require_review", plan }, 409);

    const mailboxRows = await c.env.DB.prepare(`SELECT id, address FROM mailboxes
      WHERE organization_id = ? AND lower(substr(address, instr(address, '@') + 1)) = ? ORDER BY address`)
      .bind(body.organizationId, domain.domain).all<{ id: string; address: string }>();
    const mailboxes = mailboxRows.results ?? [];
    if (!mailboxes.length) return c.json({ error: "configured_mailbox_required" }, 409);

    const routingPath = `/zones/${encodeURIComponent(zone.id)}/email/routing`;
    const rulesPath = `${routingPath}/rules`;
    let existingRules = await cloudflareApi<CloudflareRoutingRule[]>(connection.tokens.accessToken, rulesPath);
    const catchAll = existingRules.some(rule => rule.enabled !== false && rule.matchers?.some(matcher => matcher.type === "all"));
    if (catchAll) return c.json({ error: "existing_catch_all_rule_requires_review" }, 409);
    for (const mailbox of mailboxes) {
      const existingRule = cloudflareRuleForAddress(existingRules, mailbox.address);
      if (existingRule) {
        const routesToWorker = existingRule.enabled !== false && existingRule.actions?.some(action =>
          action.type === "worker" && action.value?.includes(workerName));
        if (!routesToWorker) return c.json({ error: "existing_mailbox_route_requires_review" }, 409);
        continue;
      }
      const created = await cloudflareApiRequest<CloudflareRoutingRule>(connection.tokens.accessToken, rulesPath, {
        method: "POST", body: {
          name: `WorkEmail ${mailbox.id}`, enabled: true,
          matchers: [{ type: "literal", field: "to", value: mailbox.address }],
          actions: [{ type: "worker", value: [workerName] }],
        },
      });
      existingRules = [...existingRules, created];
    }

    const settings = await cloudflareApi<{ enabled?: boolean }>(connection.tokens.accessToken, routingPath);
    if (!settings.enabled) {
      await cloudflareApiRequest(connection.tokens.accessToken, `${routingPath}/dns`, {
        method: "POST", body: { name: domain.domain },
      });
    }
    const currentRecords = await getCloudflareMailRecords(connection.tokens.accessToken, zone.id, domain.domain, required);
    const finalPlan = routingDnsPlan(domain.domain, required, currentRecords);
    const verifiedSettings = await cloudflareApi<{ enabled?: boolean; status?: string }>(connection.tokens.accessToken, routingPath);
    return c.json({ domain: domain.domain, enabled: verifiedSettings.enabled === true,
      status: verifiedSettings.status ?? "unknown", mailboxRules: mailboxes.length,
      dnsReady: finalPlan.missing.length === 0 && finalPlan.conflicts.length === 0, plan: finalPlan });
  } catch (error) {
    return error instanceof Error && error.message === "Cloudflare API request failed"
      ? c.json({ error: "cloudflare_operation_denied" }, 403)
      : c.json({ error: "cloudflare_onboarding_failed" }, 502);
  }
});

app.post("/api/setup/cloudflare/disconnect", async c => {
  c.header("Cache-Control", "no-store");
  let identity;
  try { identity = await identityFor(c); } catch { identity = null; }
  if (!identity) return c.json({ error: "authentication_required" }, 401);
  let body: { organizationId?: unknown };
  try { body = await c.req.json(); } catch { return c.json({ error: "invalid_json" }, 400); }
  if (typeof body.organizationId !== "string" || !await canManageOrganization(c.env.DB, body.organizationId, identity.issuer, identity.sub)) {
    return c.json({ error: "admin_access_required" }, 403);
  }
  const stored = await c.env.DB.prepare("SELECT encrypted_tokens AS encryptedTokens FROM cloudflare_connections WHERE organization_id = ?")
    .bind(body.organizationId).first<{ encryptedTokens: string }>();
  if (!stored) return c.json({ disconnected: true });
  let revoked = true;
  try {
    const tokens = await decryptCloudflareTokens(c.env, stored.encryptedTokens, body.organizationId);
    if (tokens.refreshToken) await revokeCloudflareToken(c.env, tokens.refreshToken);
    await revokeCloudflareToken(c.env, tokens.accessToken);
  } catch { revoked = false; }
  await c.env.DB.prepare("DELETE FROM cloudflare_connections WHERE organization_id = ?").bind(body.organizationId).run();
  return c.json({ disconnected: true, providerRevoked: revoked }, revoked ? 200 : 502);
});

app.get("/api/health", async (c) => {
  c.header("Cache-Control", "no-store");
  try {
    if (deploymentMode(c.env) !== "cloudflare") {
      return c.json({ status: "unsupported-mode" }, 503);
    }
    await checkWorkspace(c.env.DB);
    await c.env.MAIL.head("health/probe");
    return c.json({ status: "ready", mode: "cloudflare" });
  } catch {
    return c.json({ status: "unavailable" }, 503);
  }
});

export default app;
