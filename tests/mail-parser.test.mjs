import assert from "node:assert/strict";
import test from "node:test";

const { parseInboundMime } = await import("../apps/mail-worker/src/mime.ts");

const encoder = new TextEncoder();
const sample = (messageId = "<one@example.test>", body = "Hello") => encoder.encode(
  `From: sender@example.test\r\nTo: inbox@example.test\r\nMessage-ID: ${messageId}\r\nSubject: Hello\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`,
);

test("MIME parser extracts routing metadata and fingerprints canonical content", async () => {
  const parsed = await parseInboundMime(sample(), "Inbox@Example.Test");
  assert.equal(parsed.from, "sender@example.test");
  assert.equal(parsed.subject, "Hello");
  assert.equal(parsed.messageId, "<one@example.test>");
  assert.equal(parsed.attachments.length, 0);
  assert.match(parsed.fingerprint, /^[0-9a-f]{64}$/);
});

test("canonical fingerprint scopes the recipient and includes content alongside Message-ID", async () => {
  const original = await parseInboundMime(sample(), "inbox@example.test");
  const sameContent = await parseInboundMime(sample().slice(), "INBOX@example.test");
  const differentContent = await parseInboundMime(sample("<one@example.test>", "Changed"), "inbox@example.test");
  const differentRecipient = await parseInboundMime(sample(), "other@example.test");
  assert.equal(original.fingerprint, sameContent.fingerprint);
  assert.notEqual(original.fingerprint, differentContent.fingerprint);
  assert.notEqual(original.fingerprint, differentRecipient.fingerprint);
});

test("MIME parser extracts decoded attachments for scanning", async () => {
  const message = encoder.encode([
    "From: sender@example.test",
    "To: inbox@example.test",
    "Subject: attachment",
    "MIME-Version: 1.0",
    "Content-Type: multipart/mixed; boundary=part",
    "",
    "--part",
    "Content-Type: text/plain",
    "",
    "see attachment",
    "--part",
    "Content-Type: application/octet-stream",
    "Content-Disposition: attachment; filename=sample.bin",
    "Content-Transfer-Encoding: base64",
    "",
    "AQIDBA==",
    "--part--",
    "",
  ].join("\r\n"));
  const parsed = await parseInboundMime(message, "inbox@example.test");
  assert.equal(parsed.attachments.length, 1);
  assert.deepEqual([...parsed.attachments[0]], [1, 2, 3, 4]);
});

test("rejects empty, oversized and structurally malformed MIME", async () => {
  await assert.rejects(parseInboundMime(new Uint8Array(), "inbox@example.test"), { message: "invalid_message_size" });
  await assert.rejects(parseInboundMime(new Uint8Array(25 * 1024 * 1024 + 1), "inbox@example.test"), { message: "invalid_message_size" });
  await assert.rejects(parseInboundMime(encoder.encode("not a header block"), "inbox@example.test"), { message: "malformed_mime" });
});
