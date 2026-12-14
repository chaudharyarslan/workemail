# Mailbox data

The Worker uses D1. PostgreSQL is an alternative for a future migration. Both adapters require an organization and member ID for each mailbox lookup. Use authenticated membership data for these IDs.

## Schema changes

Update both files in `schema/` and add a numbered SQL migration under each provider in `migrations/`. Keep applied migrations unchanged. Run `npm run db:export:d1` and `npm run db:export:postgres` to inspect the complete Drizzle schemas. Apply only the numbered migrations to existing databases.

Migration 0002 adds an index on organization and mailbox. Migration 0003 adds receipt metadata, folder UID counters and indexed message metadata. The original MIME stays in private R2; the D1 row stores only its opaque object key and SHA-256. The caller supplies a receipt UUID that must be reused for processing retries; unique folder UIDs are allocated atomically when a receipt is indexed. Keep applied migrations unchanged; undo changes with a new migration.

`readMessage()` returns the original MIME object and its indexed metadata for a scoped mailbox and UID. Callers must authorize the member's mailbox grant before reading; this storage helper is not an identity or authorization layer. The scaffold does not yet expose an Email Routing handler, and Cloudflare provider redelivery needs a tested retry-key strategy before routing is enabled.

## Testing

From the repository root, run `npm test` to exercise the D1 adapter with in-memory SQLite, replay and restore failures, both numbered and generated schemas, and check PostgreSQL parameter binding. Run `npm run db:export:d1` and `npm run db:export:postgres` to inspect schema output. Run `npm run db:local` to apply migrations to local Wrangler D1.

For PostgreSQL, use a disposable local database named `workemail_test` with permission to create schemas. For example, with a local PostgreSQL installation and an existing role:

```sh
createdb -h localhost workemail_test
WORKEMAIL_TEST_POSTGRES_URL=postgres://localhost/workemail_test npm run test:postgres
```

Each test creates and drops its own schema. GitHub Actions supplies PostgreSQL 17. Both providers run the same grant checks against the numbered migrations and separately against Drizzle’s exported SQL. The checks cover tenant isolation, revocation, invalid grants and result ordering.
