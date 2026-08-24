import { performance } from "node:perf_hooks";

import {
  SUPPORTED_SYMBOLS,
  fetchInstrumentSpec,
  fetchKlines,
  fetchTicker,
  getTimeframeDurationMs,
  isTestnetExecutionConfigured,
  normalizeSymbol,
  normalizeTimeframe,
  type InstrumentSpec,
  type RawCandle,
  type SupportedSymbol,
  type TickerSnapshot,
  type Timeframe,
} from "./bybitClient.js";
import {
  analyzeStructure,
  analyzeTrend,
  assessRisk,
  computeEntryTiming,
  computeFibonacci,
  computeIndicators,
  computeSupportResistance,
  generateSignal,
  type IndicatorResult,
} from "./analytics.js";
import { quantizeDecimal } from "./precision.js";
import { DEFAULT_CONFIG, type RobotConfig } from "./types.js";

interface MarketContext {
  symbol: SupportedSymbol;
  timeframe: Timeframe;
  candles: RawCandle[];
  ticker: TickerSnapshot;
  instrument: InstrumentSpec;
  fetchedAt: number;
  snapshotId: string;
}

const contextCache = new Map<string, { expiresAt: number; promise: Promise<MarketContext> }>();
const CACHE_TTL_MS = 15_000;

let config: RobotConfig = structuredClone(DEFAULT_CONFIG);

function roundedPrice(value: number, tickSize: string): number {
  return Number(quantizeDecimal(value, tickSize, "nearest"));
}

async function loadMarketContext(symbolValue: string, timeframeValue = "1h"): Promise<MarketContext> {
  const symbol = normalizeSymbol(symbolValue);
  const timeframe = normalizeTimeframe(timeframeValue);
  const key = `${symbol}:${timeframe}`;
  const cached = contextCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.promise;
  const promise = (async () => {
    const [candles, ticker, instrument] = await Promise.all([
      fetchKlines(symbol, timeframe, 260),
      fetchTicker(symbol),
      fetchInstrumentSpec(symbol),
    ]);
    const lastCandle = candles.at(-1)!;
    return {
      symbol,
      timeframe,
      candles,
      ticker,
      instrument,
      fetchedAt: Date.now(),
      snapshotId: `${symbol}:${timeframe}:${lastCandle.startTime}:${ticker.exchangeTime}`,
    };
  })();
  contextCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, promise });
  try {
    return await promise;
  } catch (error) {
    contextCache.delete(key);
    throw error;
  }
}

function marketDataFrom(context: MarketContext) {
  const { symbol, timeframe, ticker, candles, instrument } = context;
  const latestClosedCandle = candles.at(-1)!;
  const duration = getTimeframeDurationMs(timeframe);
  const closedAt = latestClosedCandle.startTime + duration;
  const isStale = ticker.exchangeTime - closedAt > duration * 2;
  return {
    symbol,
    timeframe,
    price: roundedPrice(ticker.price, instrument.tickSize),
    analysisPrice: roundedPrice(latestClosedCandle.close, instrument.tickSize),
    change24h: roundedPrice(ticker.change24h, instrument.tickSize),
    changePercent24h: Number(ticker.changePercent24h.toFixed(2)),
    volume24h: ticker.volume24h,
    turnover24h: Number(ticker.turnover24h.toFixed(2)),
    volumeUnit: SUPPORTED_SYMBOLS[symbol].baseCoin,
    turnoverUnit: SUPPORTED_SYMBOLS[symbol].quoteCoin,
    high24h: roundedPrice(ticker.high24h, instrument.tickSize),
    low24h: roundedPrice(ticker.low24h, instrument.tickSize),
    bid: roundedPrice(ticker.bid, instrument.tickSize),
    ask: roundedPrice(ticker.ask, instrument.tickSize),
    spread: roundedPrice(ticker.ask - ticker.bid, instrument.tickSize),
    candles,
    dataSource: "bybit" as const,
    candlePolicy: "closed_only" as const,
    latestCandleClosedAt: new Date(closedAt).toISOString(),
    isStale,
    snapshotId: context.snapshotId,
    exchangeTimestamp: new Date(ticker.exchangeTime).toISOString(),
    timestamp: new Date(context.fetchedAt).toISOString(),
  };
}

