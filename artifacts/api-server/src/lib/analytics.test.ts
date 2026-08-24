import assert from "node:assert/strict";
import test from "node:test";

import {
  analyzeStructure,
  analyzeTrend,
  assessRisk,
  computeIndicators,
  computeSupportResistance,
  generateSignal,
} from "./analytics.js";
import { runBacktest } from "./backtest.js";
import type { InstrumentSpec, RawCandle } from "./bybitClient.js";
import { decimalCompare, quantizeDecimal } from "./precision.js";
import { DEFAULT_CONFIG, type AnalysisSignal } from "./types.js";
import {
  BacktestBodySchema,
  RobotConfigSchema,
  SymbolSchema,
} from "./validation.js";

function candles(
  count: number,
  priceAt: (index: number) => number,
): RawCandle[] {
  const start = Date.UTC(2025, 0, 1);
  return Array.from({ length: count }, (_, index) => {
    const close = priceAt(index);
    const open = index === 0 ? close : priceAt(index - 1);
    return {
      startTime: start + index * 3_600_000,
      time: new Date(start + index * 3_600_000).toISOString(),
      open,
      high: Math.max(open, close) + 1,
      low: Math.min(open, close) - 1,
      close,
      volume: 100 + (index % 7),
      turnover: (100 + (index % 7)) * close,
      closed: true,
    };
  });
}

test("decimal quantization preserves integer zeroes and exchange increments", () => {
  assert.equal(quantizeDecimal(10, "1"), "10");
  assert.equal(quantizeDecimal(0, "0.001"), "0");
  assert.equal(quantizeDecimal("1.239", "0.01", "down"), "1.23");
  assert.equal(quantizeDecimal("1.235", "0.01", "nearest"), "1.24");
  assert.equal(decimalCompare("0.010", "0.01"), 0);
});

test("flat prices yield neutral Wilder indicators without fabricated momentum", () => {
  const history = candles(260, () => 100);
  const indicators = computeIndicators("BTC/USDT", "1h", history);
  assert.equal(indicators.rsi, 50);
  assert.equal(indicators.ema20, 100);
  assert.equal(indicators.ema50, 100);
  assert.equal(indicators.ema200, 100);
  assert.equal(indicators.macd.value, 0);
  assert.equal(indicators.macd.signal, 0);
  assert.equal(indicators.macd.histogram, 0);
  assert.equal(indicators.stochastic.k, 50);
  assert.equal(indicators.stochastic.d, 50);

  const trend = analyzeTrend("BTC/USDT", "1h", history, indicators);
  const structure = analyzeStructure("BTC/USDT", "1h", history, indicators);
  const levels = computeSupportResistance(
    "BTC/USDT",
    "1h",
    history,
    indicators,
  );
  const now = history.at(-1)!.startTime + 3_600_001;
  const signal = generateSignal(
    "BTC/USDT",
    "1h",
    history,
    indicators,
    trend,
    structure,
    levels,
    DEFAULT_CONFIG,
    now,
  );
  assert.equal(signal.signalType, "hold");
  assert.equal(signal.confidenceIsCalibrated, false);
  assert.equal(signal.stopLoss, null);
  assert.deepEqual(signal.takeProfit, []);
});

test("risk sizing obeys allocation cap, exchange step, and minimums", () => {
  const history = candles(260, (index) => 100 + index * 0.05);
  const indicators = computeIndicators("BTC/USDT", "1h", history);
  const signal: AnalysisSignal = {
    symbol: "BTC/USDT",
    timeframe: "1h",
    signalType: "buy",
    strength: "moderate",
    confidence: 70,
    score: 70,
    confidenceIsCalibrated: false,
    modelVersion: "test",
    dataQuality: "good",
    entryPrice: 100,
    stopLoss: 98,
    takeProfit: [104],
    riskReward: 2,
    reasons: [],
    warnings: [],
    generatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const instrument: InstrumentSpec = {
    symbol: "BTC/USDT",
    bybitSymbol: "BTCUSDT",
    category: "spot",
    tickSize: "0.01",
    qtyStep: "0.001",
    minOrderQty: "0.001",
    minOrderAmount: "5",
    maxMarketOrderQty: "100",
    status: "Trading",
  };
  const result = assessRisk(
    signal,
    indicators,
    instrument,
    DEFAULT_CONFIG,
    10_000,
  );
  assert.equal(result.tradable, true);
  assert.ok(result.positionNotional <= 200);
  assert.equal((Number(result.recommendedPositionSizeExact) * 1_000) % 1, 0);
  assert.equal(result.kellyPercentage, null);
  assert.equal(result.correlationRisk, "unknown");
});

test("validation rejects non-crypto symbols and unsafe config", () => {
  assert.equal(SymbolSchema.safeParse("SPY").success, false);
  assert.equal(SymbolSchema.safeParse("BTC/USDT").success, true);
  assert.equal(
    RobotConfigSchema.safeParse({ ...DEFAULT_CONFIG, riskPerTrade: 25 })
      .success,
    false,
  );
  const { maxTradeAllocation: _legacyMissingField, ...legacyConfig } =
    DEFAULT_CONFIG;
  assert.equal(RobotConfigSchema.parse(legacyConfig).maxTradeAllocation, 0.02);
  assert.equal(
    RobotConfigSchema.safeParse({ ...DEFAULT_CONFIG, maxTradeAllocation: 0.25 })
      .success,
    false,
  );
  assert.equal(
    RobotConfigSchema.safeParse({
      ...DEFAULT_CONFIG,
      maxTradeAllocation: 0.1,
      maxPortfolioAllocation: 0.05,
    }).success,
    false,
  );
  assert.equal(
    RobotConfigSchema.safeParse({
      ...DEFAULT_CONFIG,
      executionMode: "testnet",
      balanceSource: "configured",
    }).success,
    false,
  );
  assert.equal(
    BacktestBodySchema.safeParse({
      symbol: "BTC/USDT",
      candleCount: 300,
      walkForwardFolds: 3,
    }).success,
    false,
  );
});

test("backtest is deterministic and documents its anti-lookahead assumptions", () => {
  const history = candles(
    340,
    (index) => 100 + index * 0.08 + Math.sin(index / 6) * 2,
  );
  const config = { ...DEFAULT_CONFIG, minConfidence: 50 };
  const first = runBacktest("BTC/USDT", "1h", history, config);
  const second = runBacktest("BTC/USDT", "1h", history, config);
  assert.deepEqual(first, second);
  assert.equal(first.methodology.closedCandlesOnly, true);
  assert.equal(first.methodology.nextBarEntry, true);
  assert.equal(first.methodology.conservativeSameBarStopPriority, true);
  assert.equal(first.methodology.includesFees, true);
  assert.equal(first.methodology.includesSlippage, true);
  assert.equal(first.methodology.confidenceCalibrated, false);
});
