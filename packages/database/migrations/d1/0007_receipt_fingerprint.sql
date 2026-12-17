ALTER TABLE mail_receipts ADD COLUMN fingerprint TEXT;
CREATE UNIQUE INDEX receipts_by_fingerprint
  ON mail_receipts (organization_id, mailbox_id, fingerprint)
  WHERE fingerprint IS NOT NULL;
