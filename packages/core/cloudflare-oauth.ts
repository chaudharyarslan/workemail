export type CloudflareOAuthEnv = {
  CLOUDFLARE_OAUTH_CLIENT_ID?: string;
  CLOUDFLARE_OAUTH_CLIENT_SECRET?: string;
  CLOUDFLARE_OAUTH_SCOPES?: string;
  CLOUDFLARE_TOKEN_ENCRYPTION_KEY?: string;
  APP_ORIGIN?: string;
};

export type CloudflareTokens = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
};

const CF_OAUTH = "https://dash.cloudflare.com/oauth2";
const CF_API = "https://api.cloudflare.com/client/v4";
const DEFAULT_SCOPES = [
  "zone.read", "zone-settings.read", "zone-settings.write", "dns.read", "dns.write",
  "email-routing-rules.read", "email-routing-rules.write",
];
const SUPPORTED_SCOPES = new Set(DEFAULT_SCOPES);

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64(value: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error("Invalid token encryption key encoding");
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

export async function sha256Hex(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function cloudflareScopes(env: CloudflareOAuthEnv) {
  const scopes = (env.CLOUDFLARE_OAUTH_SCOPES || DEFAULT_SCOPES.join(" ")).trim().split(/[\s,]+/).filter(Boolean);
  if (!scopes.length || scopes.length > 12 || scopes.some(scope => !SUPPORTED_SCOPES.has(scope))) {
    throw new Error("Cloudflare OAuth contains an unsupported scope ID");
  }
  return [...new Set(scopes)];
}

export function missingCloudflareScopes(grantedScopes: string, requiredScopes: string[]) {
  const granted = new Set(grantedScopes.split(/[\s,]+/).filter(Boolean));
  return requiredScopes.filter(scope => !granted.has(scope));
}

export function cloudflareRedirectUri(env: CloudflareOAuthEnv) {
  if (!env.APP_ORIGIN) throw new Error("APP_ORIGIN is not configured");
  const origin = new URL(env.APP_ORIGIN);
  if (origin.protocol !== "https:" && origin.hostname !== "localhost") throw new Error("APP_ORIGIN must use HTTPS");
  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("APP_ORIGIN must be an origin only");
  }
  return `${origin.origin}/api/setup/cloudflare/callback`;
}

export function cloudflareAuthorizationUrl(env: CloudflareOAuthEnv, state: string) {
  if (!env.CLOUDFLARE_OAUTH_CLIENT_ID) throw new Error("Cloudflare OAuth client is not configured");
  const url = new URL(`${CF_OAUTH}/auth`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", env.CLOUDFLARE_OAUTH_CLIENT_ID);
  url.searchParams.set("redirect_uri", cloudflareRedirectUri(env));
  url.searchParams.set("scope", cloudflareScopes(env).join(" "));
  url.searchParams.set("state", state);
  return url.toString();
}

async function oauthRequest(env: CloudflareOAuthEnv, form: URLSearchParams, fetcher: typeof fetch) {
  if (!env.CLOUDFLARE_OAUTH_CLIENT_ID || !env.CLOUDFLARE_OAUTH_CLIENT_SECRET) {
    throw new Error("Cloudflare OAuth client is not configured");
  }
  const credentials = btoa(`${env.CLOUDFLARE_OAUTH_CLIENT_ID}:${env.CLOUDFLARE_OAUTH_CLIENT_SECRET}`);
  const response = await fetcher(`${CF_OAUTH}/token`, {
    method: "POST", headers: { Authorization: `Basic ${credentials}`, "Content-Type": "application/x-www-form-urlencoded" }, body: form,
  });
  const result = await response.json() as Record<string, unknown>;
  if (!response.ok || typeof result.access_token !== "string" || typeof result.expires_in !== "number") {
    throw new Error("Cloudflare OAuth token request failed");
  }
  return {
    accessToken: result.access_token,
    refreshToken: typeof result.refresh_token === "string" ? result.refresh_token : null,
    expiresAt: Date.now() + result.expires_in * 1000,
    scope: typeof result.scope === "string" ? result.scope : "",
  };
}

export async function exchangeCloudflareCode(env: CloudflareOAuthEnv, code: string, fetcher: typeof fetch = fetch) {
  const form = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: cloudflareRedirectUri(env) });
  const result = await oauthRequest(env, form, fetcher);
  if (result.scope) {
    const granted = new Set(result.scope.split(/\s+/));
    if (cloudflareScopes(env).some(scope => !granted.has(scope))) throw new Error("Cloudflare OAuth grant is missing required read scopes");
  }
  return { accessToken: result.accessToken, refreshToken: result.refreshToken, expiresAt: result.expiresAt, scope: result.scope };
}

