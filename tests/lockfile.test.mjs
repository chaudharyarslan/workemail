import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8"));

test("installed dependencies have versions, including optional platform binaries", () => {
  const missing = Object.entries(packages)
    .filter(([path, entry]) => path.includes("node_modules/") && !entry.link && !entry.version?.trim())
    .map(([path]) => path);
  assert.deepEqual(missing, [], "Missing lockfile versions: " + missing.join(", "));
});

test("esbuild and workerd platform packages match their parent versions", () => {
  for (const parent of Object.keys(packages).filter(path => /node_modules\/(esbuild|workerd)$/.test(path))) {
    const { optionalDependencies } = packages[parent];
    for (const [name, version] of Object.entries(optionalDependencies)) {
      const entry = packages[parent + "/node_modules/" + name] ?? packages[parent.slice(0, parent.lastIndexOf("/") + 1) + name]
        ?? packages["node_modules/" + name];
      assert.equal(entry?.version, version, name);
      assert.ok(entry.integrity && entry.resolved, name + " is missing registry metadata");
    }
  }
});
