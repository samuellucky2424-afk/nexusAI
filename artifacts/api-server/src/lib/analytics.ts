import type { InstrumentSpec, RawCandle, SupportedSymbol, Timeframe } from "./bybitClient.js";
import { getTimeframeDurationMs } from "./bybitClient.js";
import { decimalCompare, quantizeDecimal } from "./precision.js";
import type { AnalysisSignal, RobotConfig } from "./types.js";

const round = (value: number, digits = 8): number => Number(value.toFixed(digits));

function requireHistory(candles: RawCandle[], minimum = 220): void {
  if (candles.length < minimum) throw new RangeError(`At least ${minimum} closed candles are required`);
}

function sma(values: number[], period: number): number {
  if (values.length < period) throw new RangeError(`SMA(${period}) requires ${period} values`);
  const slice = values.slice(-period);
  return slice.reduce((sum, value) => sum + value, 0) / period;
}

function emaSeries(values: number[], period: number): Array<number | null> {
  if (values.length < period) throw new RangeError(`EMA(${period}) requires ${period} values`);
  const output: Array<number | null> = Array(values.length).fill(null);
  let ema = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  output[period - 1] = ema;
  const multiplier = 2 / (period + 1);
  for (let index = period; index < values.length; index += 1) {
    ema = values[index] * multiplier + ema * (1 - multiplier);
    output[index] = ema;
  }
  return output;
}

function lastDefined(values: Array<number | null>): number {
  const value = values.at(-1);
  if (value == null || !Number.isFinite(value)) throw new RangeError("Indicator is not available");
  return value;
}

function computeRsiSeries(closes: number[], period = 14): Array<number | null> {
  if (closes.length < period + 1) throw new RangeError(`RSI(${period}) requires ${period + 1} closes`);
  const output: Array<number | null> = Array(closes.length).fill(null);
  let gain = 0;
  let loss = 0;
  for (let index = 1; index <= period; index += 1) {
    const difference = closes[index] - closes[index - 1];
    gain += Math.max(0, difference);
    loss += Math.max(0, -difference);
  }
  let averageGain = gain / period;
  let averageLoss = loss / period;
  const toRsi = () => {
    if (averageGain === 0 && averageLoss === 0) return 50;
    if (averageLoss === 0) return 100;
    if (averageGain === 0) return 0;
    return 100 - 100 / (1 + averageGain / averageLoss);
  };
  output[period] = toRsi();
  for (let index = period + 1; index < closes.length; index += 1) {
    const difference = closes[index] - closes[index - 1];
    averageGain = (averageGain * (period - 1) + Math.max(0, difference)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(0, -difference)) / period;
    output[index] = toRsi();
  }
  return output;
}

function computeAtrSeries(candles: RawCandle[], period = 14): Array<number | null> {
  if (candles.length < period + 1) throw new RangeError(`ATR(${period}) requires ${period + 1} candles`);
  const trueRanges = candles.map((candle, index) => index === 0
    ? candle.high - candle.low
    : Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - candles[index - 1].close),
      Math.abs(candle.low - candles[index - 1].close),
    ));
  const output: Array<number | null> = Array(candles.length).fill(null);
  let atr = trueRanges.slice(1, period + 1).reduce((sum, value) => sum + value, 0) / period;
  output[period] = atr;
  for (let index = period + 1; index < candles.length; index += 1) {
    atr = (atr * (period - 1) + trueRanges[index]) / period;
    output[index] = atr;
  }
  return output;
}

function stochasticK(candles: RawCandle[], endIndex: number, period = 14): number {
  const start = endIndex - period + 1;
  if (start < 0) throw new RangeError("Insufficient candles for stochastic oscillator");
  const window = candles.slice(start, endIndex + 1);
  const highest = Math.max(...window.map((candle) => candle.high));
  const lowest = Math.min(...window.map((candle) => candle.low));
  return highest === lowest ? 50 : ((candles[endIndex].close - lowest) / (highest - lowest)) * 100;
}

