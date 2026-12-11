import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import worker, { waitlistProducts } from "../_waitlist/worker.mjs";

const origin = "https://dollhousemcp.com";
const endpoint = `${origin}/api/pricing/waitlist`;
const sample = "test@example.test";
function request(fields = { product: "team", email: sample }, headers = {}, path = endpoint) {
  const requestHeaders = new Headers({
    Origin: origin,
    Accept: "application/json",
    "CF-Connecting-IP": "192.0.2.1",
  });
  for (const [name, value] of Object.entries(headers)) {
    if (value === null) requestHeaders.delete(name);
    else requestHeaders.set(name, value);
  }
  return new Request(path, {
    method: "POST",
    headers: requestHeaders,
    body: new URLSearchParams(fields),
  });
}

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(readFileSync(new URL("../_waitlist/migrations/0001_waitlist.sql", import.meta.url), "utf8"));
  const env = {
    SITE_ORIGIN: origin,
    INTAKE_ENABLED: "true",
    WAITLIST_DB: { prepare: (sql) => ({ bind: (...args) => ({ run: async () => {
      db.prepare(sql).run(...args);
      return { success: true };
    } }) }) },
    WAITLIST_RATE_LIMITER: { limit: async () => ({ success: true }) },
  };
  return { env, db, count: () => db.prepare("SELECT count(*) AS n FROM pricing_waitlist").get().n };
}

test("stores an interest once per email and product, including case-insensitive retries", async (t) => {
  const { env, db, count } = fixture(t);
  for (const fields of [
    { product: "team", email: sample },
    { product: "team", email: sample.toUpperCase() },
    { product: "business", email: sample },
    { product: "supervision-gateway", email: sample },
    { product: "mcp-aql-adapters", email: sample },
  ]) {
    const response = await worker.fetch(request(fields), env);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).joined, true);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  assert.equal(count(), 4);
  assert.equal(db.prepare("SELECT email FROM pricing_waitlist WHERE product = 'team'").get().email, sample);
});

test("accepts every configured waitlist option and rejects unlisted products", async (t) => {
  const { env, count } = fixture(t);
  for (const product of waitlistProducts) {
    const response = await worker.fetch(request({ product, email: sample }), env);
    assert.equal(response.status, 200, product);
  }
  for (const product of ["free", "pro", "dollhouse-mcp", "enterprise"]) {
    const response = await worker.fetch(request({ product, email: sample }), env);
    assert.equal(response.status, 400, product);
  }
  assert.equal(count(), waitlistProducts.length);
});

test("negotiates JSON with a mixed-case Accept value and multiple media types", async (t) => {
  const { env } = fixture(t);
  const response = await worker.fetch(request(undefined, { Accept: "Application/JSON, */*" }), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^application\/json\b/);
  assert.equal((await response.json()).joined, true);
});

test("uses same-origin fallbacks only when Origin is absent", async (t) => {
  const { env, count } = fixture(t);
  for (const headers of [
    { Origin: null, "Sec-Fetch-Site": "same-origin" },
    { Origin: null, Referer: `${origin}/pricing/?plan=team` },
  ]) {
    assert.equal((await worker.fetch(request(undefined, headers), env)).status, 200);
  }
  for (const headers of [
    { Origin: null },
    { Origin: null, "Sec-Fetch-Site": "same-site" },
    { Origin: null, Referer: "not a URL" },
    { Origin: null, Referer: `${origin}.example/pricing/` },
    { Origin: null, Referer: "http://dollhousemcp.com/pricing/" },
    { Origin: null, Referer: "https://dollhousemcp.com:8443/pricing/" },
    { Origin: "null", "Sec-Fetch-Site": "same-origin" },
    { Origin: "", Referer: `${origin}/pricing/` },
    { Origin: "https://other.example", "Sec-Fetch-Site": "same-origin", Referer: `${origin}/pricing/` },
  ]) {
    assert.equal((await worker.fetch(request(undefined, headers), env)).status, 403, JSON.stringify(headers));
  }
  assert.equal(count(), 1);
});

test("rejects invalid origin, method, host, route, body, product, email, and bot trap", async (t) => {
  const { env, count } = fixture(t);
  for (const [input, status] of [
    [request(undefined, { Origin: "https://other.example" }), 403],
    [new Request(endpoint), 405],
    [request(undefined, {}, "https://other.example/api/pricing/waitlist"), 404],
    [request(undefined, {}, `${origin}/other`), 404],
    [request(undefined, { "Content-Type": "text/plain" }), 415],
    [request({ product: "team", email: "x".repeat(5000) }), 400],
    [request({ product: "enterprise", email: sample }), 400],
    [request({ product: "team", email: "not-an-email" }), 400],
    [request({ product: "team", email: sample, website: "filled" }), 400],
    [request(new URLSearchParams([["product", "team"], ["email", sample], ["email", "other@example.test"]])), 400],
  ]) {
    assert.equal((await worker.fetch(input, env)).status, status);
  }
  assert.equal(count(), 0);
});

test("does not claim success if intake is closed, rate-limited, or storage fails", async (t) => {
  const { env, count } = fixture(t);
  assert.equal((await worker.fetch(request(), { ...env, INTAKE_ENABLED: "false" })).status, 503);
  assert.equal((await worker.fetch(request(), { ...env, WAITLIST_RATE_LIMITER: undefined })).status, 503);
  const limited = await worker.fetch(request(), {
    ...env, WAITLIST_RATE_LIMITER: { limit: async () => ({ success: false }) },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  const unavailable = await worker.fetch(request(), { ...env, WAITLIST_DB: { prepare: () => { throw new Error(); } } });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).joined, false);
  assert.equal(count(), 0);
});

test("native form submission has a same-site status page without echoing the email", async (t) => {
  const { env, count } = fixture(t);
  const response = await worker.fetch(request(undefined, { Accept: "text/html" }), env);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /href="\/pricing\/#pricing-waitlist"/);
  assert.ok(!html.includes(sample));
  assert.equal(count(), 1);
});

test("scheduled retention deletes stale rows, not new requests", async (t) => {
  const { env, db, count } = fixture(t);
  await worker.fetch(request(), env);
  db.prepare("INSERT INTO pricing_waitlist(product, email, created_at) VALUES ('team', 'old@example.test', 1)").run();
  await worker.scheduled(null, env);
  assert.equal(count(), 1);
  assert.equal(db.prepare("SELECT email FROM pricing_waitlist").get().email, sample);
});
