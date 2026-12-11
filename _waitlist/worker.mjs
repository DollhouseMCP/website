export const waitlistPath = "/api/pricing/waitlist";
export const waitlistProducts = Object.freeze(["team", "business", "supervision-gateway", "mcp-aql-adapters"]);
const products = new Set(waitlistProducts);
const maxBody = 4096;
const retentionSeconds = 365 * 24 * 60 * 60;

async function readFields(request) {
  if (Number(request.headers.get("content-length")) > maxBody || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return new URLSearchParams(text + decoder.decode());
      size += value.byteLength;
      if (size > maxBody) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function reply(request, status, message) {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (status === 405) headers.Allow = "POST";
  if (status === 429) headers["Retry-After"] = "60";
  if (request.headers.get("accept")?.toLowerCase().includes("application/json")) {
    return Response.json({ joined: status === 200, message }, { status, headers });
  }
  // Only fixed strings are rendered; never reflect submission data.
  headers["Content-Type"] = "text/html; charset=utf-8";
  headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";
  return new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" ' +
    'content="width=device-width"><title>Pricing waitlist</title><main><h1>' +
    message + '</h1><p><a href="/pricing/#pricing-waitlist">Back to pricing</a></p></main></html>',
    { status, headers }
  );
}

function isSameOrigin(request, siteOrigin) {
  const origin = request.headers.get("origin");
  if (origin !== null) return origin === siteOrigin;
  if (request.headers.get("sec-fetch-site") === "same-origin") return true;
  const referer = request.headers.get("referer");
  return referer !== null && URL.canParse(referer) && new URL(referer).origin === siteOrigin;
}

export default {
  async fetch(request, env) {
    const send = (status, message) => reply(request, status, message);
    const url = new URL(request.url);
    if (url.pathname !== waitlistPath || url.origin !== env.SITE_ORIGIN) return send(404, "Not found.");
    if (request.method !== "POST") return send(405, "Use the pricing page to join.");
    if (env.INTAKE_ENABLED !== "true" || !env.WAITLIST_DB || !env.WAITLIST_RATE_LIMITER) {
      return send(503, "The waitlist is temporarily unavailable.");
    }
    if (!isSameOrigin(request, env.SITE_ORIGIN)) return send(403, "Use the pricing page to join.");
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/x-www-form-urlencoded") {
      return send(415, "Use the pricing page to join.");
    }
    const ip = request.headers.get("CF-Connecting-IP");
    if (!ip) return send(503, "The waitlist is temporarily unavailable.");
    try {
      const limit = await env.WAITLIST_RATE_LIMITER.limit({ key: ip });
      if (!limit.success) return send(429, "Too many requests. Try again later.");
      const fields = await readFields(request).catch(() => null);
      if (fields?.getAll("product").length !== 1 || fields.getAll("email").length !== 1 ||
          fields.getAll("website").length > 1 || fields.get("website")) {
        return send(400, "Please check your request.");
      }
      const product = fields.get("product");
      const email = fields.get("email").trim();
      if (!products.has(product) || email.length > 254 ||
          !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email)) {
        return send(400, "Choose a plan or add-on and enter a valid email.");
      }

      // No subscription, account creation, email send, or event tracking.
      const result = await env.WAITLIST_DB.prepare(
        "INSERT INTO pricing_waitlist (product, email) VALUES (?, ?) ON CONFLICT (product, email) DO NOTHING"
      ).bind(product, email).run();
      if (!result.success) return send(503, "The waitlist is temporarily unavailable.");
      return send(200, "You’re on the waitlist.");
    } catch {
      return send(503, "The waitlist is temporarily unavailable.");
    }
  },

  async scheduled(_controller, env) {
    const result = await env.WAITLIST_DB.prepare(
      "DELETE FROM pricing_waitlist WHERE created_at < ?"
    ).bind(Math.floor(Date.now() / 1000) - retentionSeconds).run();
    if (!result.success) throw new Error("Pricing waitlist retention failed");
  },
};
