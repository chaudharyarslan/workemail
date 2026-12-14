export type Mailbox = { id: string; address: string; kind: "personal" | "shared" };

export interface MailboxRepository {
  listGranted(organization: string, member: string): Promise<Mailbox[]>;
}

export const grantedMailboxes = `
  SELECT m.id, m.address, m.kind
  FROM mailboxes m JOIN mailbox_grants g
    ON m.organization_id = g.organization_id AND m.id = g.mailbox_id
  WHERE g.organization_id = ? AND g.member_id = ?
  ORDER BY m.address`;

export function d1Mailboxes(db: D1Database): MailboxRepository {
  return {
    async listGranted(organization, member) {
      const query = db.prepare(grantedMailboxes).bind(organization, member);
      return (await query.all<Mailbox>()).results;
    },
  };
}
