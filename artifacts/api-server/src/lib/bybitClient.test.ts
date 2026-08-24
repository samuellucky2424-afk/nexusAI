import assert from "node:assert/strict";
import test from "node:test";

import { BybitError, bybitPrivatePost, fetchKlines, normalizeSymbol, normalizeTimeframe } from "./bybitClient.js";

test("symbol and timeframe allowlists reject accidental cross-asset mapping", () => {
  assert.equal(normalizeSymbol("btc/usdt"), "BTC/USDT");
  assert.equal(normalizeSymbol("BTC/USD"), "BTC/USDT");
  assert.equal(normalizeSymbol("dot/usdt"), "DOT/USDT");
  assert.equal(normalizeSymbol("trx/usdt"), "TRX/USDT");
  assert.throws(() => normalizeSymbol("BNB/USDT"), RangeError);
  assert.throws(() => normalizeSymbol("SPY"), RangeError);
  assert.throws(() => normalizeSymbol("EUR/USD"), RangeError);
  assert.equal(normalizeTimeframe("4H"), "4h");
  assert.throws(() => normalizeTimeframe("2h"), RangeError);
});

test("kline ingestion sorts ascending and removes the live candle", { concurrency: false }, async () => {
  const originalFetch = globalThis.fetch;
  const exchangeTime = 1_800_000_000_000;
  const hour = 3_600_000;
  const currentStart = Math.floor(exchangeTime / hour) * hour;
  const rows = Array.from({ length: 222 }, (_, offset) => {
    const start = currentStart - offset * hour;
    return [String(start), "100", "102", "99", "101", "10", "1010"];
  });
  globalThis.fetch = async (input) => {
    const url = String(input);
    const result = url.includes("/v5/market/time") ? { timeSecond: String(exchangeTime / 1_000) } : { list: rows };
    return new Response(JSON.stringify({ retCode: 0, retMsg: "OK", result, time: exchangeTime }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await fetchKlines("BTC/USDT", "1h", 220);
    assert.equal(result.length, 220);
    assert.ok(result.every((candle) => candle.closed));
    assert.ok(result.every((candle) => candle.startTime + hour <= exchangeTime));
    assert.ok(result.every((candle, index) => index === 0 || candle.startTime > result[index - 1].startTime));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("exchange errors fail closed without synthetic candles", { concurrency: false }, async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ retCode: 10001, retMsg: "bad request", result: {} }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  try {
    await assert.rejects(() => fetchKlines("ETH/USDT", "1h", 220), BybitError);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("private REST operations are unreachable outside explicit testnet mode", { concurrency: false }, async () => {
  const previousEnvironment = process.env.BYBIT_ENV;
  const previousFlag = process.env.ALLOW_TESTNET_EXECUTION;
  process.env.BYBIT_ENV = "mainnet";
  process.env.ALLOW_TESTNET_EXECUTION = "true";
  try {
    await assert.rejects(() => bybitPrivatePost("/v5/order/create", {}), /hard-disabled/);
  } finally {
    if (previousEnvironment == null) delete process.env.BYBIT_ENV;
    else process.env.BYBIT_ENV = previousEnvironment;
    if (previousFlag == null) delete process.env.ALLOW_TESTNET_EXECUTION;
    else process.env.ALLOW_TESTNET_EXECUTION = previousFlag;
  }
});
