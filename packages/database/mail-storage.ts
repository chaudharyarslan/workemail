const MAX_INBOUND_BYTES = 25 * 1024 * 1024;

export type IncomingReceipt = {
  id?: string;
  organizationId: string;
  mailboxId: string;
  envelopeFrom: string;
  envelopeTo: string;
  receivedAt: number;
  subject?: string | null;
  messageId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  fingerprint?: string | null;
  raw: Uint8Array;
};

export type StoredReceipt = {
  id: string;
  organizationId: string;
  mailboxId: string;
  envelopeFrom: string;
  envelopeTo: string;
  receivedAt: number;
  subject: string;
  messageId: string | null;
  inReplyTo: string | null;
  referencesHeader: string | null;
  rawObjectKey: string;
  rawSha256: string;
  fingerprint: string | null;
  state: "pending" | "indexed" | "quarantined";
  attempts: number;
};

const receiptColumns = `id, organization_id AS organizationId, mailbox_id AS mailboxId,
  envelope_from AS envelopeFrom, envelope_to AS envelopeTo, received_at AS receivedAt,
  subject, message_id AS messageId, in_reply_to AS inReplyTo,
  references_header AS referencesHeader, raw_object_key AS rawObjectKey,
  raw_sha256 AS rawSha256, fingerprint, state, attempts`;

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(bytes: Uint8Array) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

function makeId() {
  return crypto.randomUUID();
}

