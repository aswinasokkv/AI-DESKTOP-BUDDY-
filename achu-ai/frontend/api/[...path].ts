import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Vercel Server-Side API Proxy (/api/* -> BACKEND_URL/api/*)
 *
 * Runs on Vercel's server side so:
 * 1. The backend Render/Cloud URL stays server-side via BACKEND_URL.
 * 2. Browser calls stay same-origin (no CORS preflight latency).
 * 3. Multipart WAV uploads and raw 16kHz PCM audio streams pass through intact.
 */
export const config = {
  api: {
    bodyParser: false,
  },
};

const HOP_BY_HOP_HEADERS = new Set([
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
  const backendBase = (process.env.BACKEND_URL || process.env.VITE_API_BASE_URL || "")
    .trim()
    .replace(/\/+$/, "");

  if (!backendBase) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        detail:
          "BACKEND_URL is not configured in Vercel environment variables. Set BACKEND_URL to your deployed FastAPI backend URL.",
      })
    );
    return;
  }

  const incomingUrl = req.url || "/api/health";
  const targetUrl = `${backendBase}${incomingUrl.startsWith("/") ? incomingUrl : `/${incomingUrl}`}`;

  const forwardHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (!value || HOP_BY_HOP_HEADERS.has(key.toLowerCase())) continue;
    forwardHeaders[key] = Array.isArray(value) ? value.join(", ") : value;
  }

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
      if (HOP_BY_HOP_HEADERS.has(key.toLowerCase())) return;
      res.setHeader(key, value);
    });

    const arrayBuf = await upstream.arrayBuffer();
    res.end(Buffer.from(arrayBuf));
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
