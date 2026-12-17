import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectDomainDns, normalizeDomain } from "../packages/core/domain-setup.ts";

test("normalizes internationalized domains and rejects URLs, IP addresses and malformed labels", () => {
  assert.equal(normalizeDomain("  Exämple.COM. "), "xn--exmple-cua.com");
  assert.throws(() => normalizeDomain("https://example.com/path"), /domain name only/);
  assert.throws(() => normalizeDomain("127.0.0.1"), /IP address/);
  assert.throws(() => normalizeDomain("-bad.example.com"), /valid fully qualified/);
  assert.throws(() => normalizeDomain("example.com:443"), /domain name only/);
});

test("DNS inventory confirms ownership and reports Cloudflare inbound records without changing DNS", async () => {
  const calls = [];
  const fetcher = async input => {
    const url = new URL(input);
    calls.push([url.searchParams.get("name"), url.searchParams.get("type")]);
    const name = url.searchParams.get("name");
    const type = url.searchParams.get("type");
    const data = name === "example.test" && type === "MX" ? ["10 route1.mx.cloudflare.net"]
      : name === "example.test" && type === "TXT" ? ["workemail-verification=secret", "v=spf1 include:_spf.mx.cloudflare.net ~all"]
      : name === "_dmarc.example.test" ? ["v=DMARC1; p=none; rua=mailto:dmarc@example.test"] : [];
    return Response.json({ Status: 0, Answer: data.map(value => ({ type: type === "MX" ? 15 : 16, data: type === "TXT" ? `"${value}"` : value })) });
  };
  const result = await inspectDomainDns("Example.test", "secret", fetcher);
  assert.deepEqual(result, {
    ownershipVerified: true,
    mx: ["10 route1.mx.cloudflare.net"], mxStatus: "cloudflare",
    spf: ["v=spf1 include:_spf.mx.cloudflare.net ~all"], spfStatus: "cloudflare",
    dmarc: ["v=DMARC1; p=none; rua=mailto:dmarc@example.test"], dmarcPolicy: "none",
    dmarcStatus: "present", dkimStatus: "provider_required",
  });
  assert.equal(calls.length, 3);
});

test("DNS inventory leaves ownership pending and flags existing provider conflicts", async () => {
  const fetcher = async input => {
    const url = new URL(input);
    const name = url.searchParams.get("name");
    const type = url.searchParams.get("type");
    const data = name === "example.test" && type === "MX" ? ["10 mx.google.com"]
      : name === "example.test" && type === "TXT" ? ["v=spf1 include:mail.example.net ~all", "v=spf1 include:other.example.net ~all"]
      : name === "_dmarc.example.test" ? ["not-a-dmarc-record"] : [];
    return Response.json({ Status: data.length ? 0 : 3, Answer: data.map(value => ({ type: type === "MX" ? 15 : 16, data: `"${value}"` })) });
  };
  const result = await inspectDomainDns("example.test", "expected", fetcher);
  assert.equal(result.ownershipVerified, false);
  assert.equal(result.mxStatus, "conflict");
  assert.equal(result.spfStatus, "existing");
  assert.equal(result.dmarcStatus, "invalid");
  assert.equal(result.dkimStatus, "provider_required");
});

test("DNS inventory flags multiple DMARC records for review", async () => {
  const fetcher = async input => {
    const url = new URL(input);
    const name = url.searchParams.get("name");
    const type = url.searchParams.get("type");
    const data = name === "_dmarc.example.test"
      ? ["v=DMARC1; p=none", "v=DMARC1; p=reject"] : [];
    return Response.json({ Status: data.length ? 0 : 3, Answer: data.map(value => ({ type: type === "MX" ? 15 : 16, data: `"${value}"` })) });
  };
  const result = await inspectDomainDns("example.test", "token", fetcher);
  assert.equal(result.dmarcStatus, "invalid");
  assert.deepEqual(result.dmarc, ["v=DMARC1; p=none", "v=DMARC1; p=reject"]);
});

test("DNS inventory fails closed when the resolver fails", async () => {
  await assert.rejects(inspectDomainDns("example.test", "token", async () => new Response("", { status: 503 })), /DNS lookup for MX failed/);
});
