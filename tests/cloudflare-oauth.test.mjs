import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cloudflareApi, cloudflareApiRequest, cloudflareAuthorizationUrl, cloudflareScopes, missingCloudflareScopes, decryptCloudflareTokens, encryptCloudflareTokens,
  exchangeCloudflareCode, refreshCloudflareToken, revokeCloudflareToken,
} from "../packages/core/cloudflare-oauth.ts";

const env = {
  CLOUDFLARE_OAUTH_CLIENT_ID: "client-id",
  CLOUDFLARE_OAUTH_CLIENT_SECRET: "client-secret",
  CLOUDFLARE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  CLOUDFLARE_OAUTH_SCOPES: "zone.read zone-settings.read dns.read",
  APP_ORIGIN: "https://workemail.test",
};

test("Cloudflare authorization URL has fixed endpoints, exact callback and configured scopes", () => {
  const url = new URL(cloudflareAuthorizationUrl(env, "random-state"));
  assert.equal(url.origin, "https://dash.cloudflare.com");
  assert.equal(url.pathname, "/oauth2/auth");
  assert.equal(url.searchParams.get("redirect_uri"), "https://workemail.test/api/setup/cloudflare/callback");
  assert.equal(url.searchParams.get("scope"), "zone.read zone-settings.read dns.read");
  assert.equal(url.searchParams.get("state"), "random-state");
  assert.deepEqual(cloudflareScopes({ ...env, CLOUDFLARE_OAUTH_SCOPES: "zone.read dns.write" }), ["zone.read", "dns.write"]);
  assert.throws(() => cloudflareScopes({ ...env, CLOUDFLARE_OAUTH_SCOPES: "zone.read workers.write" }), /unsupported scope/);
  assert.deepEqual(missingCloudflareScopes("zone.read dns.read", ["zone.read", "dns.write"]), ["dns.write"]);
  assert.throws(() => cloudflareAuthorizationUrl({ ...env, APP_ORIGIN: "https://evil.test/path" }, "s"));
});

test("Cloudflare tokens are authenticated ciphertext bound to one organization", async () => {
  const tokens = { accessToken: "access-secret", refreshToken: "refresh-secret", expiresAt: 1_900_000_000_000 };
  const encrypted = await encryptCloudflareTokens(env, tokens, "org-a");
  assert.ok(!encrypted.includes(tokens.accessToken));
  assert.deepEqual(await decryptCloudflareTokens(env, encrypted, "org-a"), tokens);
  await assert.rejects(decryptCloudflareTokens(env, encrypted, "org-b"));
  await assert.rejects(encryptCloudflareTokens({ ...env, CLOUDFLARE_TOKEN_ENCRYPTION_KEY: "AA==" }, tokens, "org-a"), /32 bytes/);
});

test("OAuth code exchange, refresh and revoke stay server-side and validate responses", async () => {
  const calls = [];
  const fetcher = async (input, init = {}) => {
    calls.push({ url: String(input), init });
    if (String(input).endsWith("/revoke")) return new Response(null, { status: 200 });
    const body = init.body.toString();
    return Response.json({ access_token: body.includes("authorization_code") ? "access" : "refreshed",
      refresh_token: "refresh", expires_in: 3600, scope: "zone.read zone-settings.read dns.read" });
  };
  const grant = await exchangeCloudflareCode(env, "one-time-code", fetcher);
  assert.equal(grant.accessToken, "access");
  assert.equal(grant.refreshToken, "refresh");
  assert.match(calls[0].init.headers.Authorization, /^Basic /);
  assert.ok(!calls[0].url.includes("one-time-code"));
  const refreshed = await refreshCloudflareToken(env, "refresh", fetcher);
  assert.equal(refreshed.accessToken, "refreshed");
  await revokeCloudflareToken(env, "refresh", fetcher);
  await assert.rejects(exchangeCloudflareCode(env, "code", async () => Response.json({ access_token: "x", expires_in: 5, scope: "zone.read" })), /missing required read scopes/);
});

test("Cloudflare API helper fixes the host and returns no provider error detail", async () => {
  const result = await cloudflareApi("secret", "/zones?name=example.test", async (url, init) => {
    assert.equal(new URL(url).origin, "https://api.cloudflare.com");
    assert.equal(init.headers.Authorization, "Bearer secret");
    return Response.json({ success: true, result: [{ id: "zone", name: "example.test" }] });
  });
  assert.deepEqual(result, [{ id: "zone", name: "example.test" }]);
  await assert.rejects(cloudflareApi("secret", "//evil.test"));
  await assert.rejects(cloudflareApi("secret", "/zones", async () => Response.json({ success: false, errors: [{ message: "sensitive" }] }, { status: 403 })), /Cloudflare API request failed/);
  let writeRequest;
  await cloudflareApiRequest("secret", "/zones/zone-1/email/routing/dns", { method: "POST", body: { name: "example.test" } }, async (url, init) => {
    writeRequest = { url, init };
    return Response.json({ success: true, result: { enabled: true } });
  });
  assert.equal(writeRequest.init.method, "POST");
  assert.equal(writeRequest.init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(writeRequest.init.body), { name: "example.test" });
});
