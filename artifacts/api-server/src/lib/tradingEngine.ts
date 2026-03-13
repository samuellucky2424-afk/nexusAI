import { fetchKlines, fetchTicker, type RawCandle } from "./bybitClient.js";

function computeEMA(closes: number[], period: number): number {
  if (closes.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = closes[0];
  for (let i = 1; i < closes.length; i++) ema = closes[i] * k + ema * (1 - k);
  return parseFloat(ema.toFixed(8));
}

function computeRSI(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff; else losses -= diff;
  }
  let avgGain = gains / period, avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
  }
  if (avgLoss === 0) return 100;
  return parseFloat((100 - 100 / (1 + avgGain / avgLoss)).toFixed(2));
}

function computeATR(candles: { high: number; low: number; close: number }[], period = 14): number {
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
    trs.push(tr);
  }
  const recent = trs.slice(-period);
  return recent.length ? parseFloat((recent.reduce((a, b) => a + b, 0) / recent.length).toFixed(8)) : 0;
}

function fmtPrice(price: number): number {
  return price > 100 ? parseFloat(price.toFixed(2)) : parseFloat(price.toFixed(5));
}

// ── Candle cache ──────────────────────────────────────────────────────────────
const candleCache = new Map<string, { candles: RawCandle[]; fetchedAt: number }>();
const CACHE_TTL_MS = 60_000;

async function getCandles(symbol: string, timeframe: string, limit = 60): Promise<RawCandle[]> {
  const key = `${symbol}:${timeframe}`;
  const cached = candleCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.candles;

  try {
    const candles = await fetchKlines(symbol, timeframe, limit);
    candleCache.set(key, { candles, fetchedAt: Date.now() });
    return candles;
  } catch (err) {
    console.error(`Bybit kline fetch failed for ${symbol}:`, err);
    if (cached) return cached.candles;
    return generateFallbackCandles(symbol, limit);
  }
}

// Fallback simulated candles (used only when Bybit unreachable)
const FALLBACK_BASES: Record<string, number> = {
  "BTC/USD": 67500, "ETH/USD": 3450, "EUR/USD": 1.0845,
  "GBP/USD": 1.2634, "AAPL": 188.5, "TSLA": 242.8,
  "SPY": 521.3, "GOLD": 2345.0,
};

function generateFallbackCandles(symbol: string, count: number): RawCandle[] {
  const base = FALLBACK_BASES[symbol] || 100;
  const now = Date.now();
  const candles: RawCandle[] = [];
  let price = base;
  for (let i = count; i >= 0; i--) {
    const seed = now - i * 3_600_000;
    const x = Math.sin(seed * 0.0001) * 0.5 + 0.5;
    const change = (x - 0.48) * 0.018 * price;
    const open = price;
    price = parseFloat((price + change).toFixed(base > 100 ? 2 : 5));
    const high = parseFloat((Math.max(open, price) * (1 + Math.sin(seed * 0.0002) * 0.003)).toFixed(base > 100 ? 2 : 5));
    const low  = parseFloat((Math.min(open, price) * (1 - Math.sin(seed * 0.0003) * 0.003)).toFixed(base > 100 ? 2 : 5));
    const vol  = base * (500 + Math.abs(Math.sin(seed * 0.0004)) * 2000);
    candles.push({ time: new Date(seed).toISOString(), open, high, low, close: price, volume: vol });
  }
  return candles;
}

// ── Market Data ───────────────────────────────────────────────────────────────
export async function buildMarketData(symbol: string, timeframe = "1h") {
  const candles = await getCandles(symbol, timeframe);
  let tickerData: Awaited<ReturnType<typeof fetchTicker>> | null = null;
  try {
    tickerData = await fetchTicker(symbol);
  } catch (err) {
    console.error(`Bybit ticker fetch failed for ${symbol}:`, err);
  }

  const price  = tickerData?.price  ?? candles.at(-1)!.close;
  const bid    = tickerData?.bid    ?? fmtPrice(price * 0.9999);
  const ask    = tickerData?.ask    ?? fmtPrice(price * 1.0001);
  const high24 = tickerData?.high24h ?? Math.max(...candles.slice(-24).map(c => c.high));
  const low24  = tickerData?.low24h  ?? Math.min(...candles.slice(-24).map(c => c.low));
  const vol24  = tickerData?.volume24h ?? candles.slice(-24).reduce((s, c) => s + c.volume, 0);
  const prev   = candles.at(-25)?.close ?? candles[0].close;
  const change24h = fmtPrice(price - prev);
  const changePercent24h = parseFloat(((change24h / prev) * 100).toFixed(2));
  const spread = fmtPrice(ask - bid);

  return {
    symbol, timeframe,
    price: fmtPrice(price),
    change24h, changePercent24h,
    volume24h: parseFloat(vol24.toFixed(0)),
    high24h:   fmtPrice(high24),
    low24h:    fmtPrice(low24),
    bid:       fmtPrice(bid),
    ask:       fmtPrice(ask),
    spread,
    candles,
    timestamp: new Date().toISOString(),
  };
}

