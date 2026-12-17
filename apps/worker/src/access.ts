export type AccessEnv = {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
};

export type AccessIdentity = {
  issuer: string;
  sub: string;
  email: string | null;
  name: string | null;
};

export type AccessContext = {
  getIdentity(): Promise<Record<string, unknown> | undefined>;
};

type AccessJwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
type AccessJwks = { keys?: AccessJwk[] };
type AccessClaims = {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nbf?: unknown;
  sub?: unknown;
  type?: unknown;
  email?: unknown;
  name?: unknown;
};

function decodeBase64Url(segment: string) {
  if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment)) throw new Error("Malformed JWT segment");
  const base64 = segment.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - segment.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function decodeJson<T>(segment: string): T {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(segment))) as T;
}

function allowedTeamDomain(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" ||
    url.search || url.hash || !/^[a-z0-9-]+\.cloudflareaccess\.com$/i.test(url.hostname)) {
    throw new Error("Invalid Access team domain");
  }
  return url.origin;
}

export function createAccessTokenVerifier(fetcher: typeof fetch = fetch, now: () => number = Date.now) {
  let cache: { domain: string; expiresAt: number; keys: AccessJwk[] } | undefined;
  let pending: { domain: string; promise: Promise<AccessJwk[]> } | undefined;

  async function loadKeys(domain: string, refresh = false): Promise<AccessJwk[]> {
    if (!refresh && cache?.domain === domain && cache.expiresAt > now()) return cache.keys;
    if (!refresh && pending?.domain === domain) return pending.promise;
    const promise = (async () => {
      const response = await fetcher(`${domain}/cdn-cgi/access/certs`, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("Unable to load Access signing keys");
      const body = await response.json() as AccessJwks;
      if (!Array.isArray(body.keys) || body.keys.length === 0) throw new Error("Access returned no signing keys");
      cache = { domain, expiresAt: now() + 5 * 60 * 1000, keys: body.keys };
      return body.keys;
    })();
    pending = { domain, promise };
    try {
      return await promise;
    } finally {
      if (pending?.promise === promise) pending = undefined;
    }
  }

  return async function verify(token: string, teamDomain: string, audience: string): Promise<AccessIdentity> {
    if (token.length > 16_384) throw new Error("Access token is too large");
    const domain = allowedTeamDomain(teamDomain);
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("Malformed Access token");
    const header = decodeJson<{ alg?: unknown; kid?: unknown; crit?: unknown }>(parts[0]);
    const claims = decodeJson<AccessClaims>(parts[1]);
    if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid || header.crit !== undefined) {
      throw new Error("Unsupported Access token algorithm");
    }

    let keys = await loadKeys(domain);
    let jwk = keys.find(key => key.kid === header.kid && key.kty === "RSA" && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig"));
    if (!jwk) {
      keys = await loadKeys(domain, true);
      jwk = keys.find(key => key.kid === header.kid && key.kty === "RSA" && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig"));
    }
    if (!jwk) throw new Error("Unknown Access signing key");

    const key = await crypto.subtle.importKey("jwk", jwk, {
      name: "RSASSA-PKCS1-v1_5", hash: "SHA-256",
    }, false, ["verify"]);
    const validSignature = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, decodeBase64Url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!validSignature) throw new Error("Invalid Access token signature");

    const currentTime = Math.floor(now() / 1000);
    const audiences = typeof claims.aud === "string" ? [claims.aud] : claims.aud;
    if (claims.iss !== domain || !Array.isArray(audiences) || !audiences.includes(audience) ||
      claims.type !== "app" || typeof claims.sub !== "string" || claims.sub.length === 0 ||
      typeof claims.exp !== "number" || claims.exp <= currentTime ||
      (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > currentTime))) {
      throw new Error("Invalid Access token claims");
    }
    return {
      issuer: domain,
      sub: claims.sub,
      email: typeof claims.email === "string" ? claims.email : null,
      name: typeof claims.name === "string" ? claims.name : null,
    };
  };
}

const verifyAccessToken = createAccessTokenVerifier();

export async function getAccessIdentity(
  request: Request,
  context: AccessContext | undefined,
  env: AccessEnv,
): Promise<AccessIdentity | null> {
  if (context) {
    const identity = await context.getIdentity();
    const subject = typeof identity?.sub === "string" ? identity.sub : identity?.user_uuid;
    if (!identity || typeof subject !== "string" || subject.length === 0 || !env.ACCESS_TEAM_DOMAIN) return null;
    let issuer: string;
    try { issuer = allowedTeamDomain(env.ACCESS_TEAM_DOMAIN); } catch { return null; }
    return {
      issuer,
      sub: subject,
      email: typeof identity.email === "string" ? identity.email : null,
      name: typeof identity.name === "string" ? identity.name : null,
    };
  }

  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  return verifyAccessToken(token, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD);
}