function analyze(context: MarketContext, activeConfig = config) {
  const indicators = computeIndicators(context.symbol, context.timeframe, context.candles);
  const trendAnalysis = analyzeTrend(context.symbol, context.timeframe, context.candles, indicators);
  const marketStructure = analyzeStructure(context.symbol, context.timeframe, context.candles, indicators);
  const supportResistance = computeSupportResistance(context.symbol, context.timeframe, context.candles, indicators);
  const fibonacci = computeFibonacci(context.symbol, context.timeframe, context.candles);
  const signal = generateSignal(
    context.symbol,
    context.timeframe,
    context.candles,
    indicators,
    trendAnalysis,
    marketStructure,
    supportResistance,
    activeConfig,
    context.ticker.exchangeTime,
  );
  const entryTiming = computeEntryTiming(signal, indicators);
  return { indicators, trendAnalysis, marketStructure, supportResistance, fibonacci, signal, entryTiming };
}

export async function buildMarketData(symbol: string, timeframe = "1h") {
  return marketDataFrom(await loadMarketContext(symbol, timeframe));
}

export async function buildIndicators(symbol: string, timeframe = "1h") {
  const context = await loadMarketContext(symbol, timeframe);
  return computeIndicators(context.symbol, context.timeframe, context.candles);
}

export async function buildTrendAnalysis(symbol: string, timeframe = "1h") {
  const context = await loadMarketContext(symbol, timeframe);
  const indicators = computeIndicators(context.symbol, context.timeframe, context.candles);
  return analyzeTrend(context.symbol, context.timeframe, context.candles, indicators);
}

export async function buildMarketStructure(symbol: string, timeframe = "1h") {
  const context = await loadMarketContext(symbol, timeframe);
  const indicators = computeIndicators(context.symbol, context.timeframe, context.candles);
  return analyzeStructure(context.symbol, context.timeframe, context.candles, indicators);
}

export async function buildSupportResistance(symbol: string, timeframe = "1h") {
  const context = await loadMarketContext(symbol, timeframe);
  const indicators = computeIndicators(context.symbol, context.timeframe, context.candles);
  return computeSupportResistance(context.symbol, context.timeframe, context.candles, indicators);
}

export async function buildFibonacciLevels(symbol: string, timeframe = "1h") {
  const context = await loadMarketContext(symbol, timeframe);
  return computeFibonacci(context.symbol, context.timeframe, context.candles);
}

export async function buildSignal(symbol: string, timeframe = "1h") {
  return analyze(await loadMarketContext(symbol, timeframe)).signal;
}

export async function buildEntryTiming(symbol: string, timeframe = "1h") {
  return analyze(await loadMarketContext(symbol, timeframe)).entryTiming;
}

export async function buildRiskAssessment(symbol: string, accountBalance = config.accountBalance, timeframe = "1h") {
  const context = await loadMarketContext(symbol, timeframe);
  const result = analyze(context);
  return assessRisk(result.signal, result.indicators, context.instrument, config, accountBalance);
}