export async function storeReceipt(db: D1Database, bucket: R2Bucket, input: IncomingReceipt): Promise<StoredReceipt> {
  if (input.raw.byteLength > MAX_INBOUND_BYTES) throw new Error("Inbound message exceeds 25 MiB");
  if (!Number.isSafeInteger(input.receivedAt) || input.receivedAt < 0) throw new Error("Invalid receipt timestamp");

  const mailbox = await db.prepare(
    "SELECT id FROM mailboxes WHERE organization_id = ? AND id = ?",
  ).bind(input.organizationId, input.mailboxId).first<{ id: string }>();
  if (!mailbox) throw new Error("Mailbox is not configured");

  const id = input.id ?? makeId();
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Receipt ID must be a UUID");
  if (input.fingerprint && !/^[0-9a-f]{64}$/i.test(input.fingerprint)) throw new Error("Receipt fingerprint must be SHA-256");
  const digest = await sha256(input.raw);
  const rawObjectKey = `raw/${id}/${digest}`;

  const existing = await db.prepare(`SELECT ${receiptColumns} FROM mail_receipts WHERE id = ?`)
    .bind(id).first<StoredReceipt>();
  if (existing) {
    const sameFingerprint = Boolean(input.fingerprint && existing.fingerprint === input.fingerprint);
    if ((!sameFingerprint && existing.rawSha256 !== digest) || existing.organizationId !== input.organizationId ||
      existing.mailboxId !== input.mailboxId || existing.envelopeFrom !== input.envelopeFrom ||
      existing.envelopeTo !== input.envelopeTo) {
      throw new Error("Receipt ID was reused for different content");
    }
    if (!await bucket.head(existing.rawObjectKey) && existing.rawSha256 === digest) {
      await bucket.put(existing.rawObjectKey, input.raw, {
        httpMetadata: { contentType: "message/rfc822" },
        customMetadata: { sha256: digest },
      });
    }
    return existing;
  }

  await bucket.put(rawObjectKey, input.raw, {
    httpMetadata: { contentType: "message/rfc822" },
    customMetadata: { sha256: digest },
  });
  try {
    await db.prepare(`
      INSERT INTO mail_receipts (
        id, organization_id, mailbox_id, envelope_from, envelope_to, received_at,
        subject, message_id, in_reply_to, references_header, raw_object_key, raw_sha256, fingerprint
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, input.organizationId, input.mailboxId, input.envelopeFrom, input.envelopeTo,
      input.receivedAt, input.subject?.trim() || "(no subject)", input.messageId ?? null,
      input.inReplyTo ?? null, input.references ?? null, rawObjectKey, digest, input.fingerprint ?? null,
    ).run();
  } catch (error) {
    try {
      const winner = await db.prepare(`SELECT ${receiptColumns} FROM mail_receipts WHERE id = ?`)
        .bind(id).first<StoredReceipt>();
      const sameFingerprint = Boolean(input.fingerprint && winner?.fingerprint === input.fingerprint);
      if (winner && (winner.rawSha256 === digest || sameFingerprint) && winner.organizationId === input.organizationId &&
        winner.mailboxId === input.mailboxId && winner.envelopeFrom === input.envelopeFrom &&
        winner.envelopeTo === input.envelopeTo) {
        await bucket.delete(rawObjectKey);
        return winner;
      }
      if (input.fingerprint) {
        const fingerprintWinner = await db.prepare(`SELECT ${receiptColumns} FROM mail_receipts WHERE organization_id = ? AND mailbox_id = ? AND fingerprint = ?`)
          .bind(input.organizationId, input.mailboxId, input.fingerprint).first<StoredReceipt>();
        if (fingerprintWinner) {
          await bucket.delete(rawObjectKey);
          return fingerprintWinner;
        }
      }
    } catch {
      // Keep the original persistence error; the sender can retry the event.
    }
    await bucket.delete(rawObjectKey);
    throw error;
  }
  return {
    id, organizationId: input.organizationId, mailboxId: input.mailboxId,
    envelopeFrom: input.envelopeFrom, envelopeTo: input.envelopeTo, receivedAt: input.receivedAt,
    subject: input.subject?.trim() || "(no subject)", messageId: input.messageId ?? null,
    inReplyTo: input.inReplyTo ?? null, referencesHeader: input.references ?? null,
    rawObjectKey, rawSha256: digest, fingerprint: input.fingerprint ?? null, state: "pending", attempts: 0,
  };
}

async function ensureInbox(db: D1Database, receipt: StoredReceipt) {
  const validity = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
  await db.prepare(`
    INSERT INTO mailbox_folders (organization_id, mailbox_id, id, name, uid_validity)
    VALUES (?, ?, 'inbox', 'inbox', ?)
    ON CONFLICT (organization_id, mailbox_id, id) DO NOTHING
  `).bind(receipt.organizationId, receipt.mailboxId, validity).run();
}

export async function indexReceipt(db: D1Database, bucket: R2Bucket, receiptId: string) {
  const receipt = await db.prepare(`SELECT ${receiptColumns} FROM mail_receipts WHERE id = ?`)
    .bind(receiptId).first<StoredReceipt>();
  if (!receipt) throw new Error("Receipt does not exist");
  if (!await bucket.head(receipt.rawObjectKey)) throw new Error("Receipt MIME object is missing");
  await ensureInbox(db, receipt);

  await db.batch([
    db.prepare(`
      INSERT INTO mail_messages (
        organization_id, mailbox_id, folder_id, uid, receipt_id, received_at, sender, subject, message_id
      )
      SELECT r.organization_id, r.mailbox_id, f.id, f.next_uid, r.id, r.received_at,
        r.envelope_from, r.subject, r.message_id
      FROM mail_receipts r JOIN mailbox_folders f
        ON f.organization_id = r.organization_id AND f.mailbox_id = r.mailbox_id AND f.id = 'inbox'
      WHERE r.id = ? AND r.state = 'pending'
      ON CONFLICT (receipt_id) DO NOTHING
    `).bind(receiptId),
    db.prepare(`
      UPDATE mailbox_folders SET next_uid = next_uid + 1
      WHERE organization_id = ? AND mailbox_id = ? AND id = 'inbox' AND changes() = 1
    `).bind(receipt.organizationId, receipt.mailboxId),
    db.prepare(`
      UPDATE mail_receipts SET state = 'indexed'
      WHERE id = ? AND EXISTS (SELECT 1 FROM mail_messages WHERE receipt_id = ?)
    `).bind(receiptId, receiptId),
  ]);

  const indexed = await db.prepare(`
    SELECT m.uid, m.folder_id AS folderId, m.received_at AS receivedAt, m.sender,
      m.subject, m.message_id AS messageId, r.raw_object_key AS rawObjectKey,
      r.raw_sha256 AS rawSha256, r.state
    FROM mail_messages m JOIN mail_receipts r ON r.id = m.receipt_id
    WHERE m.receipt_id = ?
  `).bind(receiptId).first<{
    uid: number; folderId: string; receivedAt: number; sender: string; subject: string;
    messageId: string | null; rawObjectKey: string; rawSha256: string; state: "indexed";
  }>();
  if (!indexed) throw new Error("Receipt could not be indexed");
  return indexed;
}

export async function quarantineReceipt(db: D1Database, receiptId: string) {
  await db.prepare("UPDATE mail_receipts SET state = 'quarantined' WHERE id = ? AND state = 'pending'")
    .bind(receiptId).run();
}

export async function readMessage(db: D1Database, bucket: R2Bucket, organizationId: string,
  mailboxId: string, folderId: string, uid: number) {
  const message = await db.prepare(`
    SELECT m.uid, m.folder_id AS folderId, m.received_at AS receivedAt, m.sender,
      m.subject, m.message_id AS messageId, r.raw_object_key AS rawObjectKey,
      r.raw_sha256 AS rawSha256
    FROM mail_messages m JOIN mail_receipts r ON r.id = m.receipt_id
    WHERE m.organization_id = ? AND m.mailbox_id = ? AND m.folder_id = ? AND m.uid = ?
  `).bind(organizationId, mailboxId, folderId, uid).first<{
    uid: number; folderId: string; receivedAt: number; sender: string; subject: string;
    messageId: string | null; rawObjectKey: string; rawSha256: string;
  }>();
  if (!message) return null;
  const raw = await bucket.get(message.rawObjectKey);
  if (!raw) throw new Error("Indexed MIME object is missing");
  return { ...message, raw };
}
