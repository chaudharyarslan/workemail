import type { Sql } from "postgres";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import type { MailboxRepository } from "./repository.ts";
import { grants, mailboxes } from "./schema/postgres.ts";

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
        .where(and(eq(grants.organizationId, organization), eq(grants.memberId, member)))
        .orderBy(address);
    },
  };
}
