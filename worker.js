import { onRequestPost as onCopilotPost } from "./functions/api/copilot.js";
import { onRequestPost as onNotebookPost } from "./functions/api/notebook.js";

// Per-isolate sliding-window IP rate limiter for AI endpoints.
// Keeps shared campus/Wi-Fi networks roomy while handlers enforce tighter per-user caps.
const RATE_LIMIT = 60;          // requests per IP per endpoint
const RATE_WINDOW_MS = 60_000;  // per minute
const MAX_RATE_BUCKETS = 2000;  // hard cap against flood memory growth
const rateBuckets = new Map();  // key -> { count, resetAt }

function logEvent(level, event, meta = {}) {
  try {
    console.log(JSON.stringify({ level, service: "task-matrix-worker", event, ts: new Date().toISOString(), ...meta }));
  } catch {}
}

function clientIp(request) {
  const cfIp = (request.headers.get("CF-Connecting-IP") || "").trim();
  if (cfIp) return cfIp.slice(0, 64);
  const xff = (request.headers.get("X-Forwarded-For") || "").trim();
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1].slice(0, 64);
  }
  return "unknown";
}

function rateLimited(key) {
  const now = Date.now();
  if (rateBuckets.size >= MAX_RATE_BUCKETS && !rateBuckets.has(key)) {
    for (const [k, value] of rateBuckets) {
      if (now >= value.resetAt) rateBuckets.delete(k);
    }
    while (rateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest === undefined) break;
      rateBuckets.delete(oldest);
    }
  }
  let bucket = rateBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + RATE_WINDOW_MS };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT;
}

// Uses Cloudflare's rate limiting binding when configured; otherwise the in-memory limiter above.
async function ipRateLimited(env, key) {
  if (env && env.AI_RATE_LIMITER) {
    try {
      const { success } = await env.AI_RATE_LIMITER.limit({ key });
      return !success;
    } catch {
      logEvent("warn", "rate_limiter_failed");
    }
  }
  return rateLimited(key);
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net https://accounts.google.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://cdn.jsdelivr.net https://*.supabase.co wss://*.supabase.co https://www.googleapis.com https://accounts.google.com",
  "frame-src https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join("; ");

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Permitted-Cross-Domain-Policies": "none",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(self), geolocation=()",
  // Allow popups so Google Identity Services OAuth (Calendar sync) keeps working cleanly.
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy": CSP
};

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function isAllowedOrigin(request, requestUrl) {
  const origin = request.headers.get("Origin");
  if (!origin) return true; // non-browser / same-origin request without Origin header
  return origin === requestUrl.origin;
}

async function handleApiRoute(pathname, request, requestUrl, env, ctx, handler) {
  if (!isAllowedOrigin(request, requestUrl)) {
    logEvent("warn", "cross_origin_blocked", { route: pathname });
    return withSecurityHeaders(
      new Response(JSON.stringify({ error: "Cross-origin requests are not allowed." }), {
        status: 403,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      })
    );
  }

  if (request.method === "OPTIONS") {
    return withSecurityHeaders(
      new Response(null, {
        status: 204,
        headers: {
          "Allow": "POST, OPTIONS",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Cache-Control": "no-store"
        }
      })
    );
  }

  if (request.method === "POST") {
    const ipKey = `${pathname}:${clientIp(request)}`;
    if (await ipRateLimited(env, ipKey)) {
      logEvent("warn", "ip_rate_limited", { route: pathname });
      return withSecurityHeaders(
        new Response(
          JSON.stringify({ error: "Too many requests. Please wait a minute and try again." }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Retry-After": "60",
              "Cache-Control": "no-store"
            }
          }
        )
      );
    }
    try {
      const apiRes = await handler({
        request,
        env,
        waitUntil: ctx.waitUntil.bind(ctx)
      });
      return withSecurityHeaders(apiRes);
    } catch (err) {
      logEvent("error", "unhandled_api_error", {
        route: pathname,
        type: err && err.name ? String(err.name).slice(0, 64) : "Error"
      });
      return withSecurityHeaders(
        new Response(
          JSON.stringify({ error: "Internal server error. Please try again." }),
          {
            status: 500,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store"
            }
          }
        )
      );
    }
  }

  return withSecurityHeaders(
    new Response(JSON.stringify({ error: "Method not allowed. Use POST." }), {
      status: 405,
      headers: {
        "Allow": "POST, OPTIONS",
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      }
    })
  );
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return withSecurityHeaders(
          new Response(JSON.stringify({ error: "Method not allowed. Use GET." }), {
            status: 405,
            headers: { "Allow": "GET, HEAD", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
          })
        );
      }
      const payload = {
        ok: true,
        service: "task-matrix",
        version: "2.0.0",
        configured: {
          gemini: Boolean(env && String(env.GEMINI_API_KEY || "").trim()),
          supabase: Boolean(env && String(env.SUPABASE_URL || "").trim() && String(env.SUPABASE_ANON_KEY || "").trim())
        }
      };
      return withSecurityHeaders(
        new Response(request.method === "HEAD" ? null : JSON.stringify(payload), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
        })
      );
    }

    if (url.pathname === "/api/copilot") {
      return handleApiRoute("/api/copilot", request, url, env, ctx, onCopilotPost);
    }

    if (url.pathname === "/api/notebook") {
      return handleApiRoute("/api/notebook", request, url, env, ctx, onNotebookPost);
    }

    try {
      const assetRes = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetRes);
    } catch (err) {
      logEvent("error", "asset_fetch_error", { path: url.pathname });
      return withSecurityHeaders(new Response("Service temporarily unavailable", { status: 503 }));
    }
  }
};
