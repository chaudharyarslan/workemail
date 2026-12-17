import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";
import { d1Mailboxes } from "../packages/database/d1.ts";
import { postgresMailboxes } from "../packages/database/postgres.ts";
import { checkGrants, schemaSql } from "./database/contract.mjs";
import { binding } from "./database/d1.mjs";

for (const source of ["migrations", "drizzle"]) {
  test("D1 grant contract using " + source, async t => {
    const db = new DatabaseSync(":memory:");
    t.after(() => db.close());
    db.exec("PRAGMA foreign_keys = ON");
    db.exec(schemaSql("d1", source));
    assert.deepEqual(db.prepare("PRAGMA index_info('grants_by_mailbox')").all().map(c => c.name),
      ["organization_id", "mailbox_id"]);
    assert.deepEqual(db.prepare("PRAGMA index_info('grants_by_member')").all().map(c => c.name),
      ["member_id", "organization_id"]);
    assert.deepEqual(db.prepare("PRAGMA index_info('member_identities_by_subject')").all().map(c => c.name),
      ["issuer", "subject"]);
    await checkGrants(d1Mailboxes(binding(db)), async sql => db.exec(sql));
  });
}

test("PostgreSQL adapter binds organization and member separately", async t => {
  // Capture the query without connecting. The integration suite uses a real server.
  const client = postgres({ max: 1 });
  t.after(() => client.end());
  let query;
  client.unsafe = (text, params) => {
    query = { text, params };
    return { values: async () => [["m", "one@example.com", "personal"]] };
  };
  const rows = await postgresMailboxes(client).listGranted("a", "O'Connor");
  assert.deepEqual(query.params, ["a", "O'Connor", "active"]);
  assert.match(query.text, /"organization_id" = \$1/);
  assert.match(query.text, /"member_id" = \$2/);
  assert.match(query.text, /"status" = \$3/);
  assert.deepEqual(rows, [{ id: "m", address: "one@example.com", kind: "personal" }]);

  client.unsafe = (text, params) => {
    query = { text, params };
    return { values: async () => [["a", "m", "one@example.com", "personal"]] };
  };
  assert.deepEqual(await postgresMailboxes(client).listGrantedForIdentity("https://team.cloudflareaccess.com", "O'Connor"), [
    { organizationId: "a", id: "m", address: "one@example.com", kind: "personal" },
  ]);
  assert.deepEqual(query.params, ["https://team.cloudflareaccess.com", "O'Connor", "active"]);
  assert.match(query.text, /"issuer" = \$1/);
  assert.match(query.text, /"subject" = \$2/);
  assert.match(query.text, /"status" = \$3/);
});