export interface IndicatorResult {
  symbol: SupportedSymbol;
  timeframe: Timeframe;
  rsi: number;
  macd: { value: number; signal: number; histogram: number };
  ema20: number;
  ema50: number;
  ema200: number;
  bollingerBands: { upper: number; middle: number; lower: number; bandwidth: number };
  atr: number;
  stochastic: { k: number; d: number };
  volume: { current: number; average: number; ratio: number };
  timestamp: string;
}

export function computeIndicators(
  symbol: SupportedSymbol,
  timeframe: Timeframe,
  candles: RawCandle[],
): IndicatorResult {
  requireHistory(candles);
  const closes = candles.map((candle) => candle.close);
  const ema12Series = emaSeries(closes, 12);
  const ema26Series = emaSeries(closes, 26);
  const macdValues: number[] = [];
  for (let index = 25; index < closes.length; index += 1) {
    macdValues.push((ema12Series[index] as number) - (ema26Series[index] as number));
  }
  const macdSignalSeries = emaSeries(macdValues, 9);
  const macd = macdValues.at(-1) as number;
  const macdSignal = lastDefined(macdSignalSeries);
  const ema20 = lastDefined(emaSeries(closes, 20));
  const ema50 = lastDefined(emaSeries(closes, 50));
  const ema200 = lastDefined(emaSeries(closes, 200));
  const middle = sma(closes, 20);
  const recent20 = closes.slice(-20);
  const standardDeviation = Math.sqrt(
    recent20.reduce((sum, close) => sum + (close - middle) ** 2, 0) / recent20.length,
  );
  const upper = middle + standardDeviation * 2;
  const lower = middle - standardDeviation * 2;
  const lastIndex = candles.length - 1;
  const kValues = [lastIndex - 2, lastIndex - 1, lastIndex].map((index) => stochasticK(candles, index));
  const currentVolume = candles.at(-1)!.volume;
  const previousVolumes = candles.slice(-21, -1).map((candle) => candle.volume);
  const averageVolume = previousVolumes.reduce((sum, volume) => sum + volume, 0) / previousVolumes.length;
  return {
    symbol,
    timeframe,
    rsi: round(lastDefined(computeRsiSeries(closes)), 2),
    macd: {
      value: round(macd),
      signal: round(macdSignal),
      histogram: round(macd - macdSignal),
    },
    ema20: round(ema20),
    ema50: round(ema50),
    ema200: round(ema200),
    bollingerBands: {
      upper: round(upper),
      middle: round(middle),
      lower: round(lower),
      bandwidth: round(middle === 0 ? 0 : ((upper - lower) / middle) * 100, 2),
    },
    atr: round(lastDefined(computeAtrSeries(candles))),
    stochastic: { k: round(kValues[2], 2), d: round(sma(kValues, 3), 2) },
    volume: {
      current: round(currentVolume, 4),
      average: round(averageVolume, 4),
      ratio: round(averageVolume === 0 ? 0 : currentVolume / averageVolume, 2),
    },
    timestamp: candles.at(-1)!.time,
  };
}

interface SwingPoint {
  index: number;
  price: number;
  type: "high" | "low";
}

function findSwings(candles: RawCandle[], wing = 2): SwingPoint[] {
  const swings: SwingPoint[] = [];
  for (let index = wing; index < candles.length - wing; index += 1) {
    const neighbours = candles.slice(index - wing, index + wing + 1);
    if (neighbours.every((candle, neighbour) => neighbour === wing || candles[index].high > candle.high)) {
      swings.push({ index, price: candles[index].high, type: "high" });
    }
    if (neighbours.every((candle, neighbour) => neighbour === wing || candles[index].low < candle.low)) {
      swings.push({ index, price: candles[index].low, type: "low" });
    }
  }
  return swings;
}

