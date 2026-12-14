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
  assert.deepEqual(query.params, ["a", "O'Connor"]);
  assert.match(query.text, /"organization_id" = \$1/);
  assert.match(query.text, /"member_id" = \$2/);
  assert.deepEqual(rows, [{ id: "m", address: "one@example.com", kind: "personal" }]);
});