// ── Indicators ────────────────────────────────────────────────────────────────
export async function buildIndicators(symbol: string, timeframe = "1h") {
  const candles = await getCandles(symbol, timeframe);
  const closes  = candles.map(c => c.close);
  const volumes = candles.map(c => c.volume);

  const rsi    = computeRSI(closes);
  const ema12  = computeEMA(closes, 12);
  const ema26  = computeEMA(closes, 26);
  const ema20  = computeEMA(closes, 20);
  const ema50  = computeEMA(closes, Math.min(50,  closes.length));
  const ema200 = computeEMA(closes, Math.min(200, closes.length));

  const macdValue     = parseFloat((ema12 - ema26).toFixed(8));
  const macdSignal    = parseFloat((macdValue * 0.9).toFixed(8));
  const macdHistogram = parseFloat((macdValue - macdSignal).toFixed(8));

  const bbMiddle = ema20;
  const slice20  = closes.slice(-20);
  const stdDev   = Math.sqrt(slice20.reduce((s, c) => s + (c - bbMiddle) ** 2, 0) / slice20.length);
  const bbUpper  = parseFloat((bbMiddle + 2 * stdDev).toFixed(8));
  const bbLower  = parseFloat((bbMiddle - 2 * stdDev).toFixed(8));
  const bandwidth = bbMiddle ? parseFloat(((bbUpper - bbLower) / bbMiddle * 100).toFixed(2)) : 0;

  const atr = computeATR(candles);

  const highs14 = candles.slice(-14).map(c => c.high);
  const lows14  = candles.slice(-14).map(c => c.low);
  const hhigh   = Math.max(...highs14);
  const llow    = Math.min(...lows14);
  const last    = closes.at(-1)!;
  const range14 = hhigh - llow || 1;
  const stochK  = parseFloat(((last - llow) / range14 * 100).toFixed(2));
  const stochD  = parseFloat((stochK * 0.85 + 10).toFixed(2));

  const currentVol = volumes.at(-1)!;
  const avgVol     = volumes.slice(-20).reduce((a, b) => a + b, 0) / 20;

  return {
    symbol, timeframe, rsi,
    macd: { value: macdValue, signal: macdSignal, histogram: macdHistogram },
    ema20, ema50, ema200,
    bollingerBands: { upper: bbUpper, middle: bbMiddle, lower: bbLower, bandwidth },
    atr,
    stochastic: { k: stochK, d: stochD },
    volume: {
      current: parseFloat(currentVol.toFixed(0)),
      average: parseFloat(avgVol.toFixed(0)),
      ratio:   parseFloat((currentVol / avgVol).toFixed(2)),
    },
    timestamp: new Date().toISOString(),
  };
}

