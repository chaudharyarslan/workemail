export type InboundMailbox = {
  organizationId: string;
  mailboxId: string;
  address: string;
};

export function normalizeInboundRecipient(envelopeRecipient: string): string | null {
  const address = envelopeRecipient.trim().toLowerCase();
  const separator = address.indexOf("@");
  if (separator < 1 || separator !== address.lastIndexOf("@") || separator === address.length - 1 ||
    address.length > 254 || /\s/.test(address) || !address.slice(separator + 1).includes(".")) return null;
  return address;
}

/** Resolve only exact mailbox addresses whose organization domain is verified. */
export async function resolveInboundMailbox(db: D1Database, envelopeRecipient: string): Promise<InboundMailbox | null> {
  const address = normalizeInboundRecipient(envelopeRecipient);
  if (!address) return null;

  return db.prepare(`
    SELECT m.organization_id AS organizationId, m.id AS mailboxId, m.address AS address
    FROM mailboxes m
    JOIN organization_domains d
      ON d.organization_id = m.organization_id
      AND d.domain = substr(m.address, instr(m.address, '@') + 1)
    WHERE m.address = ? AND d.verified_at IS NOT NULL
    LIMIT 1
  `).bind(address).first<InboundMailbox>();
}
