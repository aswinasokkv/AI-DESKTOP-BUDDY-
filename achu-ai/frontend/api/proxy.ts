import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Vercel Server-Side API Proxy (/api/* -> api/proxy?path=$1 -> BACKEND_URL/api/*)
 *
 * - Routes 1-segment and multi-segment /api/* paths reliably under Vite preset.
 * - Strips accept-encoding / content-encoding so Node fetch decompression
 *   never causes ERR_CONTENT_DECODING_FAILED in browsers.
 */
export const config = {
  api: {
    bodyParser: false,
  },
};

const REQUEST_SKIP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  "accept-encoding",
]);

const RESPONSE_SKIP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "content-encoding",
]);

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const backendBase = (process.env.BACKEND_URL || process.env.VITE_API_BASE_URL || "").trim();

  if (!backendBase) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        detail:
          "BACKEND_URL is not configured in Vercel environment variables. Set BACKEND_URL to your Render backend URL.",
      })
    );
    return;
  }

  const parsed = new URL(req.url || "/api/proxy", "http://localhost");
  const subPath = (parsed.searchParams.get("path") || "").replace(/^\/+/, "");
  parsed.searchParams.delete("path");
  const remainingQs = parsed.searchParams.toString();

  let apiPath = "/api/health";
  if (subPath) {
    apiPath = `/api/${subPath}`;
  } else if (parsed.pathname && parsed.pathname !== "/api/proxy") {
    apiPath = parsed.pathname.startsWith("/api/")
      ? parsed.pathname
      : `/api/${parsed.pathname.replace(/^\/+/, "")}`;
  }

  const baseNormalized = backendBase.endsWith("/") ? backendBase : `${backendBase}/`;
  const relativeTarget = (remainingQs ? `${apiPath}?${remainingQs}` : apiPath).replace(/^\/+/, "");
  const targetUrl = new URL(relativeTarget, baseNormalized);

  const forwardHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (!value || REQUEST_SKIP_HEADERS.has(key.toLowerCase())) continue;
    forwardHeaders[key] = Array.isArray(value) ? value.join(", ") : value;
  }
  forwardHeaders["accept-encoding"] = "identity";

  const method = (req.method || "GET").toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const bodyBuffer = hasBody ? await readRawBody(req) : undefined;

  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body: bodyBuffer && bodyBuffer.length > 0 ? bodyBuffer : undefined,
    });

    res.statusCode = upstream.status;
    upstream.headers.forEach((value, key) => {
      if (RESPONSE_SKIP_HEADERS.has(key.toLowerCase())) return;
      res.setHeader(key, value);
    });

    const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
    if (
      upstream.body &&
      (contentType.includes("text/event-stream") ||
        contentType.includes("application/octet-stream"))
    ) {
      if (contentType.includes("text/event-stream")) {
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("X-Accel-Buffering", "no");
      }
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          res.write(Buffer.from(value));
        }
      }
      res.end();
      return;
    }

    const arrayBuf = await upstream.arrayBuffer();
    const outBuffer = Buffer.from(arrayBuf);
    res.setHeader("Content-Length", String(outBuffer.length));
    res.end(outBuffer);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        detail: `Upstream backend proxy error: ${
          err instanceof Error ? err.message : "Unknown error"
        }`,
      })
    );
  }
}
