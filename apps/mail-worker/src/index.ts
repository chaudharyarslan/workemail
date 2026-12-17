import { indexReceipt, quarantineReceipt, storeReceipt } from "../../../packages/database/mail-storage.ts";
import { resolveInboundMailbox } from "../../../packages/database/inbound.ts";
import { parseInboundMime, receiptIdForFingerprint } from "./mime.ts";
import { ClamAvScanner } from "./scanner.ts";

export { ClamAvScanner };

type InboundJob = { receiptId: string };
interface Env {
  DB: D1Database;
  MAIL: R2Bucket;
  INBOUND_QUEUE: Queue<InboundJob>;
  AV_SCANNER: DurableObjectNamespace;
}

const MAX_INBOUND_BYTES = 25 * 1024 * 1024;

async function readMessage(message: ForwardableEmailMessage) {
  const reader = message.raw.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_INBOUND_BYTES) {
        await reader.cancel();
        throw new Error("message_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (size !== message.rawSize) throw new Error("message_size_mismatch");
  const raw = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    raw.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return raw;
}

async function receive(message: ForwardableEmailMessage, env: Env) {
  if (!Number.isSafeInteger(message.rawSize) || message.rawSize <= 0 || message.rawSize > MAX_INBOUND_BYTES) {
    message.setReject("Message exceeds the supported size.");
    return;
  }

  let raw: Uint8Array;
  try {
    raw = await readMessage(message);
  } catch (error) {
    if (error instanceof Error && error.message === "message_too_large") {
      message.setReject("Message exceeds the supported size.");
      return;
    }
    throw error;
  }

  let parsed: Awaited<ReturnType<typeof parseInboundMime>>;
  try {
    parsed = await parseInboundMime(raw, message.to);
  } catch {
    message.setReject("Message format is not supported.");
    return;
  }

  const mailbox = await resolveInboundMailbox(env.DB, message.to);
  if (!mailbox) {
    message.setReject("Recipient is not configured for WorkEmail.");
    return;
  }
  const receipt = await storeReceipt(env.DB, env.MAIL, {
    id: receiptIdForFingerprint(parsed.fingerprint),
    organizationId: mailbox.organizationId,
    mailboxId: mailbox.mailboxId,
    envelopeFrom: message.from,
    envelopeTo: mailbox.address,
    receivedAt: Date.now(),
    subject: parsed.subject,
    messageId: parsed.messageId,
    inReplyTo: parsed.inReplyTo,
    references: parsed.references,
    fingerprint: parsed.fingerprint,
    raw,
  });
  await env.INBOUND_QUEUE.send({ receiptId: receipt.id });
}

async function scanAttachment(env: Env, bytes: Uint8Array) {
  if (bytes.byteLength === 0) return "clean";
  const scanner = env.AV_SCANNER.get(env.AV_SCANNER.idFromName("clamav"));
  const response = await scanner.fetch("https://scanner.internal/scan", {
    method: "POST",
    headers: { "content-length": String(bytes.byteLength) },
    body: bytes,
  });
  if (!response.ok) throw new Error("scanner_unavailable");
  const result = await response.json() as { verdict?: string };
  if (result.verdict !== "clean" && result.verdict !== "infected") throw new Error("scanner_invalid_response");
  return result.verdict;
}

async function processReceipt(receiptId: string, env: Env) {
  const receipt = await env.DB.prepare("SELECT raw_object_key AS rawObjectKey, envelope_to AS envelopeTo FROM mail_receipts WHERE id = ? AND state = 'pending'")
    .bind(receiptId).first<{ rawObjectKey: string; envelopeTo: string }>();
  if (!receipt) return;
  const object = await env.MAIL.get(receipt.rawObjectKey);
  if (!object) throw new Error("receipt_mime_missing");
  const raw = new Uint8Array(await object.arrayBuffer());
  const wholeMessageVerdict = await scanAttachment(env, raw);
  if (wholeMessageVerdict === "infected") {
    await quarantineReceipt(env.DB, receiptId);
    return;
  }
  const parsed = await parseInboundMime(raw, receipt.envelopeTo);
  for (const attachment of parsed.attachments) {
    const verdict = await scanAttachment(env, attachment);
    if (verdict === "infected") {
      await quarantineReceipt(env.DB, receiptId);
      return;
    }
  }
  await indexReceipt(env.DB, env.MAIL, receiptId);
}

export default {
  fetch() {
    return new Response("Not found", { status: 404 });
  },
  email(message: ForwardableEmailMessage, env: Env) {
    return receive(message, env);
  },
  async queue(batch: MessageBatch<InboundJob>, env: Env) {
    for (const message of batch.messages) {
      try {
        await processReceipt(message.body.receiptId, env);
        message.ack();
      } catch {
        message.retry();
      }
    }
  },
};