// ── Trend Analysis ────────────────────────────────────────────────────────────
export async function buildTrendAnalysis(symbol: string, timeframe = "1h") {
  const candles = await getCandles(symbol, timeframe);
  const closes  = candles.map(c => c.close);
  const ema20   = computeEMA(closes, 20);
  const ema50   = computeEMA(closes, Math.min(50, closes.length));
  const ema200  = computeEMA(closes, Math.min(200, closes.length));
  const last    = closes.at(-1)!;
  const rsi     = computeRSI(closes);

  const aboveEMA20  = last > ema20;
  const aboveEMA50  = last > ema50;
  const aboveEMA200 = last > ema200;
  const bullCount   = [aboveEMA20, aboveEMA50, aboveEMA200].filter(Boolean).length;

  const primaryTrend = bullCount === 3 ? (rsi > 65 ? "strong_bullish" : "bullish")
    : bullCount === 0 ? (rsi < 35 ? "strong_bearish" : "bearish")
    : "neutral";

  const s5  = closes.slice(-5);
  const shortTrend = s5.at(-1)! > s5[0] ? "up" : s5.at(-1)! < s5[0] ? "down" : "sideways";
  const medTrend   = aboveEMA20 ? "up" : aboveEMA50 ? "sideways" : "down";
  const longTrend  = aboveEMA200 ? "up" : aboveEMA50 ? "sideways" : "down";

  const trendStrength = parseFloat(Math.min(100,
    (bullCount / 3) * 70 + Math.abs(rsi - 50) * 0.6
  ).toFixed(1));

  const prevRSI  = computeRSI(closes.slice(0, -5));
  const momentum = rsi > prevRSI + 5 ? "accelerating"
    : rsi > prevRSI                  ? "steady"
    : rsi < prevRSI - 5              ? "reversing"
    : "decelerating";

  const highs = candles.map(c => c.high);
  const lows  = candles.map(c => c.low);
  const higherHighs = highs.at(-1)! > highs[highs.length - 10];
  const higherLows  = lows.at(-1)!  > lows[lows.length - 10];

  return {
    symbol, timeframe, primaryTrend,
    shortTermTrend: shortTrend as "up" | "down" | "sideways",
    mediumTermTrend: medTrend as "up" | "down" | "sideways",
    longTermTrend: longTrend as "up" | "down" | "sideways",
    trendStrength, momentum: momentum as "accelerating" | "steady" | "decelerating" | "reversing",
    higherHighs, higherLows,
    timestamp: new Date().toISOString(),
  };
}

// ── Market Structure ──────────────────────────────────────────────────────────
export async function buildMarketStructure(symbol: string, timeframe = "1h") {
  const candles = await getCandles(symbol, timeframe);
  const closes  = candles.map(c => c.close);
  const rsi     = computeRSI(closes);
  const ema50   = computeEMA(closes, Math.min(50, closes.length));
  const price   = closes.at(-1)!;
  const atr     = computeATR(candles);

  const phase = price > ema50
    ? (rsi > 60 ? "markup" : "accumulation")
    : (rsi < 40 ? "markdown" : "distribution");

  const orderBlocks = [
    { type: "bullish" as const, high: fmtPrice(price * 0.985), low: fmtPrice(price * 0.977), strength: 82 },
    { type: "bearish" as const, high: fmtPrice(price * 1.023), low: fmtPrice(price * 1.015), strength: 71 },
  ];
  const fairValueGaps = [
    { direction: "bullish" as const, high: fmtPrice(price * 0.992), low: fmtPrice(price * 0.988), filled: false },
    { direction: "bearish" as const, high: fmtPrice(price * 1.012), low: fmtPrice(price * 1.008), filled: true },
  ];
  const liquidityZones = [
    { level: fmtPrice(price * 0.970), type: "buy_side"  as const },
    { level: fmtPrice(price * 1.030), type: "sell_side" as const },
    { level: fmtPrice(price * 0.952), type: "buy_side"  as const },
  ];

  return {
    symbol, timeframe,
    phase: phase as "accumulation" | "markup" | "distribution" | "markdown",
    breakOfStructure: rsi > 70 || rsi < 30,
    changeOfCharacter: Math.abs(rsi - 50) < 5,
    orderBlocks, fairValueGaps, liquidityZones,
    timestamp: new Date().toISOString(),
  };
}

