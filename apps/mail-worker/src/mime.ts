import PostalMime from "postal-mime";

const MAX_PARTS = 512;
const MAX_NESTING_DEPTH = 20;
const MAX_HEADERS_SIZE = 256 * 1024;

export type ParsedInbound = {
  from: string;
  subject: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string | null;
  attachments: Uint8Array[];
  fingerprint: string;
};

function bytesOf(content: ArrayBuffer | Uint8Array | string, encoding?: string) {
  if (content instanceof Uint8Array) return content;
  if (content instanceof ArrayBuffer) return new Uint8Array(content);
  if (encoding === "base64") {
    const binary = atob(content);
    return Uint8Array.from(binary, character => character.charCodeAt(0));
  }
  return new TextEncoder().encode(content);
}

function normalized(value: string | undefined) {
  return (value ?? "").replace(/\r\n?/g, "\n").trim();
}

async function sha256(bytes: Uint8Array) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Parse within explicit nesting/header/part limits and fingerprint parsed content, never raw MIME. */
export async function parseInboundMime(raw: Uint8Array, envelopeRecipient: string): Promise<ParsedInbound> {
  if (raw.length === 0 || raw.length > 25 * 1024 * 1024) throw new Error("invalid_message_size");
  const source = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false }).decode(raw);
  if (!/\r?\n\r?\n/.test(source)) throw new Error("malformed_mime");

  const email = await PostalMime.parse(raw, {
    attachmentEncoding: "arraybuffer",
    maxNestingDepth: MAX_NESTING_DEPTH,
    maxHeadersSize: MAX_HEADERS_SIZE,
    maxPartCount: MAX_PARTS,
    maxRfc822NestingDepth: 4,
    maxForwardedAddresses: 256,
  });
  if (!email.headers.length || !email.from?.address) throw new Error("malformed_mime");

  const attachments = email.attachments.map(attachment => bytesOf(attachment.content, attachment.encoding));
  const attachmentMeta = await Promise.all(email.attachments.map(async (attachment, index) => ({
    filename: normalized(attachment.filename ?? undefined),
    mimeType: attachment.mimeType.toLowerCase(),
    disposition: attachment.disposition ?? "",
    related: attachment.related === true,
    size: attachments[index].byteLength,
    sha256: await sha256(attachments[index]),
  })));
  const canonical = JSON.stringify({
    recipient: envelopeRecipient.trim().toLowerCase(),
    from: email.from.address.trim().toLowerCase(),
    subject: normalized(email.subject),
    messageId: normalized(email.messageId),
    inReplyTo: normalized(email.inReplyTo),
    references: normalized(email.references),
    text: normalized(email.text),
    html: normalized(email.html),
    attachments: attachmentMeta,
  });
  return {
    from: email.from.address,
    subject: email.subject ?? "(no subject)",
    messageId: email.messageId ?? null,
    inReplyTo: email.inReplyTo ?? null,
    references: email.references ?? null,
    attachments,
    fingerprint: await sha256(new TextEncoder().encode(canonical)),
  };
}

export function receiptIdForFingerprint(fingerprint: string) {
  if (!/^[0-9a-f]{64}$/i.test(fingerprint)) throw new Error("invalid_fingerprint");
  const bytes = Uint8Array.from(fingerprint.slice(0, 32).match(/../g)!, value => Number.parseInt(value, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
