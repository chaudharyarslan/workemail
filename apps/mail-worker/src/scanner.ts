import { DurableObject } from "cloudflare:workers";
import { ensureClamAvReady, MAX_CLAMAV_SCAN_BYTES, scanWithClamAv } from "./scan.ts";
export { ensureClamAvReady, MAX_CLAMAV_SCAN_BYTES, scanWithClamAv } from "./scan.ts";

const MAX_SCAN_BYTES = MAX_CLAMAV_SCAN_BYTES;
const CONTAINER_IDLE_TIMEOUT_MS = 5 * 60 * 1000;

async function readScanBody(body: ReadableStream<Uint8Array>, expectedLength: number) {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SCAN_BYTES || size > expectedLength) {
        await reader.cancel();
        throw new Error("scan_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (size !== expectedLength) throw new Error("scan_size_mismatch");
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export class ClamAvScanner extends DurableObject {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/scan") {
      return Response.json({ error: "not_found" }, { status: 404 });
    }
    const length = Number(request.headers.get("content-length"));
    if (!Number.isSafeInteger(length) || length <= 0) return Response.json({ error: "content_length_required" }, { status: 411 });
    if (length > MAX_SCAN_BYTES) return Response.json({ error: "scan_too_large" }, { status: 413 });
    if (!request.body) return Response.json({ error: "scan_body_required" }, { status: 400 });

    try {
      const container = this.ctx.container as (Container & { images: Record<string, string> }) | undefined;
      if (!container?.images.base) throw new Error("scanner_container_unavailable");
      const bytes = await readScanBody(request.body, length);
      if (!container.running) {
        container.start({ image: container.images.base, instance: "standard-1", enableInternet: true });
      }
      await container.setInactivityTimeout(CONTAINER_IDLE_TIMEOUT_MS);
      await ensureClamAvReady(container);
      const verdict = await scanWithClamAv(container, bytes);
      return Response.json({ verdict });
    } catch (error) {
      if (error instanceof Error && error.message === "scan_too_large") {
        return Response.json({ error: "scan_too_large" }, { status: 413 });
      }
      if (error instanceof Error && error.message === "scan_size_mismatch") {
        return Response.json({ error: "scan_size_mismatch" }, { status: 400 });
      }
      return Response.json({ error: "scanner_unavailable" }, { status: 503 });
    }
  }
}