export async function buildOrderPlan(symbolValue: string, timeframeValue = "1h", accountBalance = config.accountBalance) {
  const context = await loadMarketContext(symbolValue, timeframeValue);
  const analysis = analyze(context);
  const marketData = marketDataFrom(context);
  const side: "Buy" | "Sell" | null = analysis.signal.signalType === "buy"
    ? "Buy"
    : analysis.signal.signalType === "sell" ? "Sell" : null;
  const executionPrice = side === "Buy" ? context.ticker.ask : side === "Sell" ? context.ticker.bid : analysis.signal.entryPrice;
  const executionSignal = {
    ...analysis.signal,
    entryPrice: roundedPrice(executionPrice, context.instrument.tickSize),
  };
  const riskAssessment = assessRisk(
    executionSignal,
    analysis.indicators,
    context.instrument,
    config,
    accountBalance,
  );
  const priceDriftBps = analysis.signal.entryPrice === 0
    ? Number.POSITIVE_INFINITY
    : Math.abs(executionPrice - analysis.signal.entryPrice) / analysis.signal.entryPrice * 10_000;
  return {
    context,
    marketData,
    ...analysis,
    executionSignal,
    side,
    executionPrice: executionSignal.entryPrice,
    priceDriftBps: Number(priceDriftBps.toFixed(2)),
    riskAssessment,
  };
}

export async function buildWatchlist() {
  return Promise.all(config.defaultSymbols.map(async (symbol) => {
    const context = await loadMarketContext(symbol, config.defaultTimeframe);
    const marketData = marketDataFrom(context);
    const signal = analyze(context).signal;
    return {
      symbol,
      timeframe: config.defaultTimeframe,
      price: marketData.price,
      change24h: marketData.change24h,
      changePercent24h: marketData.changePercent24h,
      volume24h: marketData.volume24h,
      turnover24h: marketData.turnover24h,
      signalType: signal.signalType,
      confidence: signal.confidence,
      confidenceIsCalibrated: false as const,
      dataQuality: signal.dataQuality,
      isStale: marketData.isStale,
      lastUpdated: marketData.timestamp,
    };
  }));
}

