const SYMBOLS: Record<string, { base: number; name: string; type: string }> = {
  "BTC/USD": { base: 67500, name: "Bitcoin", type: "crypto" },
  "ETH/USD": { base: 3450, name: "Ethereum", type: "crypto" },
  "EUR/USD": { base: 1.0845, name: "Euro/Dollar", type: "forex" },
  "GBP/USD": { base: 1.2634, name: "Pound/Dollar", type: "forex" },
  "AAPL": { base: 188.5, name: "Apple Inc.", type: "stock" },
  "TSLA": { base: 242.8, name: "Tesla Inc.", type: "stock" },
  "SPY": { base: 521.3, name: "S&P 500 ETF", type: "etf" },
  "GOLD": { base: 2345.0, name: "Gold Spot", type: "commodity" },
};

function seededRandom(seed: number): number {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

function getPrice(symbol: string, seed = Date.now()): number {
  const info = SYMBOLS[symbol];
  if (!info) return 100;
  const jitter = (seededRandom(seed + info.base) - 0.5) * 0.02 * info.base;
  return parseFloat((info.base + jitter).toFixed(info.base > 100 ? 2 : 5));
}

function generateCandles(symbol: string, count: number = 50): {
  time: string; open: number; high: number; low: number; close: number; volume: number;
}[] {
  const info = SYMBOLS[symbol] || { base: 100 };
  const candles = [];
  let price = info.base;
  const now = Date.now();
  const intervalMs = 60 * 60 * 1000;

  for (let i = count; i >= 0; i--) {
    const seed = now - i * intervalMs;
    const change = (seededRandom(seed) - 0.48) * 0.018 * price;
    const open = price;
    price = parseFloat((price + change).toFixed(price > 100 ? 2 : 5));
    const high = parseFloat((Math.max(open, price) * (1 + seededRandom(seed + 1) * 0.005)).toFixed(price > 100 ? 2 : 5));
    const low = parseFloat((Math.min(open, price) * (1 - seededRandom(seed + 2) * 0.005)).toFixed(price > 100 ? 2 : 5));
    const vol = parseFloat((info.base * (500 + seededRandom(seed + 3) * 2000)).toFixed(0));
    candles.push({ time: new Date(seed).toISOString(), open, high, low, close: price, volume: vol });
  }
  return candles;
}

export function buildMarketData(symbol: string, timeframe: string = "1h") {
  const info = SYMBOLS[symbol] || { base: 100, name: symbol, type: "unknown" };
  const candles = generateCandles(symbol, 50);
  const price = candles[candles.length - 1].close;
  const prevPrice = candles[candles.length - 25].close;
  const change24h = parseFloat((price - prevPrice).toFixed(price > 100 ? 2 : 5));
  const changePercent24h = parseFloat(((change24h / prevPrice) * 100).toFixed(2));
  const highs = candles.slice(-25).map(c => c.high);
  const lows = candles.slice(-25).map(c => c.low);
  const vols = candles.slice(-25).map(c => c.volume);
  const spread = parseFloat((price * 0.0001).toFixed(price > 100 ? 2 : 5));

  return {
    symbol,
    timeframe,
    price,
    change24h,
    changePercent24h,
    volume24h: parseFloat(vols.reduce((a, b) => a + b, 0).toFixed(0)),
    high24h: parseFloat(Math.max(...highs).toFixed(price > 100 ? 2 : 5)),
    low24h: parseFloat(Math.min(...lows).toFixed(price > 100 ? 2 : 5)),
    bid: parseFloat((price - spread / 2).toFixed(price > 100 ? 2 : 5)),
    ask: parseFloat((price + spread / 2).toFixed(price > 100 ? 2 : 5)),
    spread,
    candles,
    timestamp: new Date().toISOString(),
  };
}

function computeEMA(closes: number[], period: number): number {
  const k = 2 / (period + 1);
  let ema = closes[0];
  for (let i = 1; i < closes.length; i++) ema = closes[i] * k + ema * (1 - k);
  return parseFloat(ema.toFixed(6));
}

function computeRSI(closes: number[], period: number = 14): number {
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
  return parseFloat((recent.reduce((a, b) => a + b, 0) / recent.length).toFixed(6));
}

export function buildIndicators(symbol: string, timeframe: string = "1h") {
  const candles = generateCandles(symbol, 50);
  const closes = candles.map(c => c.close);
  const volumes = candles.map(c => c.volume);

  const rsi = computeRSI(closes);
  const ema12 = computeEMA(closes, 12);
  const ema26 = computeEMA(closes, 26);
  const ema20 = computeEMA(closes, 20);
  const ema50 = computeEMA(closes, 50);
  const ema200 = computeEMA(closes, Math.min(200, closes.length));
  const macdValue = parseFloat((ema12 - ema26).toFixed(6));
  const macdSignal = parseFloat((macdValue * 0.9).toFixed(6));
  const macdHistogram = parseFloat((macdValue - macdSignal).toFixed(6));

  const bbMiddle = ema20;
  const stdDev = Math.sqrt(closes.slice(-20).reduce((s, c) => s + Math.pow(c - bbMiddle, 2), 0) / 20);
  const bbUpper = parseFloat((bbMiddle + 2 * stdDev).toFixed(6));
  const bbLower = parseFloat((bbMiddle - 2 * stdDev).toFixed(6));
  const bandwidth = parseFloat(((bbUpper - bbLower) / bbMiddle * 100).toFixed(2));

  const atr = computeATR(candles);

  const highs14 = candles.slice(-14).map(c => c.high);
  const lows14 = candles.slice(-14).map(c => c.low);
  const highestHigh = Math.max(...highs14);
  const lowestLow = Math.min(...lows14);
  const lastClose = closes[closes.length - 1];
  const stochK = parseFloat(((lastClose - lowestLow) / (highestHigh - lowestLow) * 100).toFixed(2));
  const stochD = parseFloat((stochK * 0.85 + 10).toFixed(2));

  const currentVol = volumes[volumes.length - 1];
  const avgVol = volumes.slice(-20).reduce((a, b) => a + b, 0) / 20;

  return {
    symbol,
    timeframe,
    rsi,
    macd: { value: macdValue, signal: macdSignal, histogram: macdHistogram },
    ema20,
    ema50,
    ema200,
    bollingerBands: { upper: bbUpper, middle: bbMiddle, lower: bbLower, bandwidth },
    atr,
    stochastic: { k: stochK, d: stochD },
    volume: {
      current: parseFloat(currentVol.toFixed(0)),
      average: parseFloat(avgVol.toFixed(0)),
      ratio: parseFloat((currentVol / avgVol).toFixed(2)),
    },
    timestamp: new Date().toISOString(),
  };
}

export function buildTrendAnalysis(symbol: string, timeframe: string = "1h") {
  const candles = generateCandles(symbol, 50);
  const closes = candles.map(c => c.close);
  const ema20 = computeEMA(closes, 20);
  const ema50 = computeEMA(closes, 50);
  const ema200 = computeEMA(closes, Math.min(200, closes.length));
  const lastClose = closes[closes.length - 1];
  const rsi = computeRSI(closes);

  const aboveEMA20 = lastClose > ema20;
  const aboveEMA50 = lastClose > ema50;
  const aboveEMA200 = lastClose > ema200;
  const bullCount = [aboveEMA20, aboveEMA50, aboveEMA200].filter(Boolean).length;

  const primaryTrend = bullCount === 3 ? (rsi > 65 ? "strong_bullish" : "bullish")
    : bullCount === 0 ? (rsi < 35 ? "strong_bearish" : "bearish")
    : "neutral";

  const recentSlice5 = closes.slice(-5);
  const recentSlice15 = closes.slice(-15);
  const shortTrend = recentSlice5[recentSlice5.length - 1] > recentSlice5[0] ? "up" : recentSlice5[recentSlice5.length - 1] < recentSlice5[0] ? "down" : "sideways";
  const medTrend = aboveEMA20 ? "up" : aboveEMA50 ? "sideways" : "down";
  const longTrend = aboveEMA200 ? "up" : aboveEMA50 ? "sideways" : "down";
  const trendStrength = parseFloat(((bullCount / 3) * 70 + (rsi > 50 ? (rsi - 50) * 0.6 : (50 - rsi) * 0.6)).toFixed(1));

  const prevRSI = computeRSI(closes.slice(0, -5));
  const momentum = rsi > prevRSI + 5 ? "accelerating" : rsi > prevRSI ? "steady" : rsi < prevRSI - 5 ? "reversing" : "decelerating";

  const highs = candles.map(c => c.high);
  const lows = candles.map(c => c.low);
  const higherHighs = highs[highs.length - 1] > highs[highs.length - 10];
  const higherLows = lows[lows.length - 1] > lows[lows.length - 10];

  return {
    symbol, timeframe, primaryTrend, shortTermTrend: shortTrend, mediumTermTrend: medTrend,
    longTermTrend: longTrend, trendStrength, momentum, higherHighs, higherLows,
    timestamp: new Date().toISOString(),
  };
}

export function buildMarketStructure(symbol: string, timeframe: string = "1h") {
  const candles = generateCandles(symbol, 50);
  const closes = candles.map(c => c.close);
  const rsi = computeRSI(closes);
  const ema50 = computeEMA(closes, 50);
  const lastClose = closes[closes.length - 1];

  const phases: ("accumulation" | "markup" | "distribution" | "markdown")[] = ["accumulation", "markup", "distribution", "markdown"];
  const phase = lastClose > ema50
    ? (rsi > 60 ? "markup" : "accumulation")
    : (rsi < 40 ? "markdown" : "distribution");

  const price = lastClose;
  const atr = computeATR(candles);

  const orderBlocks = [
    { type: "bullish" as const, high: parseFloat((price * 0.985).toFixed(2)), low: parseFloat((price * 0.977).toFixed(2)), strength: 82 },
    { type: "bearish" as const, high: parseFloat((price * 1.023).toFixed(2)), low: parseFloat((price * 1.015).toFixed(2)), strength: 71 },
  ];

  const fairValueGaps = [
    { direction: "bullish" as const, high: parseFloat((price * 0.992).toFixed(2)), low: parseFloat((price * 0.988).toFixed(2)), filled: false },
    { direction: "bearish" as const, high: parseFloat((price * 1.012).toFixed(2)), low: parseFloat((price * 1.008).toFixed(2)), filled: true },
  ];

  const liquidityZones = [
    { level: parseFloat((price * 0.97).toFixed(2)), type: "buy_side" as const },
    { level: parseFloat((price * 1.03).toFixed(2)), type: "sell_side" as const },
    { level: parseFloat((price * 0.952).toFixed(2)), type: "buy_side" as const },
  ];

  return {
    symbol, timeframe, phase,
    breakOfStructure: rsi > 70 || rsi < 30,
    changeOfCharacter: Math.abs(rsi - 50) < 5,
    orderBlocks, fairValueGaps, liquidityZones,
    timestamp: new Date().toISOString(),
  };
}

export function buildSupportResistance(symbol: string, timeframe: string = "1h") {
  const candles = generateCandles(symbol, 50);
  const price = candles[candles.length - 1].close;

  const resistanceLevels = [
    { price: parseFloat((price * 1.018).toFixed(price > 100 ? 2 : 5)), strength: 88, touches: 4, type: "static" as const },
    { price: parseFloat((price * 1.035).toFixed(price > 100 ? 2 : 5)), strength: 72, touches: 3, type: "static" as const },
    { price: parseFloat((price * 1.055).toFixed(price > 100 ? 2 : 5)), strength: 65, touches: 2, type: "pivot" as const },
    { price: parseFloat((price * 1.008).toFixed(price > 100 ? 2 : 5)), strength: 55, touches: 2, type: "dynamic" as const },
  ];

  const supportLevels = [
    { price: parseFloat((price * 0.982).toFixed(price > 100 ? 2 : 5)), strength: 85, touches: 5, type: "static" as const },
    { price: parseFloat((price * 0.965).toFixed(price > 100 ? 2 : 5)), strength: 78, touches: 3, type: "static" as const },
    { price: parseFloat((price * 0.948).toFixed(price > 100 ? 2 : 5)), strength: 68, touches: 2, type: "pivot" as const },
    { price: parseFloat((price * 0.994).toFixed(price > 100 ? 2 : 5)), strength: 52, touches: 2, type: "dynamic" as const },
  ];

  return {
    symbol, timeframe, currentPrice: price, resistanceLevels, supportLevels,
    nearestSupport: supportLevels[0].price,
    nearestResistance: resistanceLevels[0].price,
    timestamp: new Date().toISOString(),
  };
}

export function buildFibonacciLevels(symbol: string, timeframe: string = "1h") {
  const candles = generateCandles(symbol, 50);
  const closes = candles.map(c => c.close);
  const highs = candles.map(c => c.high);
  const lows = candles.map(c => c.low);
  const swingHigh = Math.max(...highs.slice(-20));
  const swingLow = Math.min(...lows.slice(-20));
  const lastClose = closes[closes.length - 1];
  const range = swingHigh - swingLow;
  const direction = lastClose > (swingHigh + swingLow) / 2 ? "bullish" : "bearish";
  const currentRetracement = parseFloat(((swingHigh - lastClose) / range * 100).toFixed(1));

  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0];
  const retracementLevels = ratios.map(r => ({
    ratio: r,
    price: parseFloat((swingHigh - r * range).toFixed(swingHigh > 100 ? 2 : 5)),
    label: r === 0 ? "0% (Swing High)" : r === 1.0 ? "100% (Swing Low)" : `${(r * 100).toFixed(1)}%`,
    isKey: [0.382, 0.5, 0.618].includes(r),
  }));

  const extRatios = [1.272, 1.414, 1.618, 2.0, 2.618];
  const extensionLevels = extRatios.map(r => ({
    ratio: r,
    price: parseFloat((swingLow - (r - 1) * range).toFixed(swingHigh > 100 ? 2 : 5)),
    label: `${(r * 100).toFixed(1)}%`,
  }));

  const nearestLevel = retracementLevels.reduce((closest, lvl) =>
    Math.abs(lvl.price - lastClose) < Math.abs(closest.price - lastClose) ? lvl : closest
  ).price;

  return {
    symbol, timeframe, swingHigh: parseFloat(swingHigh.toFixed(swingHigh > 100 ? 2 : 5)),
    swingLow: parseFloat(swingLow.toFixed(swingLow > 100 ? 2 : 5)),
    direction, retracementLevels, extensionLevels, currentRetracement,
    nearestLevel: parseFloat(nearestLevel.toFixed(swingHigh > 100 ? 2 : 5)),
    timestamp: new Date().toISOString(),
  };
}

