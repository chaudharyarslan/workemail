import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { MailboxRepository } from "./repository.ts";
import { grants, mailboxes, memberIdentities, members, organizations } from "./schema/d1.ts";

export async function checkWorkspace(db: D1Database) {
  await drizzle(db).select({ id: organizations.id }).from(organizations).limit(1);
}

export function d1Mailboxes(client: D1Database): MailboxRepository {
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
