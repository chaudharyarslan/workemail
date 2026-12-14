CREATE TABLE mailbox_folders (
  organization_id TEXT NOT NULL,
  mailbox_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (name = lower(trim(name)) AND length(name) > 0),
  uid_validity INTEGER NOT NULL CHECK (uid_validity BETWEEN 1 AND 4294967295),
  next_uid INTEGER NOT NULL DEFAULT 1 CHECK (next_uid BETWEEN 1 AND 4294967296),
  PRIMARY KEY (organization_id, mailbox_id, id),
  UNIQUE (organization_id, mailbox_id, name),
  FOREIGN KEY (organization_id, mailbox_id) REFERENCES mailboxes(organization_id, id)
);

CREATE TABLE mail_receipts (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  mailbox_id TEXT NOT NULL,
  envelope_from TEXT NOT NULL,
  envelope_to TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  subject TEXT NOT NULL,
  message_id TEXT,
  in_reply_to TEXT,
  references_header TEXT,
  raw_object_key TEXT NOT NULL UNIQUE,
  raw_sha256 TEXT NOT NULL CHECK (length(raw_sha256) = 64),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'indexed', 'quarantined')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  UNIQUE (organization_id, mailbox_id, id),
  FOREIGN KEY (organization_id, mailbox_id) REFERENCES mailboxes(organization_id, id)
);
CREATE INDEX receipts_by_state ON mail_receipts (state, received_at);

CREATE TABLE mail_messages (
  organization_id TEXT NOT NULL,
  mailbox_id TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  uid INTEGER NOT NULL CHECK (uid BETWEEN 1 AND 4294967295),
  receipt_id TEXT NOT NULL UNIQUE,
  received_at INTEGER NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  message_id TEXT,
  PRIMARY KEY (organization_id, mailbox_id, folder_id, uid),
  FOREIGN KEY (organization_id, mailbox_id, folder_id)
    REFERENCES mailbox_folders(organization_id, mailbox_id, id),
  FOREIGN KEY (organization_id, mailbox_id, receipt_id)
    REFERENCES mail_receipts(organization_id, mailbox_id, id)
);
CREATE INDEX messages_by_folder_uid ON mail_messages (organization_id, mailbox_id, folder_id, uid);
