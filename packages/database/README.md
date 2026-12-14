# Mailbox data

The Worker uses D1. PostgreSQL is an alternative for a future migration. Both adapters require an organization and member ID for each mailbox lookup. Use authenticated membership data for these IDs.

## Schema changes

Update both files in `schema/` and add a numbered SQL migration under each provider in `migrations/`. Keep applied migrations unchanged. Run `npm run db:export:d1` and `npm run db:export:postgres` to inspect the complete Drizzle schemas. Apply only the numbered migrations to existing databases.

Migration 0002 adds an index on organization and mailbox. To undo it, add a follow-up migration with `DROP INDEX grants_by_mailbox;`. No mailbox data changes.

## Testing

From the repository root, run `npm test` to exercise the D1 adapter with in-memory SQLite and check PostgreSQL parameter binding. Run `npm run db:local` to apply migrations to local Wrangler D1.

For PostgreSQL, use a disposable local database named `workemail_test` with permission to create schemas. For example, with a local PostgreSQL installation and an existing role:

```sh
createdb -h localhost workemail_test
WORKEMAIL_TEST_POSTGRES_URL=postgres://localhost/workemail_test npm run test:postgres
```

Each test creates and drops its own schema. GitHub Actions supplies PostgreSQL 17. Both providers run the same grant checks against the numbered migrations and separately against Drizzle’s exported SQL. The checks cover tenant isolation, revocation, invalid grants and result ordering.
