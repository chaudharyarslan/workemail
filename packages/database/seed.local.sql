INSERT OR IGNORE INTO organizations (id, name)
  VALUES ('workemail-local-preview', 'Local WorkEmail Preview');
INSERT OR IGNORE INTO members (organization_id, id, role, status)
  VALUES ('workemail-local-preview', 'member-local-preview', 'owner', 'active');
INSERT OR IGNORE INTO member_identities (organization_id, member_id, issuer, subject)
  VALUES ('workemail-local-preview', 'member-local-preview',
    'https://workemail-local.cloudflareaccess.com', 'local-preview');
INSERT OR IGNORE INTO mailboxes (organization_id, id, address, kind)
  VALUES ('workemail-local-preview', 'personal-local-preview', 'preview@workemail.test', 'personal'),
    ('workemail-local-preview', 'support-local-preview', 'support@workemail.test', 'shared');
INSERT OR IGNORE INTO mailbox_grants (organization_id, member_id, mailbox_id)
  VALUES ('workemail-local-preview', 'member-local-preview', 'personal-local-preview'),
    ('workemail-local-preview', 'member-local-preview', 'support-local-preview');
