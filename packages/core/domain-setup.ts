export type DnsAnswer = { name?: string; type?: number; data?: string };
type DnsResponse = { Status?: number; Answer?: DnsAnswer[] };

export type DomainDnsSnapshot = {
  ownershipVerified: boolean;
  mx: string[];
  mxStatus: "missing" | "cloudflare" | "conflict";
  spf: string[];
  spfStatus: "missing" | "cloudflare" | "existing";
  dmarc: string[];
  dmarcPolicy: string | null;
  dmarcStatus: "missing" | "present" | "invalid";
  dkimStatus: "provider_required";
};

export function normalizeDomain(input: string) {
  const value = input.trim();
  if (!value || value.length > 255 || /[\s/@:?#\\]/.test(value) || value.includes("*")) {
    throw new Error("Enter a domain name only, without a URL, wildcard, path or port.");
  }
  const candidate = value.replace(/\.$/, "");
  let hostname: string;
  try { hostname = new URL(`https://${candidate}`).hostname.toLowerCase(); }
  catch { throw new Error("Enter a valid domain name."); }
  if (hostname.length > 253 || hostname.split(".").length < 2 ||
    hostname.split(".").some(label => !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) {
    throw new Error("Enter a valid fully qualified domain name, not an IP address.");
  }
  return hostname;
}

function txtValue(data: string) {
  const chunks = [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)];
  if (!chunks.length) return data.trim().replace(/^"|"$/g, "");
  return chunks.map(([, chunk]) => chunk.replace(/\\(["\\])/g, "$1")).join("");
}

async function lookup(domain: string, type: "MX" | "TXT", fetcher: typeof fetch): Promise<string[]> {
  const url = new URL("https://cloudflare-dns.com/dns-query");
  url.searchParams.set("name", domain);
  url.searchParams.set("type", type);
  const response = await fetcher(url, { headers: { Accept: "application/dns-json" } });
  if (!response.ok) throw new Error(`DNS lookup for ${type} failed (${response.status}).`);
  const body = await response.json() as DnsResponse;
  if (body.Status !== 0 && body.Status !== 3) throw new Error(`DNS lookup for ${type} returned status ${body.Status}.`);
  const answers = Array.isArray(body.Answer) ? body.Answer : [];
  return answers.filter(answer => answer.type === (type === "MX" ? 15 : 16) && typeof answer.data === "string")
    .map(answer => type === "TXT" ? txtValue(answer.data!) : answer.data!.trim());
}

export async function inspectDomainDns(
  domainInput: string,
  verificationToken: string,
  fetcher: typeof fetch = fetch,
): Promise<DomainDnsSnapshot> {
  const domain = normalizeDomain(domainInput);
  const [mx, rootTxt, dmarc] = await Promise.all([
    lookup(domain, "MX", fetcher),
    lookup(domain, "TXT", fetcher),
    lookup(`_dmarc.${domain}`, "TXT", fetcher),
  ]);
  const normalizedMx = mx.map(value => value.toLowerCase());
  const mxStatus = !mx.length ? "missing" : normalizedMx.every(value =>
    /\s[a-z0-9.-]+\.mx\.cloudflare\.net\.?$/.test(value)) ? "cloudflare" : "conflict";
  const spf = rootTxt.filter(value => /^v=spf1(?:\s|$)/i.test(value));
  const spfStatus = !spf.length ? "missing" : spf.length === 1 && /\binclude:_spf\.mx\.cloudflare\.net\b/i.test(spf[0])
    ? "cloudflare" : "existing";
  const validDmarc = dmarc.filter(value => /^v=DMARC1(?:;|\s|$)/i.test(value));
  const dmarcStatus = !dmarc.length ? "missing" : dmarc.length === 1 && validDmarc.length === 1 ? "present" : "invalid";
  const policy = validDmarc.length === 1 ? validDmarc[0].match(/(?:^|;)\s*p\s*=\s*(none|quarantine|reject)(?:;|$)/i)?.[1]?.toLowerCase() ?? null : null;
  return {
    ownershipVerified: rootTxt.includes(`workemail-verification=${verificationToken}`),
    mx, mxStatus, spf, spfStatus, dmarc: validDmarc, dmarcPolicy: policy, dmarcStatus,
    dkimStatus: "provider_required",
  };
}
