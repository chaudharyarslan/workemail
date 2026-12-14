import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

export async function verify(request = fetch) {
  const privatePaths = new Set(["AGENTS.md", "TODO.md", "AGENTS.private.md", "TODO.private.md"]);
  for (const file of [
    "index.html", "site.css", "preview.js", "mark.svg", "api/health",
    ...privatePaths,
  ]) {
    const path = file === "index.html" ? "" : file;
    const response = await request("https://workemail.dev/" + path, {
      signal: AbortSignal.timeout(8000), redirect: "error", cache: "no-store",
    });
    const shouldBeMissing = file === "api/health" || privatePaths.has(file);
    assert.equal(response.status, shouldBeMissing ? 404 : 200, file);
    if (shouldBeMissing) continue;
    if (!path) assert.match(response.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.equals(readFileSync("apps/site/public/" + file)), file + " differs from this release");
  }
}
