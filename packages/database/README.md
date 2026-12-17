# Mailbox data

The Worker uses D1. PostgreSQL is an alternative for a future migration. Both adapters require an organization and member ID for an organization-scoped lookup. The authenticated mailbox-list query resolves all organizations granted to a member subject. Suspended memberships are excluded from both queries.

## Schema changes

Update both files in `schema/` and add a numbered SQL migration under each provider in `migrations/`. Keep applied migrations unchanged. Run `npm run db:export:d1` and `npm run db:export:postgres` to inspect the complete Drizzle schemas. Apply only the numbered migrations to existing databases.

Migration 0002 adds an index on organization and mailbox. Migration 0003 adds receipt metadata, folder UID counters and indexed message metadata. Migration 0004 adds active/suspended membership status, Access issuer/subject mapping and indexes for identity-to-grant lookups. Mailbox listing requires an active member and an exact issuer/subject match. The original MIME stays in private R2; the D1 row stores only its opaque object key and SHA-256. The caller supplies a receipt UUID that must be reused for processing retries; unique folder UIDs are allocated atomically when a receipt is indexed. Keep applied migrations unchanged; undo changes with a new migration.

Migration 0005 adds one-time first-owner bootstrap and organization-owned domain challenges. Migration 0006 adds short-lived OAuth state and Cloudflare OAuth connection metadata. Cloudflare access and refresh tokens are AES-GCM ciphertext in the connection row, bound to the organization as authenticated additional data; the encryption key is a Worker secret. Do not add plaintext credentials or provider tokens to seed data, logs, or exported schema fixtures. Removing or rotating the encryption key makes existing tokens unreadable and requires reconnecting the Cloudflare account.

The `/api/mailboxes` route does not create invitations or membership records. Production onboarding must add a member, verified Access issuer/subject mapping and explicit grants through an owner-controlled provisioning path before the user can see a mailbox. The local seed is fictional and must never be used for production.

`readMessage()` returns the original MIME object and its indexed metadata for a scoped mailbox and UID. Callers must authorize the member's mailbox grant before reading; this storage helper is not an identity or authorization layer. The Cloudflare setup preview reads zone/DNS state and requires explicit confirmation before any setup action. The separate inbound Email Worker and provider redelivery safeguards are implemented locally, but Email Routing is not deployed; keep it disabled until the Container build and isolated Worker/Queue acceptance pass.

## Testing

From the repository root, run `npm test` to exercise the D1 adapter with in-memory SQLite, replay and restore failures, both numbered and generated schemas, and check PostgreSQL parameter binding. Run `npm run db:export:d1` and `npm run db:export:postgres` to inspect schema output. Run `npm run db:local` to apply migrations to local Wrangler D1.

For PostgreSQL, use a disposable local database named `workemail_test` with permission to create schemas. For example, with a local PostgreSQL installation and an existing role:

```sh
createdb -h localhost workemail_test
WORKEMAIL_TEST_POSTGRES_URL=postgres://localhost/workemail_test npm run test:postgres
```

Each test creates and drops its own schema. GitHub Actions supplies PostgreSQL 17. Both providers run the same grant checks against the numbered migrations and separately against Drizzle’s exported SQL. The checks cover tenant isolation, revocation, invalid grants and result ordering.
