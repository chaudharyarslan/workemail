export type Mailbox = { id: string; address: string; kind: "personal" | "shared" };

export interface MailboxRepository {
  listGranted(organization: string, member: string): Promise<Mailbox[]>;
}