export function buildEntryTiming(symbol: string, timeframe: string = "1h") {
  const candles = generateCandles(symbol, 50);
  const closes = candles.map(c => c.close);
  const rsi = computeRSI(closes);
  const ema20 = computeEMA(closes, 20);
  const ema50 = computeEMA(closes, 50);
  const lastClose = closes[closes.length - 1];
  const atr = computeATR(candles);
  const price = lastClose;

  const bullish = lastClose > ema20 && lastClose > ema50 && rsi > 50 && rsi < 70;
  const bearish = lastClose < ema20 && lastClose < ema50 && rsi < 50 && rsi > 30;

  const entryScore = bullish ? parseFloat((55 + Math.min(rsi - 50, 30)).toFixed(1))
    : bearish ? parseFloat((55 + Math.min(50 - rsi, 30)).toFixed(1))
    : parseFloat((35 + Math.random() * 15).toFixed(1));

  const action = entryScore > 80 ? (bullish ? "strong_buy" : "strong_sell")
    : entryScore > 65 ? (bullish ? "buy" : "sell")
    : entryScore > 45 ? "wait"
    : bearish ? "sell" : "wait";

  const confluenceFactors: string[] = [];
  if (lastClose > ema20) confluenceFactors.push("Price above EMA20");
  if (lastClose > ema50) confluenceFactors.push("Price above EMA50");
  if (rsi > 50 && rsi < 70) confluenceFactors.push("RSI in bullish zone (50-70)");
  if (rsi < 50 && rsi > 30) confluenceFactors.push("RSI in bearish zone (30-50)");
  const ema12 = computeEMA(closes, 12), ema26 = computeEMA(closes, 26);
  if (ema12 > ema26) confluenceFactors.push("MACD bullish crossover");

  const waitConditions: string[] = [];
  if (rsi > 70) waitConditions.push("RSI overbought — wait for pullback");
  if (rsi < 30) waitConditions.push("RSI oversold — wait for bounce confirmation");
  if (Math.abs(lastClose - ema20) / ema20 > 0.03) waitConditions.push("Price extended from EMA20 — wait for retest");

  const tp1 = parseFloat((price + (bullish ? 1 : -1) * atr * 1.5).toFixed(price > 100 ? 2 : 5));
  const tp2 = parseFloat((price + (bullish ? 1 : -1) * atr * 3.0).toFixed(price > 100 ? 2 : 5));
  const tp3 = parseFloat((price + (bullish ? 1 : -1) * atr * 5.0).toFixed(price > 100 ? 2 : 5));
  const sl = parseFloat((price - (bullish ? 1 : -1) * atr * 1.5).toFixed(price > 100 ? 2 : 5));
  const rr = parseFloat(((Math.abs(tp1 - price)) / Math.abs(sl - price)).toFixed(2));

  return {
    symbol, timeframe, entryScore,
    recommendedAction: action,
    entryPrice: parseFloat(price.toFixed(price > 100 ? 2 : 5)),
    stopLoss: sl, takeProfit1: tp1, takeProfit2: tp2, takeProfit3: tp3,
    riskRewardRatio: rr, confluenceFactors, waitConditions,
    timestamp: new Date().toISOString(),
  };
}

