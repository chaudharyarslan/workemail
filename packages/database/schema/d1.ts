import { sql } from "drizzle-orm";
import { check, foreignKey, index, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
