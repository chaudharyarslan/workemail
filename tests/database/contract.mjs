import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

export function schemaSql(provider, source) {
  if (source === "migrations") {
    const folder = "packages/database/migrations/" + provider;
    return readdirSync(folder).filter(file => file.endsWith(".sql")).sort()
      .map(file => readFileSync(folder + "/" + file, "utf8")).join("\n");
  }
  return execFileSync(process.execPath, [
    "node_modules/drizzle-kit/bin.cjs", "export",
    "--dialect=" + (provider === "d1" ? "sqlite" : "postgresql"),
    "--schema=packages/database/schema/" + provider + ".ts",
  ], { encoding: "utf8" });
}

export async function checkGrants(repo, exec) {
  await exec(`
    INSERT INTO organizations VALUES ('a','North'), ('b','South');
    INSERT INTO members (organization_id, id, role) VALUES ('a','1','owner'),('a','2','admin'),('b','1','member'),('b','3','member');
    INSERT INTO member_identities VALUES
      ('a','1','https://team.cloudflareaccess.com','1'),
      ('a','2','https://team.cloudflareaccess.com','2'),
      ('b','1','https://team.cloudflareaccess.com','1'),
      ('b','3','https://team.cloudflareaccess.com','3');
    INSERT INTO mailboxes VALUES ('a','m','one@example.com','personal'),
      ('a','s','help@example.com','shared'),('b','m','two@example.com','shared'),
      ('b','n','other@example.com','personal');
    INSERT INTO mailbox_grants VALUES ('a','m','1'),('b','m','1'),('a','s','1');
  `);
  const list = (org, member) => repo.listGranted(org, member);
  assert.deepEqual(await list("a", "1"), [
    { id: "s", address: "help@example.com", kind: "shared" },
    { id: "m", address: "one@example.com", kind: "personal" },
  ]);
  assert.deepEqual(await list("b", "1"), [{ id: "m", address: "two@example.com", kind: "shared" }]);
  assert.deepEqual(await list("a", "2"), []);
  assert.deepEqual(await list("missing", "1"), []);
  assert.deepEqual(await list("a", "O'Connor"), []);
  assert.deepEqual(await repo.listGrantedForIdentity("https://team.cloudflareaccess.com", "1"), [
    { organizationId: "a", id: "s", address: "help@example.com", kind: "shared" },
    { organizationId: "a", id: "m", address: "one@example.com", kind: "personal" },
    { organizationId: "b", id: "m", address: "two@example.com", kind: "shared" },
  ]);
  await exec("UPDATE members SET status = 'suspended' WHERE organization_id = 'a' AND id = '1'");
  assert.deepEqual(await list("a", "1"), []);
  assert.deepEqual(await repo.listGrantedForIdentity("https://team.cloudflareaccess.com", "1"), [
    { organizationId: "b", id: "m", address: "two@example.com", kind: "shared" },
  ]);
  assert.deepEqual(await repo.listGrantedForIdentity("https://wrong.cloudflareaccess.com", "1"), []);
  await exec("UPDATE members SET status = 'active' WHERE organization_id = 'a' AND id = '1'");
  await assert.rejects(exec("INSERT INTO mailbox_grants VALUES ('a','n','1')"), /foreign key/i);
  await assert.rejects(exec("INSERT INTO mailbox_grants VALUES ('a','m','3')"), /foreign key/i);
  await assert.rejects(exec("INSERT INTO mailbox_grants VALUES ('a','m','1')"), /unique/i);
  await assert.rejects(exec("INSERT INTO member_identities VALUES ('a','missing','https://team.cloudflareaccess.com','x')"), /foreign key/i);
  await assert.rejects(exec("INSERT INTO members (organization_id, id, role) VALUES ('a','4','invalid')"), /check/i);
  await assert.rejects(exec("UPDATE members SET status = 'disabled' WHERE organization_id = 'a' AND id = '1'"), /check/i);
  await assert.rejects(exec("INSERT INTO mailboxes VALUES ('b','x','one@example.com','shared')"), /unique/i);
  await exec("DELETE FROM mailbox_grants WHERE organization_id = 'a'");
  assert.deepEqual(await list("a", "1"), []);
  assert.equal((await list("b", "1")).length, 1);
}