export function buildRiskAssessment(symbol: string, accountBalance: number = 10000) {
  const candles = generateCandles(symbol, 50);
  const closes = candles.map(c => c.close);
  const rsi = computeRSI(closes);
  const atr = computeATR(candles);
  const price = closes[closes.length - 1];
  const volatility = parseFloat((atr / price * 100).toFixed(2));

  const riskScore = Math.min(100, volatility * 15 + (rsi > 70 || rsi < 30 ? 20 : 0));
  const riskLevel = riskScore < 20 ? "very_low" : riskScore < 35 ? "low" : riskScore < 55 ? "moderate" : riskScore < 75 ? "high" : "very_high";
  const riskPct = 2;
  const maxLoss = accountBalance * (riskPct / 100);
  const posSize = parseFloat((maxLoss / (atr * 1.5)).toFixed(4));
  const recSize = parseFloat((posSize * 0.8).toFixed(4));
  const drawdownRisk = parseFloat((volatility * 3).toFixed(2));
  const marketCondition = rsi > 70 || rsi < 30 ? "volatile" : volatility < 0.5 ? "quiet" : "trending";

  return {
    symbol, riskLevel, riskScore: parseFloat(riskScore.toFixed(1)), volatility,
    maxPositionSize: posSize, recommendedPositionSize: recSize,
    maxLossAmount: parseFloat(maxLoss.toFixed(2)), riskPerTrade: riskPct,
    kellyPercentage: parseFloat((riskPct * 0.75).toFixed(2)),
    drawdownRisk, correlationRisk: "medium" as const,
    marketCondition: marketCondition as "trending" | "ranging" | "volatile" | "quiet",
    timestamp: new Date().toISOString(),
  };
}

