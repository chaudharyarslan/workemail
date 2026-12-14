import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { MailboxRepository } from "./repository.ts";
import { grants, mailboxes, organizations } from "./schema/d1.ts";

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
        .where(and(eq(grants.organizationId, organization), eq(grants.memberId, member)))
        .orderBy(address);
    },
  };
}
