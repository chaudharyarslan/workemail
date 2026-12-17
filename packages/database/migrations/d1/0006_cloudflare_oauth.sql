CREATE TABLE cloudflare_oauth_states (
  state_hash TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (organization_id, member_id) REFERENCES members(organization_id, id)
);

CREATE INDEX cloudflare_oauth_states_by_expiry ON cloudflare_oauth_states(expires_at);

CREATE TABLE cloudflare_connections (
  organization_id TEXT PRIMARY KEY REFERENCES organizations(id),
  encrypted_tokens TEXT NOT NULL,
  token_expires_at INTEGER NOT NULL,
  granted_scopes TEXT NOT NULL,
  connected_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (organization_id, connected_by) REFERENCES members(organization_id, id)
);
