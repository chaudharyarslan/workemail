CREATE TABLE organizations (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0)
);

CREATE TABLE members (
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE mailboxes (
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  id TEXT NOT NULL,
  address TEXT NOT NULL UNIQUE CHECK (address = lower(trim(address)) AND strpos(address, '@') > 1),
  kind TEXT NOT NULL CHECK (kind IN ('personal', 'shared')),
  PRIMARY KEY (organization_id, id)
);

CREATE TABLE mailbox_grants (
  organization_id TEXT NOT NULL,
  mailbox_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (organization_id, member_id, mailbox_id),
  FOREIGN KEY (organization_id, mailbox_id) REFERENCES mailboxes(organization_id, id),
  FOREIGN KEY (organization_id, member_id) REFERENCES members(organization_id, id)
);
