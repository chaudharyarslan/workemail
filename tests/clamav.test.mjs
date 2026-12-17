import assert from "node:assert/strict";
import test from "node:test";

const { ensureClamAvReady, scanWithClamAv, MAX_CLAMAV_SCAN_BYTES, MAX_SIGNATURE_AGE_MS } = await import("../apps/mail-worker/src/scan.ts");

function mockContainer(exitCode, stdout = "") {
  return {
    command: null,
    payload: new Uint8Array(),
    async exec(command, options) {
      this.command = command;
      const reader = options.stdin.getReader();
      const chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      const size = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
      this.payload = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { this.payload.set(chunk, offset); offset += chunk.byteLength; }
      return { output: async () => ({ exitCode, stdout: new TextEncoder().encode(stdout).buffer, stderr: new ArrayBuffer(0) }) };
    },
  };
}

function readinessContainer({ ping = 0, info = "Build time: 16 Dec 2026 12:00 +0000\n" } = {}) {
  return {
    commands: [],
    async exec(command) {
      this.commands.push(command);
      const isPing = command[1] === "--ping";
      const stdout = isPing ? "PONG" : info;
      return { output: async () => ({
        exitCode: isPing ? ping : info ? 0 : 2,
        stdout: new TextEncoder().encode(stdout).buffer,
        stderr: new ArrayBuffer(0),
      }) };
    },
  };
}

test("ClamAV scan streams bytes to the local daemon and maps a clean result", async () => {
  const container = mockContainer(0, "stream: OK");
  const input = new TextEncoder().encode("benign attachment");
  assert.equal(await scanWithClamAv(container, input), "clean");
  assert.deepEqual(container.command, ["clamdscan", "--stdout", "--no-summary", "-"]);
  assert.deepEqual(container.payload, input);
});

test("ClamAV detections return only an infected verdict", async () => {
  const container = mockContainer(1, "stream: Eicar-Test-Signature FOUND");
  assert.equal(await scanWithClamAv(container, new Uint8Array([1, 2, 3])), "infected");
});

test("scanner failures stay retryable and do not expose daemon output", async () => {
  const container = mockContainer(2, "private scanner diagnostic");
  await assert.rejects(scanWithClamAv(container, new Uint8Array([1])), { message: "scanner_unavailable" });
});

test("empty and oversized scanner inputs are rejected before invoking ClamAV", async () => {
  let calls = 0;
  const container = { exec: async () => { calls += 1; throw new Error("must not run"); } };
  await assert.rejects(scanWithClamAv(container, new Uint8Array()), { message: "invalid_scan_size" });
  await assert.rejects(scanWithClamAv(container, new Uint8Array(MAX_CLAMAV_SCAN_BYTES + 1)), { message: "invalid_scan_size" });
  assert.equal(calls, 0);
});

test("scanner readiness requires a responding daemon and fresh daily signatures", async () => {
  const now = Date.parse("16 Dec 2026 18:00 +0000");
  const container = readinessContainer();
  await ensureClamAvReady(container, now);
  assert.deepEqual(container.commands[0], ["clamdscan", "--ping", "3:1"]);
  assert.equal(container.commands[1][0], "sh");
});

test("scanner fails closed when clamd is unavailable or signatures are not fresh", async () => {
  await assert.rejects(ensureClamAvReady(readinessContainer({ ping: 21 })), { message: "scanner_not_ready" });
  await assert.rejects(ensureClamAvReady(readinessContainer({ info: "" })), { message: "scanner_signatures_unavailable" });
  const stale = readinessContainer({ info: "Build time: 13 Dec 2026 12:00 +0000\n" });
  await assert.rejects(ensureClamAvReady(stale, Date.parse("16 Dec 2026 12:00 +0000")), { message: "scanner_signatures_stale" });
  const future = readinessContainer({ info: "Build time: 17 Dec 2026 12:00 +0000\n" });
  await assert.rejects(ensureClamAvReady(future, Date.parse("16 Dec 2026 12:00 +0000")), { message: "scanner_signatures_stale" });
  const justFresh = readinessContainer({ info: `Build time: 14 Dec 2026 12:00 +0000\n` });
  await ensureClamAvReady(justFresh, Date.parse("16 Dec 2026 12:00 +0000"));
  assert.equal(MAX_SIGNATURE_AGE_MS, 48 * 60 * 60 * 1000);
});
