import { onRequestPost } from "./functions/api/copilot.js";

// Per-isolate sliding-window rate limiter for /api/copilot.
// (Each Cloudflare isolate keeps its own counter — good enough to blunt abuse
// without needing KV/DO; a durable limiter can be added later if needed.)
const RATE_LIMIT = 20;          // requests
const RATE_WINDOW_MS = 60_000;  // per minute
const rateBuckets = new Map();  // ip -> { count, resetAt }

function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0].trim() ||
    "unknown"
  );
}

function rateLimited(ip) {
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + RATE_WINDOW_MS };
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  // Opportunistic cleanup so the map doesn't grow unbounded.
  if (rateBuckets.size > 1000) {
    for (const [key, value] of rateBuckets) {
      if (now > value.resetAt) rateBuckets.delete(key);
    }
  }
  return bucket.count > RATE_LIMIT;
}

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin"
};

function withSecurityHeaders(response) {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(key, value);
  }
  return response;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/copilot") {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Allow": "POST, OPTIONS",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, Authorization"
          }
        });
      }

      if (request.method === "POST") {
        if (rateLimited(clientIp(request))) {
          return new Response(
            JSON.stringify({ error: "Too many requests. Please wait a minute and try again." }),
            {
              status: 429,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Retry-After": "60",
                "Cache-Control": "no-store"
              }
            }
          );
        }
        return withSecurityHeaders(
          onRequestPost({ request, env, waitUntil: ctx.waitUntil.bind(ctx) })
        );
      }

      return new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
        status: 405,
        headers: {
          "Allow": "POST, OPTIONS",
          "Content-Type": "application/json; charset=utf-8"
        }
      });
    }

    return withSecurityHeaders(env.ASSETS.fetch(request));
  }
};
