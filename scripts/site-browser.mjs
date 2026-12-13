import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [360, 768, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(pathToFileURL("apps/site/public/index.html").href);
    await page.getByRole("link", { name: /Try the inbox/ }).click();
    await page.getByRole("button", { name: "Assign to me", exact: true }).click();
    await page.getByRole("button", { name: "Assigned to me" }).click();
    assert.equal(await page.locator("#list button").count(), 2);
    await page.getByRole("button", { name: "Personal" }).click();
    assert.equal(await page.locator("#note").isVisible(), false);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