export function analyzeTrend(
  symbol: SupportedSymbol,
  timeframe: Timeframe,
  candles: RawCandle[],
  indicators: IndicatorResult,
) {
  const price = candles.at(-1)!.close;
  const alignment = price > indicators.ema20 && indicators.ema20 > indicators.ema50 && indicators.ema50 > indicators.ema200
    ? 1
    : price < indicators.ema20 && indicators.ema20 < indicators.ema50 && indicators.ema50 < indicators.ema200
      ? -1
      : 0;
  const spreadStrength = Math.min(100, Math.abs(indicators.ema20 - indicators.ema200) / Math.max(indicators.atr, Number.EPSILON) * 12);
  const primaryTrend = alignment === 1
    ? spreadStrength >= 60 ? "strong_bullish" : "bullish"
    : alignment === -1
      ? spreadStrength >= 60 ? "strong_bearish" : "bearish"
      : "neutral";
  const directionOver = (period: number) => {
    const prior = candles.at(-period)!.close;
    const change = (price - prior) / Math.max(indicators.atr, Number.EPSILON);
    return change > 0.5 ? "up" : change < -0.5 ? "down" : "sideways";
  };
  const recentCloses = candles.slice(-6).map((candle) => candle.close);
  const earlierCloses = candles.slice(-11, -5).map((candle) => candle.close);
  const recentSlope = recentCloses.at(-1)! - recentCloses[0];
  const earlierSlope = earlierCloses.at(-1)! - earlierCloses[0];
  const sameDirection = Math.sign(recentSlope) === Math.sign(earlierSlope);
  const momentum = !sameDirection
    ? "reversing"
    : Math.abs(recentSlope) > Math.abs(earlierSlope) * 1.2
      ? "accelerating"
      : Math.abs(recentSlope) < Math.abs(earlierSlope) * 0.8
        ? "decelerating"
        : "steady";
  const swings = findSwings(candles);
  const highs = swings.filter((swing) => swing.type === "high").slice(-2);
  const lows = swings.filter((swing) => swing.type === "low").slice(-2);
  return {
    symbol,
    timeframe,
    primaryTrend,
    shortTermTrend: directionOver(6),
    mediumTermTrend: directionOver(21),
    longTermTrend: alignment === 1 ? "up" : alignment === -1 ? "down" : "sideways",
    trendStrength: round(spreadStrength, 1),
    momentum,
    higherHighs: highs.length === 2 && highs[1].price > highs[0].price,
    higherLows: lows.length === 2 && lows[1].price > lows[0].price,
    timestamp: candles.at(-1)!.time,
  };
}

function clusterLevels(points: SwingPoint[], currentPrice: number, atr: number, type: "support" | "resistance") {
  const eligible = points
    .filter((point) => point.type === (type === "support" ? "low" : "high"))
    .filter((point) => type === "support" ? point.price < currentPrice : point.price > currentPrice)
    .sort((left, right) => Math.abs(left.price - currentPrice) - Math.abs(right.price - currentPrice));
  const clusters: Array<{ prices: number[] }> = [];
  for (const point of eligible) {
    const cluster = clusters.find((candidate) => Math.abs(sma(candidate.prices, candidate.prices.length) - point.price) <= atr * 0.35);
    if (cluster) cluster.prices.push(point.price);
    else clusters.push({ prices: [point.price] });
  }
  return clusters.slice(0, 4).map((cluster) => ({
    price: round(sma(cluster.prices, cluster.prices.length)),
    strength: Math.min(100, 40 + cluster.prices.length * 12),
    touches: cluster.prices.length,
    type: "static" as const,
  }));
}

