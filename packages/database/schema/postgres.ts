import { sql } from "drizzle-orm";
import { bigint, check, foreignKey, index, integer, primaryKey, pgTable, text, unique, uniqueIndex } from "drizzle-orm/pg-core";

export const organizations = pgTable("organizations", {
  id: text("id").primaryKey().notNull(),
  name: text("name").notNull(),
}, t => [check("organization_name", sql`length(trim(${t.name})) > 0`)]);

export const setupBootstrapLock = pgTable("setup_bootstrap_lock", {
  slot: integer("slot").primaryKey().notNull(),
  organizationId: text("organization_id").notNull().unique(),
}, t => [check("setup_bootstrap_slot", sql`${t.slot} = 1`)]);

export const members = pgTable("members", {
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  id: text("id").notNull(),
  role: text("role", { enum: ["owner", "admin", "member"] }).notNull(),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
}, t => [
  primaryKey({ columns: [t.organizationId, t.id] }),
  check("member_role", sql`${t.role} IN ('owner', 'admin', 'member')`),
  check("member_status", sql`${t.status} IN ('active', 'suspended')`),
]);

export const memberIdentities = pgTable("member_identities", {
  organizationId: text("organization_id").notNull(),
  memberId: text("member_id").notNull(),
  issuer: text("issuer").notNull(),
  subject: text("subject").notNull(),
}, t => [
  primaryKey({ columns: [t.organizationId, t.issuer, t.subject] }),
  foreignKey({
    columns: [t.organizationId, t.memberId],
    foreignColumns: [members.organizationId, members.id],
  }),
  index("member_identities_by_subject").on(t.issuer, t.subject),
  check("member_identity_values", sql`length(trim(${t.issuer})) > 0 AND length(trim(${t.subject})) > 0`),
]);

export const organizationDomains = pgTable("organization_domains", {
  organizationId: text("organization_id").notNull(),
  id: text("id").notNull(),
  domain: text("domain").notNull().unique(),
  createdBy: text("created_by").notNull(),
  verificationToken: text("verification_token").notNull(),
  verifiedAt: bigint("verified_at", { mode: "number" }),
  lastCheckedAt: bigint("last_checked_at", { mode: "number" }),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, t => [
  primaryKey({ columns: [t.organizationId, t.id] }),
  foreignKey({
    columns: [t.organizationId, t.createdBy],
    foreignColumns: [members.organizationId, members.id],
  }),
  index("domains_by_organization").on(t.organizationId, t.domain),
  check("domain_normalized", sql`${t.domain} = lower(trim(${t.domain})) AND position('.' in ${t.domain}) > 0`),
]);

export const cloudflareOauthStates = pgTable("cloudflare_oauth_states", {
  stateHash: text("state_hash").primaryKey().notNull(),
  organizationId: text("organization_id").notNull(),
  memberId: text("member_id").notNull(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
}, t => [foreignKey({
  columns: [t.organizationId, t.memberId], foreignColumns: [members.organizationId, members.id],
}), index("cloudflare_oauth_states_by_expiry").on(t.expiresAt)]);

export const cloudflareConnections = pgTable("cloudflare_connections", {
  organizationId: text("organization_id").primaryKey().notNull().references(() => organizations.id),
  encryptedTokens: text("encrypted_tokens").notNull(),
  tokenExpiresAt: bigint("token_expires_at", { mode: "number" }).notNull(),
  grantedScopes: text("granted_scopes").notNull(),
  connectedBy: text("connected_by").notNull(),
  createdAt: bigint("created_at", { mode: "number" }).notNull(),
  updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
}, t => [
  foreignKey({ columns: [t.organizationId, t.connectedBy], foreignColumns: [members.organizationId, members.id] }),
]);

export const mailboxes = pgTable("mailboxes", {
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  id: text("id").notNull(),
  address: text("address").notNull().unique(),
  kind: text("kind", { enum: ["personal", "shared"] }).notNull(),
}, t => [
  primaryKey({ columns: [t.organizationId, t.id] }),
  check("mailbox_address", sql`${t.address} = lower(trim(${t.address})) AND strpos(${t.address}, '@') > 1`),
  check("mailbox_kind", sql`${t.kind} IN ('personal', 'shared')`),
]);

export const grants = pgTable("mailbox_grants", {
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
  index("grants_by_member").on(t.memberId, t.organizationId),
]);

export const mailboxFolders = pgTable("mailbox_folders", {
  organizationId: text("organization_id").notNull(),
  mailboxId: text("mailbox_id").notNull(),
  id: text("id").notNull(),
  name: text("name").notNull(),
  uidValidity: bigint("uid_validity", { mode: "number" }).notNull(),
  nextUid: bigint("next_uid", { mode: "number" }).notNull().default(1),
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

export const mailReceipts = pgTable("mail_receipts", {
  id: text("id").primaryKey().notNull(),
  organizationId: text("organization_id").notNull(),
  mailboxId: text("mailbox_id").notNull(),
  envelopeFrom: text("envelope_from").notNull(),
  envelopeTo: text("envelope_to").notNull(),
  receivedAt: bigint("received_at", { mode: "number" }).notNull(),
  subject: text("subject").notNull(),
  messageId: text("message_id"),
  inReplyTo: text("in_reply_to"),
  referencesHeader: text("references_header"),
  rawObjectKey: text("raw_object_key").notNull().unique(),
  rawSha256: text("raw_sha256").notNull(),
  fingerprint: text("fingerprint"),
  state: text("state", { enum: ["pending", "indexed", "quarantined"] }).notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
}, t => [
  unique("receipt_identity").on(t.organizationId, t.mailboxId, t.id),
  foreignKey({
    columns: [t.organizationId, t.mailboxId],
    foreignColumns: [mailboxes.organizationId, mailboxes.id],
  }),
  index("receipts_by_state").on(t.state, t.receivedAt),
  uniqueIndex("receipts_by_fingerprint").on(t.organizationId, t.mailboxId, t.fingerprint)
    .where(sql`${t.fingerprint} IS NOT NULL`),
  check("receipt_sha256", sql`length(${t.rawSha256}) = 64`),
  check("receipt_state", sql`${t.state} IN ('pending', 'indexed', 'quarantined')`),
  check("receipt_attempts", sql`${t.attempts} >= 0`),
]);

export const mailMessages = pgTable("mail_messages", {
  organizationId: text("organization_id").notNull(),
  mailboxId: text("mailbox_id").notNull(),
  folderId: text("folder_id").notNull(),
  uid: bigint("uid", { mode: "number" }).notNull(),
  receiptId: text("receipt_id").notNull().unique(),
  receivedAt: bigint("received_at", { mode: "number" }).notNull(),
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
