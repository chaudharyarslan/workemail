import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import postgres from "postgres";
import { postgresMailboxes, resolvePostgresInboundMailbox } from "../../packages/database/postgres.ts";
import { checkGrants, schemaSql } from "./contract.mjs";

const url = new URL(process.env.WORKEMAIL_TEST_POSTGRES_URL);
assert.ok(["localhost", "127.0.0.1"].includes(url.hostname) && url.pathname === "/workemail_test"
  && !url.search && ["postgres:", "postgresql:"].includes(url.protocol),
  "Use a disposable local PostgreSQL database named workemail_test");

for (const source of ["migrations", "drizzle"]) {
  test("PostgreSQL grant contract using " + source, async t => {
    const schema = "we_" + randomUUID().replaceAll("-", "");
    const db = postgres(url.href, { max: 1, connection: { search_path: schema }, onnotice() {} });
    t.after(async () => {
      try { await db`DROP SCHEMA IF EXISTS ${db(schema)} CASCADE`; }
      finally { await db.end(); }
    });
    await db`CREATE SCHEMA ${db(schema)}`;
    const exec = async sql => db.unsafe(sql).simple();
    // Drizzle Kit qualifies foreign keys with public. Keep this test in its own schema.
    await exec(schemaSql("postgres", source).replaceAll('"public".', ""));
    const indexes = await db`SELECT indexdef FROM pg_indexes
      WHERE schemaname = ${schema} AND indexname = 'grants_by_mailbox'`;
    assert.match(indexes[0].indexdef, /\(organization_id, mailbox_id\)/);
    await checkGrants(postgresMailboxes(db), exec);
    await exec(`
      INSERT INTO organizations VALUES ('mail-org', 'Mail');
      INSERT INTO members (organization_id, id, role) VALUES ('mail-org', 'owner', 'owner');
      INSERT INTO mailboxes VALUES ('mail-org', 'inbox', 'team@example.com', 'shared');
      INSERT INTO organization_domains
        (organization_id, id, domain, created_by, verification_token, verified_at, created_at)
        VALUES ('mail-org', 'domain', 'example.com', 'owner', 'local-test', 1800000000000, 1800000000000);
    `);
    assert.deepEqual(await resolvePostgresInboundMailbox(db, " Team@Example.com "), {
      organizationId: "mail-org", mailboxId: "inbox", address: "team@example.com",
    });
    await exec("UPDATE organization_domains SET verified_at = NULL WHERE id = 'domain'");
    assert.equal(await resolvePostgresInboundMailbox(db, "team@example.com"), null);
  });
}