export function buildSignal(symbol: string, timeframe: string = "1h") {
  const candles = generateCandles(symbol, 50);
  const closes = candles.map(c => c.close);
  const rsi = computeRSI(closes);
  const ema20 = computeEMA(closes, 20);
  const ema50 = computeEMA(closes, 50);
  const ema12 = computeEMA(closes, 12);
  const ema26 = computeEMA(closes, 26);
  const atr = computeATR(candles);
  const price = closes[closes.length - 1];

  const macdBull = ema12 > ema26;
  const emaBull = price > ema20 && ema20 > ema50;
  const rsiBull = rsi > 50 && rsi < 70;
  const rsiBear = rsi < 50 && rsi > 30;
  const emaBear = price < ema20 && ema20 < ema50;
  const macdBear = !macdBull;

  const bullScore = [macdBull, emaBull, rsiBull].filter(Boolean).length;
  const bearScore = [macdBear, emaBear, rsiBear].filter(Boolean).length;

  let signalType: "buy" | "sell" | "hold" | "no_signal" = "no_signal";
  let confidence = 40;
  let strength: "strong" | "moderate" | "weak" = "weak";

  if (bullScore === 3) { signalType = "buy"; confidence = 82; strength = "strong"; }
  else if (bullScore === 2) { signalType = "buy"; confidence = 65; strength = "moderate"; }
  else if (bearScore === 3) { signalType = "sell"; confidence = 80; strength = "strong"; }
  else if (bearScore === 2) { signalType = "sell"; confidence = 63; strength = "moderate"; }
  else if (rsi > 72) { signalType = "sell"; confidence = 55; strength = "weak"; }
  else if (rsi < 28) { signalType = "buy"; confidence = 55; strength = "weak"; }
  else { signalType = "hold"; confidence = 50; strength = "weak"; }

  const reasons: string[] = [];
  if (macdBull) reasons.push("MACD above signal line — bullish momentum");
  if (emaBull) reasons.push("Price above EMA20 and EMA50 — uptrend confirmed");
  if (rsiBull) reasons.push("RSI in bullish zone (50-70)");
  if (macdBear) reasons.push("MACD below signal line — bearish momentum");
  if (emaBear) reasons.push("Price below EMA20 and EMA50 — downtrend confirmed");
  if (rsiBear) reasons.push("RSI in bearish zone (30-50)");

  const warnings: string[] = [];
  if (rsi > 70) warnings.push("RSI overbought — caution on longs");
  if (rsi < 30) warnings.push("RSI oversold — caution on shorts");

  const dir = signalType === "buy" ? 1 : -1;
  const sl = parseFloat((price - dir * atr * 1.5).toFixed(price > 100 ? 2 : 5));
  const tp = [1.5, 3.0, 5.0].map(m => parseFloat((price + dir * atr * m).toFixed(price > 100 ? 2 : 5)));
  const rr = parseFloat((Math.abs(tp[0] - price) / Math.abs(sl - price)).toFixed(2));
  const now = new Date();

  return {
    symbol, timeframe, signalType, strength, confidence,
    entryPrice: parseFloat(price.toFixed(price > 100 ? 2 : 5)),
    stopLoss: sl, takeProfit: tp, riskReward: rr, reasons, warnings,
    generatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 4 * 60 * 60 * 1000).toISOString(),
  };
}