export function analyzeStructure(
  symbol: SupportedSymbol,
  timeframe: Timeframe,
  candles: RawCandle[],
  indicators: IndicatorResult,
) {
  const swings = findSwings(candles);
  const price = candles.at(-1)!.close;
  const priorHigh = swings.filter((swing) => swing.type === "high" && swing.index < candles.length - 3).at(-1);
  const priorLow = swings.filter((swing) => swing.type === "low" && swing.index < candles.length - 3).at(-1);
  const bullishBreak = priorHigh != null && price > priorHigh.price;
  const bearishBreak = priorLow != null && price < priorLow.price;
  const recentHighs = swings.filter((swing) => swing.type === "high").slice(-2);
  const recentLows = swings.filter((swing) => swing.type === "low").slice(-2);
  const previouslyBullish = recentHighs.length === 2 && recentLows.length === 2
    && recentHighs[1].price > recentHighs[0].price && recentLows[1].price > recentLows[0].price;
  const previouslyBearish = recentHighs.length === 2 && recentLows.length === 2
    && recentHighs[1].price < recentHighs[0].price && recentLows[1].price < recentLows[0].price;
  const breakIndex = bullishBreak || bearishBreak ? candles.length - 1 : -1;
  const orderBlocks: Array<{ type: "bullish" | "bearish"; high: number; low: number; strength: number }> = [];
  if (breakIndex > 0) {
    const desiredBearishCandle = bullishBreak;
    for (let index = breakIndex - 1; index >= Math.max(0, breakIndex - 12); index -= 1) {
      const candle = candles[index];
      if ((desiredBearishCandle && candle.close < candle.open) || (!desiredBearishCandle && candle.close > candle.open)) {
        orderBlocks.push({
          type: bullishBreak ? "bullish" : "bearish",
          high: round(candle.high),
          low: round(candle.low),
          strength: Math.min(100, round((Math.abs(price - candle.close) / Math.max(indicators.atr, Number.EPSILON)) * 25 + 50, 0)),
        });
        break;
      }
    }
  }
  const fairValueGaps: Array<{ direction: "bullish" | "bearish"; high: number; low: number; filled: boolean }> = [];
  for (let index = Math.max(2, candles.length - 60); index < candles.length; index += 1) {
    const left = candles[index - 2];
    const current = candles[index];
    if (current.low > left.high) {
      const filled = candles.slice(index + 1).some((candle) => candle.low <= left.high);
      fairValueGaps.push({ direction: "bullish", high: round(current.low), low: round(left.high), filled });
    } else if (current.high < left.low) {
      const filled = candles.slice(index + 1).some((candle) => candle.high >= left.low);
      fairValueGaps.push({ direction: "bearish", high: round(left.low), low: round(current.high), filled });
    }
  }
  const volatilityPercent = indicators.atr / price * 100;
  const phase = price > indicators.ema200
    ? indicators.ema20 > indicators.ema50 ? "markup" : "accumulation"
    : indicators.ema20 < indicators.ema50 ? "markdown" : "distribution";
  return {
    symbol,
    timeframe,
    phase,
    breakOfStructure: bullishBreak || bearishBreak,
    breakDirection: bullishBreak ? "bullish" : bearishBreak ? "bearish" : null,
    changeOfCharacter: (previouslyBullish && bearishBreak) || (previouslyBearish && bullishBreak),
    orderBlocks,
    fairValueGaps: fairValueGaps.filter((gap) => !gap.filled).slice(-4),
    liquidityZones: [
      ...swings.filter((swing) => swing.type === "high").slice(-3).map((swing) => ({ level: round(swing.price), type: "buy_side" as const })),
      ...swings.filter((swing) => swing.type === "low").slice(-3).map((swing) => ({ level: round(swing.price), type: "sell_side" as const })),
    ],
    volatilityPercent: round(volatilityPercent, 2),
    timestamp: candles.at(-1)!.time,
  };
}

