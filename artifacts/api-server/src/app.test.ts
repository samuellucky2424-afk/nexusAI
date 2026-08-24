import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";

test("HTTP boundary validates input, auth, CORS, and security headers", async () => {
  process.env.DATABASE_URL = "postgresql://nexus:nexus@127.0.0.1:1/nexus";
  process.env.NEXUS_API_KEY = "test-administrative-key";
  process.env.NODE_ENV = "test";
  const [{ default: app }, { pool }] = await Promise.all([
    import("./app.js"),
    import("@workspace/db"),
  ]);
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  try {
    const health = await fetch(`${base}/api/healthz`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("cache-control"), "no-store");

    const invalid = await fetch(`${base}/api/market-data?symbol=SPY&timeframe=1h`);
    assert.equal(invalid.status, 400);
    const invalidBody = await invalid.json() as { error: { code: string } };
    assert.equal(invalidBody.error.code, "VALIDATION_ERROR");

    const unauthorized = await fetch(`${base}/api/pipeline/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "BTC/USDT", timeframe: "1h" }),
    });
    assert.equal(unauthorized.status, 401);

    const forbiddenOrigin = await fetch(`${base}/api/healthz`, { headers: { origin: "https://attacker.invalid" } });
    assert.equal(forbiddenOrigin.status, 403);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await pool.end();
  }
});
