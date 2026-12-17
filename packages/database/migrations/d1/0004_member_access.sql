ALTER TABLE members ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'suspended'));

CREATE TABLE member_identities (
  organization_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  issuer TEXT NOT NULL CHECK (length(trim(issuer)) > 0),
  subject TEXT NOT NULL CHECK (length(trim(subject)) > 0),
  PRIMARY KEY (organization_id, issuer, subject),
  FOREIGN KEY (organization_id, member_id) REFERENCES members(organization_id, id)
);

CREATE INDEX member_identities_by_subject ON member_identities(issuer, subject);
CREATE INDEX grants_by_member ON mailbox_grants(member_id, organization_id);
