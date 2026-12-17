import type { Sql } from "postgres";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { normalizeInboundRecipient, type InboundMailbox } from "./inbound.ts";
import type { MailboxRepository } from "./repository.ts";
import { grants, mailboxes, memberIdentities, members, organizationDomains } from "./schema/postgres.ts";

export async function resolvePostgresInboundMailbox(client: Sql, envelopeRecipient: string): Promise<InboundMailbox | null> {
  const address = normalizeInboundRecipient(envelopeRecipient);
  if (!address) return null;
  const db = drizzle(client);
  const rows = await db.select({
    organizationId: mailboxes.organizationId,
    mailboxId: mailboxes.id,
    address: mailboxes.address,
  }).from(mailboxes)
    .innerJoin(organizationDomains, and(
      eq(mailboxes.organizationId, organizationDomains.organizationId),
      sql`${organizationDomains.domain} = split_part(${mailboxes.address}, '@', 2)`,
      isNotNull(organizationDomains.verifiedAt),
    ))
    .where(eq(mailboxes.address, address))
    .limit(1);
  return rows[0] ?? null;
}

export function postgresMailboxes(client: Sql): MailboxRepository {
  const db = drizzle(client);
  return {
    async listGranted(organization, member) {
      const { id, address, kind } = mailboxes;
      return db.select({ id, address, kind }).from(mailboxes)
        .innerJoin(grants, and(
          eq(mailboxes.organizationId, grants.organizationId),
          eq(id, grants.mailboxId),
        ))
        .innerJoin(members, and(
          eq(members.organizationId, grants.organizationId),
          eq(members.id, grants.memberId),
        ))
        .where(and(eq(grants.organizationId, organization), eq(grants.memberId, member), eq(members.status, "active")))
        .orderBy(address);
    },
    async listGrantedForIdentity(issuer, subject) {
      return db.select({
        organizationId: mailboxes.organizationId,
        id: mailboxes.id,
        address: mailboxes.address,
        kind: mailboxes.kind,
      }).from(mailboxes)
        .innerJoin(grants, and(
          eq(mailboxes.organizationId, grants.organizationId),
          eq(mailboxes.id, grants.mailboxId),
        ))
        .innerJoin(members, and(
          eq(members.organizationId, grants.organizationId),
          eq(members.id, grants.memberId),
        ))
        .innerJoin(memberIdentities, and(
          eq(memberIdentities.organizationId, grants.organizationId),
          eq(memberIdentities.memberId, grants.memberId),
        ))
        .where(and(
          eq(memberIdentities.issuer, issuer),
          eq(memberIdentities.subject, subject),
          eq(members.status, "active"),
        ))
        .orderBy(mailboxes.organizationId, mailboxes.address);
    },
  };
}
