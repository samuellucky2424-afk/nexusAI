import assert from "node:assert/strict";
import test from "node:test";

import type { AutoScanDependencies } from "./autoScanner.js";
import { DEFAULT_CONFIG } from "./types.js";

process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/nexus_test";

const { autoOrderIdempotencyKey, runAutoScanCycle } =
  await import("./autoScanner.js");

function plan(
  symbol: "BTC/USDT" | "ETH/USDT",
  signalType: "buy" | "sell",
  spreadBps = 1,
) {
  const midpoint = 100;
  const halfSpread = (midpoint * spreadBps) / 20_000;
  return {
    context: { symbol, timeframe: "1h" as const },
    marketData: {
      bid: midpoint - halfSpread,
      ask: midpoint + halfSpread,
      turnover24h: 1_000_000,
      isStale: false,
      latestCandleClosedAt: "2026-07-23T10:00:00.000Z",
    },
    signal: { signalType, confidence: 75, dataQuality: "good" },
  };
}

test("automatic scanner places only liquid BUY signals and reuses the closed-candle key", async () => {
  const placed: string[] = [];
  const plans = {
    "BTC/USDT": plan("BTC/USDT", "buy"),
    "ETH/USDT": plan("ETH/USDT", "sell"),
  };
  const dependencies: AutoScanDependencies = {
    symbols: ["BTC/USDT", "ETH/USDT"],
    getConfig: () => ({
      ...DEFAULT_CONFIG,
      autoTrading: true,
      killSwitch: false,
      executionMode: "testnet",
      balanceSource: "testnet",
    }),
    buildOrderPlan: async (symbol) => plans[symbol as keyof typeof plans],
    placePaperOrder: async () => ({ idempotentReplay: false }),
    placeTestnetOrder: async (_symbol, _timeframe, idempotencyKey) => {
      placed.push(idempotencyKey);
      return { idempotentReplay: placed.length > 1 };
    },
  };

  const first = await runAutoScanCycle(dependencies);
  const second = await runAutoScanCycle(dependencies);
  assert.equal(first.scannedSymbols, 2);
  assert.equal(first.actionableBuys, 1);
  assert.equal(first.ordersPlaced, 1);
  assert.equal(second.idempotentReplays, 1);
  assert.equal(placed[0], placed[1]);
  assert.equal(
    placed[0],
    autoOrderIdempotencyKey("testnet", plans["BTC/USDT"]),
  );
});

test("automatic scanner submits at most one new order per 10-second cycle", async () => {
  const placed: string[] = [];
  const plans = {
    "BTC/USDT": plan("BTC/USDT", "buy"),
    "ETH/USDT": plan("ETH/USDT", "buy"),
  };
  const cycle = await runAutoScanCycle({
    symbols: ["BTC/USDT", "ETH/USDT"],
    getConfig: () => ({
      ...DEFAULT_CONFIG,
      autoTrading: true,
      killSwitch: false,
      executionMode: "testnet",
      balanceSource: "testnet",
    }),
    buildOrderPlan: async (symbol) => plans[symbol as keyof typeof plans],
    placePaperOrder: async () => ({ idempotentReplay: false }),
    placeTestnetOrder: async (symbol) => {
      placed.push(symbol);
      return { idempotentReplay: false };
    },
  });

  assert.equal(cycle.actionableBuys, 2);
  assert.equal(cycle.ordersPlaced, 1);
  assert.equal(cycle.skippedSymbols, 1);
  assert.deepEqual(placed, ["BTC/USDT"]);
});
test("automatic scanner stays idle unless armed and rejects a wide order book", async () => {
  let builds = 0;
  const base: AutoScanDependencies = {
    symbols: ["BTC/USDT"],
    getConfig: () => DEFAULT_CONFIG,
    buildOrderPlan: async () => {
      builds += 1;
      return plan("BTC/USDT", "buy", 30);
    },
    placePaperOrder: async () => ({ idempotentReplay: false }),
    placeTestnetOrder: async () => ({ idempotentReplay: false }),
  };
  const idle = await runAutoScanCycle(base);
  assert.equal(idle.active, false);
  assert.equal(builds, 0);

  const armed = await runAutoScanCycle({
    ...base,
    getConfig: () => ({
      ...DEFAULT_CONFIG,
      autoTrading: true,
      killSwitch: false,
      executionMode: "paper",
    }),
  });
  assert.equal(armed.active, true);
  assert.equal(armed.ordersPlaced, 0);
  assert.equal(armed.skippedSymbols, 1);
});