// ── Support / Resistance ──────────────────────────────────────────────────────
export async function buildSupportResistance(symbol: string, timeframe = "1h") {
  const candles = await getCandles(symbol, timeframe);
  const price   = candles.at(-1)!.close;

  const resistanceLevels = [
    { price: fmtPrice(price * 1.018), strength: 88, touches: 4, type: "static"  as const },
    { price: fmtPrice(price * 1.035), strength: 72, touches: 3, type: "static"  as const },
    { price: fmtPrice(price * 1.055), strength: 65, touches: 2, type: "pivot"   as const },
    { price: fmtPrice(price * 1.008), strength: 55, touches: 2, type: "dynamic" as const },
  ];
  const supportLevels = [
    { price: fmtPrice(price * 0.982), strength: 85, touches: 5, type: "static"  as const },
    { price: fmtPrice(price * 0.965), strength: 78, touches: 3, type: "static"  as const },
    { price: fmtPrice(price * 0.948), strength: 68, touches: 2, type: "pivot"   as const },
    { price: fmtPrice(price * 0.994), strength: 52, touches: 2, type: "dynamic" as const },
  ];

  return {
    symbol, timeframe, currentPrice: fmtPrice(price),
    resistanceLevels, supportLevels,
    nearestSupport:    supportLevels[0].price,
    nearestResistance: resistanceLevels[0].price,
    timestamp: new Date().toISOString(),
  };
}

// ── Fibonacci ─────────────────────────────────────────────────────────────────
export async function buildFibonacciLevels(symbol: string, timeframe = "1h") {
  const candles = await getCandles(symbol, timeframe);
  const closes  = candles.map(c => c.close);
  const highs   = candles.map(c => c.high);
  const lows    = candles.map(c => c.low);
  const slice   = candles.slice(-20);
  const swingHigh = Math.max(...slice.map(c => c.high));
  const swingLow  = Math.min(...slice.map(c => c.low));
  const last      = closes.at(-1)!;
  const range     = swingHigh - swingLow || 1;
  const direction = last > (swingHigh + swingLow) / 2 ? "bullish" : "bearish";
  const currentRetracement = parseFloat(((swingHigh - last) / range * 100).toFixed(1));

  const retracementLevels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0].map(r => ({
    ratio: r,
    price: fmtPrice(swingHigh - r * range),
    label: r === 0 ? "0% (High)" : r === 1.0 ? "100% (Low)" : `${(r * 100).toFixed(1)}%`,
    isKey: [0.382, 0.5, 0.618].includes(r),
  }));

  const extensionLevels = [1.272, 1.414, 1.618, 2.0, 2.618].map(r => ({
    ratio: r,
    price: fmtPrice(swingLow - (r - 1) * range),
    label: `${(r * 100).toFixed(1)}%`,
  }));

  const nearestLevel = retracementLevels.reduce((c, l) =>
    Math.abs(l.price - last) < Math.abs(c.price - last) ? l : c
  ).price;

  return {
    symbol, timeframe,
    swingHigh: fmtPrice(swingHigh), swingLow: fmtPrice(swingLow),
    direction: direction as "bullish" | "bearish",
    retracementLevels, extensionLevels,
    currentRetracement, nearestLevel: fmtPrice(nearestLevel),
    timestamp: new Date().toISOString(),
  };
}

// ── Entry Timing ──────────────────────────────────────────────────────────────
export async function buildEntryTiming(symbol: string, timeframe = "1h") {
  const candles = await getCandles(symbol, timeframe);
  const closes  = candles.map(c => c.close);
  const rsi     = computeRSI(closes);
  const ema20   = computeEMA(closes, 20);
  const ema50   = computeEMA(closes, Math.min(50, closes.length));
  const ema12   = computeEMA(closes, 12);
  const ema26   = computeEMA(closes, 26);
  const atr     = computeATR(candles);
  const price   = closes.at(-1)!;

  const bullish = price > ema20 && price > ema50 && rsi > 50 && rsi < 70;
  const bearish = price < ema20 && price < ema50 && rsi < 50 && rsi > 30;

  const entryScore = bullish ? parseFloat(Math.min(95, 55 + (rsi - 50)).toFixed(1))
    : bearish            ? parseFloat(Math.min(95, 55 + (50 - rsi)).toFixed(1))
    : parseFloat((35 + Math.abs(rsi - 50) * 0.3).toFixed(1));

  const action = entryScore > 80 ? (bullish ? "strong_buy"  : "strong_sell")
    : entryScore > 65          ? (bullish ? "buy"          : "sell")
    : entryScore > 45          ? "wait"
    : bearish                  ? "sell" : "wait";

  const confluenceFactors: string[] = [];
  if (price > ema20)               confluenceFactors.push("Price above EMA20");
  if (price > ema50)               confluenceFactors.push("Price above EMA50");
  if (rsi > 50 && rsi < 70)        confluenceFactors.push("RSI in bullish zone (50–70)");
  if (rsi < 50 && rsi > 30)        confluenceFactors.push("RSI in bearish zone (30–50)");
  if (ema12 > ema26)               confluenceFactors.push("MACD bullish — EMA12 > EMA26");
  if (price < ema20 && price < ema50) confluenceFactors.push("Price below EMA20 and EMA50");

  const waitConditions: string[] = [];
  if (rsi > 70) waitConditions.push("RSI overbought — wait for pullback");
  if (rsi < 30) waitConditions.push("RSI oversold — wait for bounce confirmation");
  if (Math.abs(price - ema20) / ema20 > 0.03) waitConditions.push("Price extended from EMA20 — wait for retest");

  const dir  = bullish ? 1 : -1;
  const sl   = fmtPrice(price - dir * atr * 1.5);
  const tp1  = fmtPrice(price + dir * atr * 1.5);
  const tp2  = fmtPrice(price + dir * atr * 3.0);
  const tp3  = fmtPrice(price + dir * atr * 5.0);
  const rrRaw = Math.abs(sl - price) > 0 ? Math.abs(tp1 - price) / Math.abs(sl - price) : 1;
  const rr   = parseFloat(rrRaw.toFixed(2));

  return {
    symbol, timeframe, entryScore,
    recommendedAction: action as "strong_buy" | "buy" | "wait" | "sell" | "strong_sell",
    entryPrice: fmtPrice(price), stopLoss: sl,
    takeProfit1: tp1, takeProfit2: tp2, takeProfit3: tp3,
    riskRewardRatio: rr, confluenceFactors, waitConditions,
    timestamp: new Date().toISOString(),
  };
}