export function computeSupportResistance(
  symbol: SupportedSymbol,
  timeframe: Timeframe,
  candles: RawCandle[],
  indicators: IndicatorResult,
) {
  const currentPrice = candles.at(-1)!.close;
  const swings = findSwings(candles);
  const supportLevels = clusterLevels(swings, currentPrice, indicators.atr, "support");
  const resistanceLevels = clusterLevels(swings, currentPrice, indicators.atr, "resistance");
  return {
    symbol,
    timeframe,
    currentPrice: round(currentPrice),
    resistanceLevels,
    supportLevels,
    nearestSupport: supportLevels[0]?.price ?? null,
    nearestResistance: resistanceLevels[0]?.price ?? null,
    timestamp: candles.at(-1)!.time,
  };
}

export function computeFibonacci(symbol: SupportedSymbol, timeframe: Timeframe, candles: RawCandle[]) {
  const swings = findSwings(candles).slice(-12);
  let latest = swings.at(-1);
  let prior = latest ? [...swings].reverse().find((swing) => swing.type !== latest!.type) : undefined;
  if (!latest || !prior) {
    const window = candles.slice(-100);
    const high = Math.max(...window.map((candle) => candle.high));
    const low = Math.min(...window.map((candle) => candle.low));
    latest = { index: candles.length - 1, price: high, type: "high" };
    prior = { index: candles.length - 100, price: low, type: "low" };
  }
  const bullish = prior.type === "low" && latest.type === "high" && prior.index < latest.index;
  const swingHigh = bullish ? latest.price : prior.type === "high" ? prior.price : latest.price;
  const swingLow = bullish ? prior.price : latest.type === "low" ? latest.price : prior.price;
  const range = swingHigh - swingLow;
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const retracementLevels = ratios.map((ratio) => ({
    ratio,
    price: round(bullish ? swingHigh - ratio * range : swingLow + ratio * range),
    label: `${round(ratio * 100, 1)}%`,
    isKey: ratio === 0.382 || ratio === 0.5 || ratio === 0.618,
  }));
  const extensionLevels = [1.272, 1.414, 1.618, 2, 2.618].map((ratio) => ({
    ratio,
    price: round(bullish ? swingLow + ratio * range : swingHigh - ratio * range),
    label: `${round(ratio * 100, 1)}%`,
  }));
  const current = candles.at(-1)!.close;
  const nearest = retracementLevels.reduce((closest, level) =>
    Math.abs(level.price - current) < Math.abs(closest.price - current) ? level : closest);
  return {
    symbol,
    timeframe,
    swingHigh: round(swingHigh),
    swingLow: round(swingLow),
    direction: bullish ? "bullish" : "bearish",
    retracementLevels,
    extensionLevels,
    currentRetracement: round(bullish ? ((swingHigh - current) / range) * 100 : ((current - swingLow) / range) * 100, 1),
    nearestLevel: nearest.price,
    timestamp: candles.at(-1)!.time,
  };
}

