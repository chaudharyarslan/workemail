import { checkWorkspace } from "../../../packages/database/d1.ts";
import { Hono } from "hono";
import { deploymentMode, type Providers } from "../../../packages/core/mode.ts";

type Bindings = Providers & { DB: D1Database; MAIL: R2Bucket };
const app = new Hono<{ Bindings: Bindings }>();

app.get("/api/health", async (c) => {
  c.header("Cache-Control", "no-store");
  try {
    if (deploymentMode(c.env) !== "cloudflare") {
      return c.json({ status: "unsupported-mode" }, 503);
    }
    await checkWorkspace(c.env.DB);
    await c.env.MAIL.head("health/probe");
    return c.json({ status: "ready", mode: "cloudflare" });
  } catch {
    return c.json({ status: "unavailable" }, 503);
  }
});

export default app;
