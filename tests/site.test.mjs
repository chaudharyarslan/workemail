import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";

const root = "apps/site/public/";
const read = file => readFileSync(root + file, "utf8");
const html = read("index.html");

test("only reviewed public assets and the apex domain are deployable", () => {
  const config = JSON.parse(readFileSync("apps/site/wrangler.jsonc", "utf8"));
  assert.deepEqual(config.routes, [{ pattern: "workemail.dev", custom_domain: true }]);
  assert.deepEqual(config.assets, { directory: "./public", not_found_handling: "404-page" });
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(Object.keys(config).sort(), ["$schema","assets","compatibility_date","name","preview_urls","routes","workers_dev"]);
  assert.equal(config.name, "workemail-site");
  assert.deepEqual(readdirSync(root).sort(), ["404.html","_headers","index.html","mark.svg","preview.js","robots.txt","site.css"]);
  assert.match(read("_headers"), /frame-ancestors 'none'/);
  for (const [, target] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (target.startsWith("#")) assert.ok(html.includes('id="' + target.slice(1) + '"'), target);
    else if (!target.startsWith("https://")) assert.ok(read(target).length);
  }
});

test("assignments, empty state and private notes stay in the preview", () => {
  const element = () => ({
    dataset: {}, children: [], textContent: "", setAttribute() {}, focus() {},
    replaceChildren(...items) { this.children = items; },
    append(...items) { this.children.push(...items); },
  });
  const ids = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m => [m[1], element()]));
  const boxes = [...html.matchAll(/data-box="([^"]+)"/g)].map(m => ({ ...element(), dataset: { box: m[1] } }));
  const article = element();
  runInNewContext(read("preview.js"), { document: {
    getElementById: id => ids[id], querySelector: () => article,
    querySelectorAll: () => boxes, createElement: element,
  }});
  assert.equal(ids.list.children.length, 3);
  ids.assign.onclick();
  boxes[2].onclick();
  assert.equal(ids.list.children.length, 2);
  ids.assign.onclick();
  ids.assign.onclick();
  assert.equal(article.hidden, true);
  boxes[0].onclick();
  assert.equal(ids.note.hidden, true);
  assert.equal(ids.assign.hidden, true);
  boxes[1].onclick();
  ids.list.children[2].onclick();
  assert.equal(ids.from.textContent, "Maya Shah");
});

test("production verification rejects stale assets and a public API", async () => {
  const { verify } = await import("../scripts/verify-site.mjs");
  const fixture = (api = 404, stale = false, privatePath = 404) => url => {
    const file = new URL(url).pathname.slice(1) || "index.html";
    if (file === "api/health") return new Response("", { status: api });
    if (["AGENTS.md", "TODO.md", "AGENTS.private.md", "TODO.private.md"].includes(file)) {
      return new Response("", { status: privatePath });
    }
    return new Response(stale && file === "site.css" ? "old" : read(file), {
      headers: { "Content-Security-Policy": "frame-ancestors 'none'" },
    });
  };
  await verify(fixture());
  await assert.rejects(verify(fixture(200)), /api\/health/);
  await assert.rejects(verify(fixture(404, false, 200)), /AGENTS\.md/);
  await assert.rejects(verify(fixture(404, true)), /differs/);
});
