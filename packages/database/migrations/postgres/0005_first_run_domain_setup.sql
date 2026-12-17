CREATE TABLE setup_bootstrap_lock (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  organization_id TEXT NOT NULL UNIQUE
);

CREATE TABLE organization_domains (
  organization_id TEXT NOT NULL,
  id TEXT NOT NULL,
  domain TEXT NOT NULL UNIQUE CHECK (domain = lower(trim(domain)) AND position('.' in domain) > 0),
  created_by TEXT NOT NULL,
  verification_token TEXT NOT NULL,
  verified_at BIGINT,
  last_checked_at BIGINT,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, created_by) REFERENCES members(organization_id, id)
);

CREATE INDEX domains_by_organization ON organization_domains(organization_id, domain);