export function generateSignal(
  symbol: SupportedSymbol,
  timeframe: Timeframe,
  candles: RawCandle[],
  indicators: IndicatorResult,
  trend: ReturnType<typeof analyzeTrend>,
  structure: ReturnType<typeof analyzeStructure>,
  supportResistance: ReturnType<typeof computeSupportResistance>,
  config: RobotConfig,
  now = Date.now(),
): AnalysisSignal {
  const latest = candles.at(-1)!;
  const duration = getTimeframeDurationMs(timeframe);
  const age = now - (latest.startTime + duration);
  const stale = age > duration * 2;
  let score = 0;
  const reasons: string[] = [];
  const warnings = ["Signal score is rule-based and is not a calibrated probability."];
  const add = (value: number, reason: string) => { score += value; reasons.push(reason); };
  const price = latest.close;
  add(price > indicators.ema20 ? 10 : -10, price > indicators.ema20 ? "Price is above EMA20" : "Price is below EMA20");
  add(indicators.ema20 > indicators.ema50 ? 14 : -14, indicators.ema20 > indicators.ema50 ? "EMA20 is above EMA50" : "EMA20 is below EMA50");
  add(indicators.ema50 > indicators.ema200 ? 18 : -18, indicators.ema50 > indicators.ema200 ? "EMA50 is above EMA200" : "EMA50 is below EMA200");
  add(indicators.macd.histogram > 0 ? 14 : -14, indicators.macd.histogram > 0 ? "MACD histogram is positive" : "MACD histogram is negative");
  if (indicators.rsi >= 52 && indicators.rsi <= config.rsiOverbought) add(10, "RSI confirms bullish momentum without being overbought");
  else if (indicators.rsi <= 48 && indicators.rsi >= config.rsiOversold) add(-10, "RSI confirms bearish momentum without being oversold");
  else if (indicators.rsi > config.rsiOverbought) { add(-5, "RSI is overbought"); warnings.push("Overbought RSI increases reversal risk."); }
  else if (indicators.rsi < config.rsiOversold) { add(5, "RSI is oversold"); warnings.push("Oversold RSI requires reversal confirmation."); }
  if (indicators.stochastic.k > indicators.stochastic.d) add(6, "Stochastic K is above D");
  else add(-6, "Stochastic K is below D");
  if (structure.breakDirection === "bullish") add(16, "Price closed above confirmed swing resistance");
  else if (structure.breakDirection === "bearish") add(-16, "Price closed below confirmed swing support");
  if (indicators.volume.ratio >= 1.2) {
    const direction = latest.close >= latest.open ? 1 : -1;
    add(8 * direction, "Breakout candle has above-average volume");
  }
  score = Math.max(-100, Math.min(100, round(score, 0)));
  const confidence = Math.abs(score);
  const dataQuality = stale ? "stale" : candles.length < 220 ? "insufficient" : "good";
  let signalType: AnalysisSignal["signalType"] = "hold";
  if (dataQuality !== "good") signalType = "no_signal";
  else if (score >= config.minConfidence) signalType = "buy";
  else if (score <= -config.minConfidence) signalType = "sell";
  const direction = signalType === "buy" ? 1 : signalType === "sell" ? -1 : 0;
  const stopDistance = indicators.atr * config.atrMultiplier;
  let stopLoss: number | null = null;
  let takeProfit: number[] = [];
  if (direction !== 0) {
    const structuralStop = direction === 1 ? supportResistance.nearestSupport : supportResistance.nearestResistance;
    const atrStop = price - direction * stopDistance;
    stopLoss = round(structuralStop == null
      ? atrStop
      : direction === 1 ? Math.min(atrStop, structuralStop) : Math.max(atrStop, structuralStop));
    const actualRisk = Math.abs(price - stopLoss);
    takeProfit = [2, 3, 4].map((multiple) => round(price + direction * actualRisk * multiple));
  }
  if (stale) warnings.push("Latest closed candle is stale; trading is blocked.");
  if (signalType === "hold") warnings.push(`Absolute score ${confidence} is below the configured threshold ${config.minConfidence}.`);
  return {
    symbol,
    timeframe,
    signalType,
    strength: confidence >= 80 ? "strong" : confidence >= 65 ? "moderate" : "weak",
    confidence,
    score,
    confidenceIsCalibrated: false,
    modelVersion: "rules-v2.0.0",
    dataQuality,
    entryPrice: round(price),
    stopLoss,
    takeProfit,
    riskReward: takeProfit.length > 0 ? 2 : null,
    reasons,
    warnings,
    generatedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + duration * 2).toISOString(),
  };
}

