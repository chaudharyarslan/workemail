import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { indexReceipt, readMessage, storeReceipt } from "../packages/database/mail-storage.ts";
import { schemaSql } from "./database/contract.mjs";
import { d1MailBinding, memoryBucket } from "./database/d1-mail.mjs";

async function setup(t, source) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec(schemaSql("d1", source));
  sqlite.exec(`
    INSERT INTO organizations VALUES ('org-a', 'North');
    INSERT INTO mailboxes VALUES ('org-a', 'box-a', 'team@example.com', 'shared');
  `);
  t.after(() => sqlite.close());
  return { sqlite, db: d1MailBinding(sqlite), bucket: memoryBucket() };
}

function receipt(raw, patch = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    organizationId: "org-a",
    mailboxId: "box-a",
    envelopeFrom: "sender@example.net",
    envelopeTo: "team@example.com",
    receivedAt: 1_800_000_000_000,
    subject: "Quarterly review",
    messageId: "<same-id@example.net>",
    raw: new TextEncoder().encode(raw),
    ...patch,
  };
}

for (const source of ["migrations", "drizzle"]) {
test("stores private MIME in R2 and atomically indexes one stable inbox UID using " + source, async t => {
  const { sqlite, db, bucket } = await setup(t, source);
  const input = receipt("Subject: Quarterly review\r\n\r\nAgenda attached.\r\n");
  const saved = await storeReceipt(db, bucket, input);
  assert.equal(saved.state, "pending");
  assert.match(saved.rawObjectKey, /^raw\/[0-9a-f-]{36}\/[0-9a-f]{64}$/);
  assert.equal(new TextDecoder().decode(bucket.objects.get(saved.rawObjectKey)),
    "Subject: Quarterly review\r\n\r\nAgenda attached.\r\n");

  const first = await indexReceipt(db, bucket, saved.id);
  assert.equal(first.uid, 1);
  assert.equal(first.folderId, "inbox");
  assert.equal(first.state, "indexed");
  assert.deepEqual(await indexReceipt(db, bucket, saved.id), first);
  assert.equal(sqlite.prepare("SELECT next_uid FROM mailbox_folders WHERE id = 'inbox'").get().next_uid, 2);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM mail_messages").get().n, 1);

  const message = await readMessage(db, bucket, "org-a", "box-a", "inbox", 1);
  assert.equal(message.subject, "Quarterly review");
  assert.equal(await message.raw.text(), "Subject: Quarterly review\r\n\r\nAgenda attached.\r\n");
  assert.equal(await readMessage(db, bucket, "other-org", "box-a", "inbox", 1), null);
});

test("leaves a receipt pending if MIME is missing, then safely recovers on replay using " + source, async t => {
  const { sqlite, db, bucket } = await setup(t, source);
  const saved = await storeReceipt(db, bucket, receipt("From: sender@example.net\r\n\r\nKeep this message."));
  bucket.objects.delete(saved.rawObjectKey);

  await assert.rejects(indexReceipt(db, bucket, saved.id), /object is missing/);
  assert.equal(sqlite.prepare("SELECT state FROM mail_receipts WHERE id = ?").get(saved.id).state, "pending");
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM mail_messages").get().n, 0);

  await bucket.put(saved.rawObjectKey, receipt("From: sender@example.net\r\n\r\nKeep this message.").raw);
  const recovered = await indexReceipt(db, bucket, saved.id);
  assert.equal(recovered.uid, 1);
  assert.equal((await readMessage(db, bucket, "org-a", "box-a", "inbox", 1)).rawSha256, saved.rawSha256);
});

test("rejects unknown mailboxes, oversized input and reused IDs with different content using " + source, async t => {
  const { db, bucket } = await setup(t, source);
  await assert.rejects(storeReceipt(db, bucket, receipt("ignored", { mailboxId: "missing" })), /not configured/);
  await assert.rejects(storeReceipt(db, bucket, receipt("x".repeat(25 * 1024 * 1024 + 1))), /25 MiB/);
  await storeReceipt(db, bucket, receipt("original"));
  await assert.rejects(storeReceipt(db, bucket, receipt("changed")), /reused for different content/);
});

test("cleans the staged R2 object when D1 cannot persist the receipt using " + source, async t => {
  const { db, bucket } = await setup(t, source);
  const input = receipt("temporary storage outage");
  const unavailable = {
    prepare(query) {
      if (query.includes("INSERT INTO mail_receipts")) {
        return { bind: () => ({ run: async () => { throw new Error("D1 unavailable"); } }) };
      }
      return db.prepare(query);
    },
  };
  await assert.rejects(storeReceipt(unavailable, bucket, input), /D1 unavailable/);
  assert.equal(bucket.objects.size, 0);
  const saved = await storeReceipt(db, bucket, input);
  assert.ok(bucket.objects.has(saved.rawObjectKey));
});

test("stores separate receipts even if a sender reuses Message-ID using " + source, async t => {
  const { sqlite, db, bucket } = await setup(t, source);
  const first = await storeReceipt(db, bucket, receipt("first"));
  const second = await storeReceipt(db, bucket, receipt("second", {
    id: "00000000-0000-4000-8000-000000000002",
  }));
  assert.notEqual(first.id, second.id);
  assert.equal(first.messageId, second.messageId);
  assert.equal((await indexReceipt(db, bucket, first.id)).uid, 1);
  assert.equal((await indexReceipt(db, bucket, second.id)).uid, 2);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM mail_messages").get().n, 2);
});
}