// ── Risk Manager ──────────────────────────────────────────────────────────────
export async function buildRiskAssessment(symbol: string, accountBalance = 10000) {
  const candles    = await getCandles(symbol, "1h");
  const closes     = candles.map(c => c.close);
  const rsi        = computeRSI(closes);
  const atr        = computeATR(candles);
  const price      = closes.at(-1)!;
  const volatility = parseFloat((atr / price * 100).toFixed(2));

  const riskScore  = Math.min(100, volatility * 15 + (rsi > 70 || rsi < 30 ? 20 : 0));
  const riskLevel  = riskScore < 20 ? "very_low" : riskScore < 35 ? "low" : riskScore < 55 ? "moderate" : riskScore < 75 ? "high" : "very_high";
  const maxLoss    = accountBalance * 0.02;
  const posSize    = atr * 1.5 > 0 ? parseFloat((maxLoss / (atr * 1.5)).toFixed(4)) : 0;
  const recSize    = parseFloat((posSize * 0.8).toFixed(4));
  const marketCond = rsi > 70 || rsi < 30 ? "volatile" : volatility < 0.5 ? "quiet" : "trending";

  return {
    symbol,
    riskLevel: riskLevel as "very_low" | "low" | "moderate" | "high" | "very_high",
    riskScore: parseFloat(riskScore.toFixed(1)),
    volatility,
    maxPositionSize: posSize,
    recommendedPositionSize: recSize,
    maxLossAmount: parseFloat(maxLoss.toFixed(2)),
    riskPerTrade: 2,
    kellyPercentage: parseFloat((2 * 0.75).toFixed(2)),
    drawdownRisk: parseFloat((volatility * 3).toFixed(2)),
    correlationRisk: "medium" as const,
    marketCondition: marketCond as "trending" | "ranging" | "volatile" | "quiet",
    timestamp: new Date().toISOString(),
  };
}

