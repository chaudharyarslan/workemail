import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey().notNull(),
  name: text("name").notNull(),
}, t => [check("organization_name", sql`length(trim(${t.name})) > 0`)]);

export const members = sqliteTable("members", {
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  id: text("id").notNull(),
  role: text("role", { enum: ["owner", "admin", "member"] }).notNull(),
}, t => [
  primaryKey({ columns: [t.organizationId, t.id] }),
  check("member_role", sql`${t.role} IN ('owner', 'admin', 'member')`),
]);

export const mailboxes = sqliteTable("mailboxes", {
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  id: text("id").notNull(),
  address: text("address").notNull().unique(),
  kind: text("kind", { enum: ["personal", "shared"] }).notNull(),
}, t => [
  primaryKey({ columns: [t.organizationId, t.id] }),
  check("mailbox_address", sql`${t.address} = lower(trim(${t.address})) AND instr(${t.address}, '@') > 1`),
  check("mailbox_kind", sql`${t.kind} IN ('personal', 'shared')`),
]);

export const grants = sqliteTable("mailbox_grants", {
  organizationId: text("organization_id").notNull(),
  mailboxId: text("mailbox_id").notNull(),
  memberId: text("member_id").notNull(),
}, t => [
  primaryKey({ columns: [t.organizationId, t.memberId, t.mailboxId] }),
  foreignKey({
    columns: [t.organizationId, t.mailboxId],
    foreignColumns: [mailboxes.organizationId, mailboxes.id],
  }),
  foreignKey({
    columns: [t.organizationId, t.memberId],
    foreignColumns: [members.organizationId, members.id],
  }),
  index("grants_by_mailbox").on(t.organizationId, t.mailboxId),
]);

export const mailboxFolders = sqliteTable("mailbox_folders", {
  organizationId: text("organization_id").notNull(),
  mailboxId: text("mailbox_id").notNull(),
  id: text("id").notNull(),
  name: text("name").notNull(),
  uidValidity: integer("uid_validity").notNull(),
  nextUid: integer("next_uid").notNull().default(1),
}, t => [
  primaryKey({ columns: [t.organizationId, t.mailboxId, t.id] }),
  unique("folder_name_per_mailbox").on(t.organizationId, t.mailboxId, t.name),
  foreignKey({
    columns: [t.organizationId, t.mailboxId],
    foreignColumns: [mailboxes.organizationId, mailboxes.id],
  }),
  check("folder_name", sql`${t.name} = lower(trim(${t.name})) AND length(${t.name}) > 0`),
  check("folder_uid_validity", sql`${t.uidValidity} BETWEEN 1 AND 4294967295`),
  check("folder_next_uid", sql`${t.nextUid} BETWEEN 1 AND 4294967296`),
]);

export const mailReceipts = sqliteTable("mail_receipts", {
  id: text("id").primaryKey().notNull(),
  organizationId: text("organization_id").notNull(),
  mailboxId: text("mailbox_id").notNull(),
  envelopeFrom: text("envelope_from").notNull(),
  envelopeTo: text("envelope_to").notNull(),
  receivedAt: integer("received_at").notNull(),
  subject: text("subject").notNull(),
  messageId: text("message_id"),
  inReplyTo: text("in_reply_to"),
  referencesHeader: text("references_header"),
  rawObjectKey: text("raw_object_key").notNull().unique(),
  rawSha256: text("raw_sha256").notNull(),
  state: text("state", { enum: ["pending", "indexed", "quarantined"] }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
}, t => [
  unique("receipt_identity").on(t.organizationId, t.mailboxId, t.id),
  foreignKey({
    columns: [t.organizationId, t.mailboxId],
    foreignColumns: [mailboxes.organizationId, mailboxes.id],
  }),
  index("receipts_by_state").on(t.state, t.receivedAt),
  check("receipt_sha256", sql`length(${t.rawSha256}) = 64`),
  check("receipt_state", sql`${t.state} IN ('pending', 'indexed', 'quarantined')`),
  check("receipt_attempts", sql`${t.attempts} >= 0`),
]);

export const mailMessages = sqliteTable("mail_messages", {
  organizationId: text("organization_id").notNull(),
  mailboxId: text("mailbox_id").notNull(),
  folderId: text("folder_id").notNull(),
  uid: integer("uid").notNull(),
  receiptId: text("receipt_id").notNull().unique(),
  receivedAt: integer("received_at").notNull(),
  sender: text("sender").notNull(),
  subject: text("subject").notNull(),
  messageId: text("message_id"),
}, t => [
  primaryKey({ columns: [t.organizationId, t.mailboxId, t.folderId, t.uid] }),
  foreignKey({
    columns: [t.organizationId, t.mailboxId, t.folderId],
    foreignColumns: [mailboxFolders.organizationId, mailboxFolders.mailboxId, mailboxFolders.id],
  }),
  foreignKey({
    columns: [t.organizationId, t.mailboxId, t.receiptId],
    foreignColumns: [mailReceipts.organizationId, mailReceipts.mailboxId, mailReceipts.id],
  }),
  index("messages_by_folder_uid").on(t.organizationId, t.mailboxId, t.folderId, t.uid),
  check("message_uid", sql`${t.uid} BETWEEN 1 AND 4294967295`),
]);