export async function refreshCloudflareToken(env: CloudflareOAuthEnv, refreshToken: string, fetcher: typeof fetch = fetch) {
  const form = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken });
  return oauthRequest(env, form, fetcher);
}

export async function revokeCloudflareToken(env: CloudflareOAuthEnv, token: string, fetcher: typeof fetch = fetch) {
  if (!env.CLOUDFLARE_OAUTH_CLIENT_ID || !env.CLOUDFLARE_OAUTH_CLIENT_SECRET) throw new Error("Cloudflare OAuth client is not configured");
  const credentials = btoa(`${env.CLOUDFLARE_OAUTH_CLIENT_ID}:${env.CLOUDFLARE_OAUTH_CLIENT_SECRET}`);
  const response = await fetcher(`${CF_OAUTH}/revoke`, {
    method: "POST", headers: { Authorization: `Basic ${credentials}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
  });
  if (!response.ok) throw new Error("Cloudflare OAuth token revocation failed");
}

async function encryptionKey(env: CloudflareOAuthEnv) {
  if (!env.CLOUDFLARE_TOKEN_ENCRYPTION_KEY) throw new Error("Cloudflare token encryption key is not configured");
  const raw = decodeBase64(env.CLOUDFLARE_TOKEN_ENCRYPTION_KEY);
  if (raw.length !== 32) throw new Error("Cloudflare token encryption key must decode to 32 bytes");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptCloudflareTokens(env: CloudflareOAuthEnv, tokens: CloudflareTokens, organizationId: string) {
  const key = await encryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(`workemail-cloudflare-oauth:${organizationId}`);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key,
    new TextEncoder().encode(JSON.stringify(tokens)));
  return `${base64Url(iv)}.${base64Url(new Uint8Array(encrypted))}`;
}

function decodeBase64Url(value: string) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)), char => char.charCodeAt(0));
}

export async function decryptCloudflareTokens(env: CloudflareOAuthEnv, ciphertext: string, organizationId: string): Promise<CloudflareTokens> {
  const [ivText, dataText, extra] = ciphertext.split(".");
  if (!ivText || !dataText || extra) throw new Error("Stored Cloudflare token is invalid");
  const key = await encryptionKey(env);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decodeBase64Url(ivText),
    additionalData: new TextEncoder().encode(`workemail-cloudflare-oauth:${organizationId}`) }, key, decodeBase64Url(dataText));
  const result = JSON.parse(new TextDecoder().decode(plaintext)) as CloudflareTokens;
  if (!result.accessToken || !Number.isFinite(result.expiresAt)) throw new Error("Stored Cloudflare token is invalid");
  return result;
}

export type CloudflareZone = { id: string; name: string; status?: string; type?: string };
export type CloudflareDnsRecord = { id?: string; type?: string; name?: string; content?: string; priority?: number; ttl?: number };
type CloudflareEnvelope<T> = { success?: boolean; result?: T; errors?: Array<{ message?: string }> };

export async function cloudflareApiRequest<T>(token: string, path: string, init: {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
} = {}, fetcher: typeof fetch = fetch): Promise<T> {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("..")) throw new Error("Invalid Cloudflare API path");
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetcher(`${CF_API}${path}`, {
    method: init.method ?? "GET", headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const body = await response.json() as CloudflareEnvelope<T>;
  if (!response.ok || body.success !== true || body.result === undefined) throw new Error("Cloudflare API request failed");
  return body.result;
}

export async function cloudflareApi<T>(token: string, path: string, fetcher: typeof fetch = fetch): Promise<T> {
  return cloudflareApiRequest<T>(token, path, {}, fetcher);
}

export function newOAuthState() {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}