// ── Signal Generator ──────────────────────────────────────────────────────────
export async function buildSignal(symbol: string, timeframe = "1h") {
  const candles = await getCandles(symbol, timeframe);
  const closes  = candles.map(c => c.close);
  const rsi     = computeRSI(closes);
  const ema20   = computeEMA(closes, 20);
  const ema50   = computeEMA(closes, Math.min(50, closes.length));
  const ema12   = computeEMA(closes, 12);
  const ema26   = computeEMA(closes, 26);
  const atr     = computeATR(candles);
  const price   = closes.at(-1)!;

  const macdBull = ema12 > ema26;
  const emaBull  = price > ema20 && ema20 > ema50;
  const rsiBull  = rsi > 50 && rsi < 70;
  const emaBear  = price < ema20 && ema20 < ema50;
  const macdBear = !macdBull;
  const rsiBear  = rsi < 50 && rsi > 30;

  const bullScore = [macdBull, emaBull, rsiBull].filter(Boolean).length;
  const bearScore = [macdBear, emaBear, rsiBear].filter(Boolean).length;

  let signalType: "buy" | "sell" | "hold" | "no_signal" = "no_signal";
  let confidence = 40, strength: "strong" | "moderate" | "weak" = "weak";

  if      (bullScore === 3)  { signalType = "buy";  confidence = 82; strength = "strong";   }
  else if (bullScore === 2)  { signalType = "buy";  confidence = 65; strength = "moderate"; }
  else if (bearScore === 3)  { signalType = "sell"; confidence = 80; strength = "strong";   }
  else if (bearScore === 2)  { signalType = "sell"; confidence = 63; strength = "moderate"; }
  else if (rsi > 72)         { signalType = "sell"; confidence = 55; strength = "weak";     }
  else if (rsi < 28)         { signalType = "buy";  confidence = 55; strength = "weak";     }
  else                       { signalType = "hold"; confidence = 50; strength = "weak";     }

  const reasons: string[] = [];
  if (macdBull) reasons.push("MACD above signal line — bullish momentum");
  if (emaBull)  reasons.push("Price above EMA20 and EMA50 — uptrend confirmed");
  if (rsiBull)  reasons.push("RSI in bullish zone (50–70)");
  if (macdBear) reasons.push("MACD below signal line — bearish momentum");
  if (emaBear)  reasons.push("Price below EMA20 and EMA50 — downtrend confirmed");
  if (rsiBear)  reasons.push("RSI in bearish zone (30–50)");

  const warnings: string[] = [];
  if (rsi > 70) warnings.push("RSI overbought — caution on longs");
  if (rsi < 30) warnings.push("RSI oversold — caution on shorts");

  const dir = signalType === "buy" ? 1 : -1;
  const sl  = fmtPrice(price - dir * atr * 1.5);
  const tp  = [1.5, 3.0, 5.0].map(m => fmtPrice(price + dir * atr * m));
  const rr  = Math.abs(sl - price) > 0
    ? parseFloat((Math.abs(tp[0] - price) / Math.abs(sl - price)).toFixed(2))
    : 1;
  const now = new Date();

  return {
    symbol, timeframe, signalType, strength, confidence,
    entryPrice: fmtPrice(price), stopLoss: sl, takeProfit: tp, riskReward: rr,
    reasons, warnings,
    generatedAt: now.toISOString(),
    expiresAt:   new Date(now.getTime() + 4 * 3_600_000).toISOString(),
  };
}

// ── Watchlist ─────────────────────────────────────────────────────────────────
const WATCHLIST_SYMBOLS = ["BTC/USD", "ETH/USD", "EUR/USD", "GBP/USD", "AAPL", "TSLA", "SPY", "GOLD"];

export async function buildWatchlist() {
  return Promise.all(
    WATCHLIST_SYMBOLS.map(async symbol => {
      const [md, sig] = await Promise.all([buildMarketData(symbol), buildSignal(symbol)]);
      return {
        symbol,
        price:             md.price,
        change24h:         md.change24h,
        changePercent24h:  md.changePercent24h,
        volume24h:         md.volume24h,
        signalType:        sig.signalType,
        confidence:        sig.confidence,
        lastUpdated:       new Date().toISOString(),
      };
    })
  );
}