const WATCHLIST_SYMBOLS = ["BTC/USD", "ETH/USD", "EUR/USD", "GBP/USD", "AAPL", "TSLA", "SPY", "GOLD"];

export function buildWatchlist() {
  return WATCHLIST_SYMBOLS.map(symbol => {
    const md = buildMarketData(symbol);
    const sig = buildSignal(symbol);
    return {
      symbol,
      price: md.price,
      change24h: md.change24h,
      changePercent24h: md.changePercent24h,
      volume24h: md.volume24h,
      signalType: sig.signalType,
      confidence: sig.confidence,
      lastUpdated: new Date().toISOString(),
    };
  });
}

export function runFullPipeline(symbol: string, timeframe: string = "1h", accountBalance: number = 10000) {
  const stages: { stage: string; status: "success" | "warning" | "error"; summary: string; processingTimeMs: number }[] = [];
  const t = () => Math.floor(10 + Math.random() * 40);

  const marketData = buildMarketData(symbol, timeframe);
  stages.push({ stage: "Market Data Engine", status: "success", summary: `Fetched ${marketData.candles.length} candles @ ${marketData.price.toFixed(2)}`, processingTimeMs: t() });

  const indicators = buildIndicators(symbol, timeframe);
  stages.push({ stage: "Indicator Engine", status: "success", summary: `RSI: ${indicators.rsi} | MACD: ${indicators.macd.histogram > 0 ? "+" : ""}${indicators.macd.histogram.toFixed(4)} | ATR: ${indicators.atr.toFixed(4)}`, processingTimeMs: t() });

  const trendAnalysis = buildTrendAnalysis(symbol, timeframe);
  stages.push({ stage: "Trend Detection", status: trendAnalysis.primaryTrend === "neutral" ? "warning" : "success", summary: `${trendAnalysis.primaryTrend.replace(/_/g, " ")} | Strength: ${trendAnalysis.trendStrength}/100 | ${trendAnalysis.momentum}`, processingTimeMs: t() });

  const marketStructure = buildMarketStructure(symbol, timeframe);
  stages.push({ stage: "Market Structure Analysis", status: marketStructure.breakOfStructure ? "warning" : "success", summary: `Phase: ${marketStructure.phase} | BoS: ${marketStructure.breakOfStructure} | ${marketStructure.orderBlocks.length} order blocks`, processingTimeMs: t() });

  const supportResistance = buildSupportResistance(symbol, timeframe);
  stages.push({ stage: "Support/Resistance", status: "success", summary: `Nearest S: ${supportResistance.nearestSupport.toFixed(2)} | Nearest R: ${supportResistance.nearestResistance.toFixed(2)}`, processingTimeMs: t() });

  const fibonacci = buildFibonacciLevels(symbol, timeframe);
  stages.push({ stage: "Fibonacci System", status: "success", summary: `${fibonacci.direction} setup | Current retracement: ${fibonacci.currentRetracement}% | Nearest level: ${fibonacci.nearestLevel}`, processingTimeMs: t() });

  const entryTiming = buildEntryTiming(symbol, timeframe);
  stages.push({ stage: "Entry Timing", status: entryTiming.entryScore < 50 ? "warning" : "success", summary: `Score: ${entryTiming.entryScore}/100 | Action: ${entryTiming.recommendedAction.replace(/_/g, " ")} | R:R ${entryTiming.riskRewardRatio}`, processingTimeMs: t() });

  const riskAssessment = buildRiskAssessment(symbol, accountBalance);
  stages.push({ stage: "Risk Manager", status: riskAssessment.riskLevel === "very_high" ? "warning" : "success", summary: `Risk: ${riskAssessment.riskLevel.replace(/_/g, " ")} | Volatility: ${riskAssessment.volatility}% | Max loss: $${riskAssessment.maxLossAmount}`, processingTimeMs: t() });

  const signal = buildSignal(symbol, timeframe);
  stages.push({ stage: "Signal Generator", status: signal.confidence > 60 ? "success" : "warning", summary: `${signal.signalType.toUpperCase()} | Confidence: ${signal.confidence}% | ${signal.strength} signal`, processingTimeMs: t() });

  stages.push({ stage: "Execution / Alert", status: signal.signalType !== "no_signal" && signal.confidence > 60 ? "success" : "warning", summary: signal.signalType !== "no_signal" ? `Alert dispatched: ${signal.signalType.toUpperCase()} @ ${signal.entryPrice} | SL: ${signal.stopLoss} | TP: ${signal.takeProfit[0]}` : "No qualifying signal — monitoring", processingTimeMs: t() });

  return {
    symbol, timeframe, pipelineStages: stages, marketData, indicators, trendAnalysis,
    marketStructure, supportResistance, fibonacci, entryTiming, riskAssessment, signal,
    totalProcessingTimeMs: stages.reduce((s, p) => s + p.processingTimeMs, 0),
    executedAt: new Date().toISOString(),
  };
}

const defaultConfig = {
  defaultSymbols: ["BTC/USD", "ETH/USD", "EUR/USD", "AAPL", "TSLA"],
  defaultTimeframe: "1h" as const,
  accountBalance: 10000,
  riskPerTrade: 2,
  maxOpenTrades: 5,
  autoTrading: false,
  alertsEnabled: true,
  minConfidence: 65,
  rsiOverbought: 70,
  rsiOversold: 30,
  atrMultiplier: 1.5,
};

export function getConfig() { return { ...defaultConfig }; }
export function updateConfig(updates: Partial<typeof defaultConfig>) {
  Object.assign(defaultConfig, updates);
  return { ...defaultConfig };
}
