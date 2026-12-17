const MAX_SCAN_BYTES = 25 * 1024 * 1024;

export type MalwareVerdict = "clean" | "infected";
export const MAX_SIGNATURE_AGE_MS = 48 * 60 * 60 * 1000;

type ScanProcessOutput = { exitCode: number; stdout: ArrayBuffer; stderr: ArrayBuffer };
type ScanProcess = { output(): Promise<ScanProcessOutput> };
export type ScannerContainer = {
  exec(command: string[], options?: {
    stdin?: ReadableStream<Uint8Array>;
    stdout?: "pipe";
    stderr?: "pipe";
    signal?: AbortSignal;
  }): Promise<ScanProcess>;
};

function byteStream(bytes: Uint8Array) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

/** Run one bounded scan through the local clamd daemon; never include scanner output in errors. */
export async function scanWithClamAv(container: ScannerContainer, bytes: Uint8Array): Promise<MalwareVerdict> {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_SCAN_BYTES) throw new Error("invalid_scan_size");

  const process = await container.exec(
    ["clamdscan", "--stdout", "--no-summary", "-"],
    { stdin: byteStream(bytes), stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(60_000) },
  );
  const result = await process.output();
  if (result.exitCode === 0) return "clean";
  if (result.exitCode === 1) return "infected";
  throw new Error("scanner_unavailable");
}

async function run(container: ScannerContainer, command: string[]) {
  const process = await container.exec(command, {
    stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(5_000),
  });
  return process.output();
}

/** Require a live clamd daemon and a daily database build no more than 48 hours old. */
export async function ensureClamAvReady(container: ScannerContainer, now = Date.now()) {
  const ping = await run(container, ["clamdscan", "--ping", "3:1"]);
  if (ping.exitCode !== 0) throw new Error("scanner_not_ready");

  const info = await run(container, ["sh", "-c", "for db in /var/lib/clamav/daily.cld /var/lib/clamav/daily.cvd; do if [ -r \"$db\" ]; then exec sigtool --info \"$db\"; fi; done; exit 2"]);
  if (info.exitCode !== 0) throw new Error("scanner_signatures_unavailable");
  const output = new TextDecoder().decode(info.stdout);
  const buildTime = output.match(/^Build time:\s*(.+)$/m)?.[1];
  const builtAt = buildTime ? Date.parse(buildTime) : Number.NaN;
  const age = now - builtAt;
  if (!Number.isFinite(builtAt) || age < 0 || age > MAX_SIGNATURE_AGE_MS) {
    throw new Error("scanner_signatures_stale");
  }
}

export const MAX_CLAMAV_SCAN_BYTES = MAX_SCAN_BYTES;