export async function runFullPipeline(symbolValue: string, timeframeValue = "1h", accountBalance = config.accountBalance) {
  const started = performance.now();
  const stages: Array<{
    stage: string;
    status: "success" | "warning" | "error";
    summary: string;
    processingTimeMs: number;
  }> = [];
  const contextStarted = performance.now();
  const context = await loadMarketContext(symbolValue, timeframeValue);
  const marketData = marketDataFrom(context);
  stages.push({
    stage: "Validated Market Snapshot",
    status: marketData.isStale ? "warning" : "success",
    summary: `${context.candles.length} closed candles; source Bybit; snapshot ${context.snapshotId}`,
    processingTimeMs: Number((performance.now() - contextStarted).toFixed(2)),
  });
  const timeStage = <T>(stage: string, fn: () => T, summary: (value: T) => string, status: (value: T) => "success" | "warning" = () => "success") => {
    const stageStarted = performance.now();
    const value = fn();
    stages.push({
      stage,
      status: status(value),
      summary: summary(value),
      processingTimeMs: Number((performance.now() - stageStarted).toFixed(2)),
    });
    return value;
  };
  const indicators = timeStage(
    "Reference Indicators",
    () => computeIndicators(context.symbol, context.timeframe, context.candles),
    (value) => `RSI ${value.rsi}; MACD histogram ${value.macd.histogram}; ATR ${value.atr}`,
  );
  const trendAnalysis = timeStage(
    "Trend Analysis",
    () => analyzeTrend(context.symbol, context.timeframe, context.candles, indicators),
    (value) => `${value.primaryTrend}; strength ${value.trendStrength}; momentum ${value.momentum}`,
    (value) => value.primaryTrend === "neutral" ? "warning" : "success",
  );
  const marketStructure = timeStage(
    "Confirmed Price Structure",
    () => analyzeStructure(context.symbol, context.timeframe, context.candles, indicators),
    (value) => `Phase ${value.phase}; break ${value.breakDirection ?? "none"}; ${value.orderBlocks.length} confirmed order blocks`,
  );
  const supportResistance = timeStage(
    "Swing Support / Resistance",
    () => computeSupportResistance(context.symbol, context.timeframe, context.candles, indicators),
    (value) => `Nearest support ${value.nearestSupport ?? "none"}; resistance ${value.nearestResistance ?? "none"}`,
  );
  const fibonacci = timeStage(
    "Swing Fibonacci",
    () => computeFibonacci(context.symbol, context.timeframe, context.candles),
    (value) => `${value.direction}; swing ${value.swingLow} to ${value.swingHigh}`,
  );
  const signal = timeStage(
    "Rule-based Signal Score",
    () => generateSignal(
      context.symbol,
      context.timeframe,
      context.candles,
      indicators,
      trendAnalysis,
      marketStructure,
      supportResistance,
      config,
      context.ticker.exchangeTime,
    ),
    (value) => `${value.signalType.toUpperCase()}; score ${value.score}; threshold ${config.minConfidence}`,
    (value) => value.signalType === "buy" || value.signalType === "sell" ? "success" : "warning",
  );
  const entryTiming = timeStage(
    "Entry Plan",
    () => computeEntryTiming(signal, indicators),
    (value) => `${value.recommendedAction.replace(/_/g, " ")}; R:R ${value.riskRewardRatio ?? "n/a"}`,
    (value) => value.recommendedAction === "wait" ? "warning" : "success",
  );
  const riskAssessment = timeStage(
    "Exchange-aware Risk Gate",
    () => assessRisk(signal, indicators, context.instrument, config, accountBalance),
    (value) => `Risk ${value.riskLevel}; max loss $${value.maxLossAmount}; quantity ${value.recommendedPositionSizeExact}`,
    (value) => value.tradable && value.riskLevel !== "very_high" ? "success" : "warning",
  );
  const executionBlockers: string[] = [];
  if (signal.dataQuality !== "good" || marketData.isStale) {
    executionBlockers.push("Market data is stale or insufficient");
  }
  if (signal.signalType !== "buy" && signal.signalType !== "sell") {
    executionBlockers.push(
      signal.signalType === "hold"
        ? `Rule score ${signal.confidence} is below the configured threshold ${config.minConfidence}`
        : "There is no actionable buy or sell signal",
    );
  }
  if (signal.confidence < config.minConfidence) {
    executionBlockers.push(`Signal score is below the configured threshold ${config.minConfidence}`);
  }
  if (!riskAssessment.tradable) {
    executionBlockers.push("Exchange-aware position sizing rejected this order");
  }
  if (config.killSwitch) executionBlockers.push("The trading kill switch is enabled");
  if (config.executionMode === "disabled") executionBlockers.push("Execution mode is disabled");
  if (config.executionMode === "testnet" && !isTestnetExecutionConfigured()) {
    executionBlockers.push("Bybit testnet credentials and execution authorization are not configured");
  }
  const blockers = [...new Set(executionBlockers)];
  const eligible = blockers.length === 0;
  stages.push({
    stage: "Execution Safety Gate",
    status: eligible ? "success" : "warning",
    summary: eligible
      ? `Eligible for separately authorized ${config.executionMode} execution`
      : `No order placed: ${blockers.join("; ")}`,
    processingTimeMs: 0,
  });
  return {
    symbol: context.symbol,
    timeframe: context.timeframe,
    pipelineStages: stages,
    marketData,
    indicators,
    trendAnalysis,
    marketStructure,
    supportResistance,
    fibonacci,
    entryTiming,
    riskAssessment,
    signal,
    execution: {
      orderPlaced: false,
      eligible,
      mode: config.executionMode,
      killSwitch: config.killSwitch,
      blockers,
    },
    totalProcessingTimeMs: Number((performance.now() - started).toFixed(2)),
    executedAt: new Date().toISOString(),
  };
}

export function getConfig(): RobotConfig {
  return structuredClone(config);
}

export function replaceConfig(nextConfig: RobotConfig): RobotConfig {
  config = structuredClone(nextConfig);
  contextCache.clear();
  return getConfig();
}

export function resetConfigForTests(): void {
  config = structuredClone(DEFAULT_CONFIG);
  contextCache.clear();
}

export type { IndicatorResult, MarketContext };
