import { verify } from "./verify-site.mjs";
import { setTimeout as wait } from "node:timers/promises";

for (let attempt = 1; ; attempt++) {
  try {
    await verify();
    console.log("Verified production assets, CSP and API isolation");
    break;
  } catch (error) {
    if (attempt === 10) throw error;
    console.warn(error.message);
    await wait(10000);
  }
}
