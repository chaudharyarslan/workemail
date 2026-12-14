import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

export async function verify(request = fetch) {
  for (const file of ["index.html", "site.css", "preview.js", "mark.svg", "api/health"]) {
    const path = file === "index.html" ? "" : file;
    const response = await request("https://workemail.dev/" + path, {
      signal: AbortSignal.timeout(8000), redirect: "error", cache: "no-store",
    });
    assert.equal(response.status, file === "api/health" ? 404 : 200, file);
    if (file === "api/health") continue;
    if (!path) assert.match(response.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.equals(readFileSync("apps/site/public/" + file)), file + " differs from this release");
  }
}
