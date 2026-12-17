export type Mailbox = { id: string; address: string; kind: "personal" | "shared" };
export type MemberMailbox = Mailbox & { organizationId: string };

export interface MailboxRepository {
  listGranted(organization: string, member: string): Promise<Mailbox[]>;
  listGrantedForIdentity(issuer: string, subject: string): Promise<MemberMailbox[]>;
}