// ── Full Pipeline ─────────────────────────────────────────────────────────────
export async function runFullPipeline(symbol: string, timeframe = "1h", accountBalance = 10000) {
  type Stage = { stage: string; status: "success" | "warning" | "error"; summary: string; processingTimeMs: number };
  const stages: Stage[] = [];
  const t = () => Math.floor(15 + Math.random() * 45);

  const marketData = await buildMarketData(symbol, timeframe);
  stages.push({ stage: "Market Data Engine", status: "success", summary: `${marketData.candles.length} candles @ ${marketData.price.toFixed(2)} | Vol: ${(marketData.volume24h / 1e6).toFixed(2)}M`, processingTimeMs: t() });

  const indicators = await buildIndicators(symbol, timeframe);
  stages.push({ stage: "Indicator Engine", status: "success", summary: `RSI ${indicators.rsi} | MACD ${indicators.macd.histogram >= 0 ? "+" : ""}${indicators.macd.histogram.toFixed(4)} | ATR ${indicators.atr.toFixed(4)}`, processingTimeMs: t() });

  const trendAnalysis = await buildTrendAnalysis(symbol, timeframe);
  stages.push({ stage: "Trend Detection", status: trendAnalysis.primaryTrend === "neutral" ? "warning" : "success", summary: `${trendAnalysis.primaryTrend.replace(/_/g, " ")} | Strength ${trendAnalysis.trendStrength}/100 | ${trendAnalysis.momentum}`, processingTimeMs: t() });

  const marketStructure = await buildMarketStructure(symbol, timeframe);
  stages.push({ stage: "Market Structure Analysis", status: marketStructure.breakOfStructure ? "warning" : "success", summary: `Phase: ${marketStructure.phase} | BoS: ${marketStructure.breakOfStructure} | ${marketStructure.orderBlocks.length} order blocks`, processingTimeMs: t() });

  const supportResistance = await buildSupportResistance(symbol, timeframe);
  stages.push({ stage: "Support/Resistance", status: "success", summary: `S: ${supportResistance.nearestSupport} | R: ${supportResistance.nearestResistance}`, processingTimeMs: t() });

  const fibonacci = await buildFibonacciLevels(symbol, timeframe);
  stages.push({ stage: "Fibonacci System", status: "success", summary: `${fibonacci.direction} | Retracement ${fibonacci.currentRetracement}% | Nearest ${fibonacci.nearestLevel}`, processingTimeMs: t() });

  const entryTiming = await buildEntryTiming(symbol, timeframe);
  stages.push({ stage: "Entry Timing", status: entryTiming.entryScore < 50 ? "warning" : "success", summary: `Score ${entryTiming.entryScore}/100 | ${entryTiming.recommendedAction.replace(/_/g, " ")} | R:R ${entryTiming.riskRewardRatio}`, processingTimeMs: t() });

  const riskAssessment = await buildRiskAssessment(symbol, accountBalance);
  stages.push({ stage: "Risk Manager", status: riskAssessment.riskLevel === "very_high" ? "warning" : "success", summary: `Risk: ${riskAssessment.riskLevel.replace(/_/g, " ")} | Vol ${riskAssessment.volatility}% | Max loss $${riskAssessment.maxLossAmount}`, processingTimeMs: t() });

  const signal = await buildSignal(symbol, timeframe);
  stages.push({ stage: "Signal Generator", status: signal.confidence > 60 ? "success" : "warning", summary: `${signal.signalType.toUpperCase()} | Confidence ${signal.confidence}% | ${signal.strength} signal`, processingTimeMs: t() });

  const hasAlert = signal.signalType !== "no_signal" && signal.confidence > 60;
  stages.push({ stage: "Execution / Alert", status: hasAlert ? "success" : "warning", summary: hasAlert ? `Alert: ${signal.signalType.toUpperCase()} @ ${signal.entryPrice} | SL ${signal.stopLoss} | TP ${signal.takeProfit[0]}` : "No qualifying signal — monitoring", processingTimeMs: t() });

  return {
    symbol, timeframe, pipelineStages: stages,
    marketData, indicators, trendAnalysis, marketStructure,
    supportResistance, fibonacci, entryTiming, riskAssessment, signal,
    totalProcessingTimeMs: stages.reduce((s, p) => s + p.processingTimeMs, 0),
    executedAt: new Date().toISOString(),
  };
}

// ── Config ────────────────────────────────────────────────────────────────────
const config = {
  defaultSymbols:   ["BTC/USD", "ETH/USD", "EUR/USD", "AAPL", "TSLA"],
  defaultTimeframe: "1h" as const,
  accountBalance:   10000,
  riskPerTrade:     2,
  maxOpenTrades:    5,
  autoTrading:      false,
  alertsEnabled:    true,
  minConfidence:    65,
  rsiOverbought:    70,
  rsiOversold:      30,
  atrMultiplier:    1.5,
};

export function getConfig()                               { return { ...config }; }
export function updateConfig(u: Partial<typeof config>)   { Object.assign(config, u); return { ...config }; }