export function assessRisk(
  signal: AnalysisSignal,
  indicators: IndicatorResult,
  instrument: InstrumentSpec,
  config: RobotConfig,
  accountBalance: number,
) {
  if (!Number.isFinite(accountBalance) || accountBalance <= 0) throw new RangeError("Account balance must be positive and finite");
  const maximumLoss = accountBalance * config.riskPerTrade / 100;
  const entry = signal.entryPrice;
  const stopDistance = signal.stopLoss == null ? 0 : Math.abs(entry - signal.stopLoss);
  const estimatedCostsPerUnit = entry * ((config.feeRateBps * 2 + config.slippageBps * 2) / 10_000);
  const riskPerUnit = stopDistance + estimatedCostsPerUnit;
  const riskQuantity = riskPerUnit > 0 ? maximumLoss / riskPerUnit : 0;
  const allocationQuantity = accountBalance * config.maxTradeAllocation / entry;
  const exchangeMaximum = Number(instrument.maxMarketOrderQty);
  const rawQuantity = signal.signalType === "buy" || signal.signalType === "sell"
    ? Math.min(riskQuantity, allocationQuantity, exchangeMaximum > 0 ? exchangeMaximum : Number.POSITIVE_INFINITY)
    : 0;
  const quantity = quantizeDecimal(rawQuantity, instrument.qtyStep, "down");
  const notional = Number(quantity) * entry;
  const tradable = Number(quantity) > 0
    && decimalCompare(quantity, instrument.minOrderQty) >= 0
    && notional >= Number(instrument.minOrderAmount || "0")
    && instrument.status === "Trading";
  const volatility = indicators.atr / entry * 100;
  const costRatio = stopDistance === 0 ? 100 : estimatedCostsPerUnit / stopDistance * 100;
  const riskScore = Math.min(100, volatility * 10 + costRatio + (signal.dataQuality === "good" ? 0 : 50));
  const riskLevel = riskScore < 20 ? "very_low" : riskScore < 35 ? "low" : riskScore < 55 ? "moderate" : riskScore < 75 ? "high" : "very_high";
  const marketCondition = volatility >= 3
    ? "volatile"
    : indicators.bollingerBands.bandwidth < 2
      ? "ranging"
      : Math.abs(signal.score) >= 65 ? "trending" : "quiet";
  const warnings = [
    "Kelly sizing is disabled because no calibrated win probability exists.",
    "Portfolio correlation is unknown until position data is available.",
  ];
  if (!tradable && rawQuantity > 0) warnings.push("Calculated quantity does not satisfy current exchange minimums or instrument status.");
  if (costRatio > 20) warnings.push("Estimated fees and slippage are large relative to stop distance.");
  return {
    symbol: signal.symbol,
    riskLevel,
    riskScore: round(riskScore, 1),
    volatility: round(volatility, 2),
    maxPositionSize: Number(quantity),
    recommendedPositionSize: tradable ? Number(quantity) : 0,
    recommendedPositionSizeExact: tradable ? quantity : "0",
    positionNotional: round(tradable ? notional : 0, 2),
    maxLossAmount: round(maximumLoss, 2),
    estimatedCostsAmount: round(Number(quantity) * estimatedCostsPerUnit, 2),
    riskPerTrade: config.riskPerTrade,
    kellyPercentage: null,
    drawdownRisk: null,
    correlationRisk: "unknown",
    marketCondition,
    tradable,
    warnings,
    timestamp: signal.generatedAt,
  };
}

export function computeEntryTiming(signal: AnalysisSignal, indicators: IndicatorResult) {
  const action = signal.signalType === "buy"
    ? signal.confidence >= 80 ? "strong_buy" : "buy"
    : signal.signalType === "sell"
      ? signal.confidence >= 80 ? "strong_sell" : "sell"
      : "wait";
  return {
    symbol: signal.symbol,
    timeframe: signal.timeframe,
    entryScore: signal.confidence,
    recommendedAction: action,
    entryPrice: signal.entryPrice,
    stopLoss: signal.stopLoss,
    takeProfit1: signal.takeProfit[0] ?? null,
    takeProfit2: signal.takeProfit[1] ?? null,
    takeProfit3: signal.takeProfit[2] ?? null,
    riskRewardRatio: signal.riskReward,
    confluenceFactors: signal.reasons,
    waitConditions: signal.signalType === "hold" || signal.signalType === "no_signal" ? signal.warnings : [],
    atr: indicators.atr,
    timestamp: signal.generatedAt,
  };
}
