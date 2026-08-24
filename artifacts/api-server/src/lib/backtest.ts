import { getTimeframeDurationMs, type RawCandle, type SupportedSymbol, type Timeframe } from "./bybitClient.js";
import {
  analyzeStructure,
  analyzeTrend,
  computeIndicators,
  computeSupportResistance,
  generateSignal,
} from "./analytics.js";
import type { RobotConfig } from "./types.js";

interface BacktestTrade {
  id: string;
  side: "buy" | "sell";
  signalTime: string;
  entryTime: string;
  exitTime: string;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  quantity: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  outcome: "win" | "loss" | "timeout";
  score: number;
}

export interface BacktestOptions {
  initialBalance?: number;
  maximumHoldingBars?: number;
  warmupCandles?: number;
}

function maximumDrawdown(equityCurve: number[]): number {
  let peak = equityCurve[0] ?? 0;
  let maximum = 0;
  for (const equity of equityCurve) {
    peak = Math.max(peak, equity);
    if (peak > 0) maximum = Math.max(maximum, (peak - equity) / peak * 100);
  }
  return maximum;
}

export function runBacktest(
  symbol: SupportedSymbol,
  timeframe: Timeframe,
  candles: RawCandle[],
  config: RobotConfig,
  options: BacktestOptions = {},
) {
  const warmup = Math.max(220, options.warmupCandles ?? 260);
  if (candles.length < warmup + 20) throw new RangeError(`Backtest requires at least ${warmup + 20} closed candles`);
  const maximumHoldingBars = Math.max(1, Math.min(100, options.maximumHoldingBars ?? 20));
  let balance = options.initialBalance ?? config.accountBalance;
  const initialBalance = balance;
  const equityCurve = [balance];
  const trades: BacktestTrade[] = [];
  let index = warmup - 1;
  while (index < candles.length - 2) {
    const history = candles.slice(0, index + 1);
    const indicators = computeIndicators(symbol, timeframe, history);
    const trend = analyzeTrend(symbol, timeframe, history, indicators);
    const structure = analyzeStructure(symbol, timeframe, history, indicators);
    const levels = computeSupportResistance(symbol, timeframe, history, indicators);
    const signal = generateSignal(
      symbol,
      timeframe,
      history,
      indicators,
      trend,
      structure,
      levels,
      config,
      candles[index].startTime + getTimeframeDurationMs(timeframe) + 1,
    );
    if ((signal.signalType !== "buy" && signal.signalType !== "sell") || signal.stopLoss == null || signal.takeProfit[0] == null) {
      index += 1;
      continue;
    }
    const direction = signal.signalType === "buy" ? 1 : -1;
    const entryCandle = candles[index + 1];
    const slippageRate = config.slippageBps / 10_000;
    const entryPrice = entryCandle.open * (1 + direction * slippageRate);
    const stopLoss = signal.stopLoss;
    const takeProfit = signal.takeProfit[0];
    const riskPerUnit = Math.abs(entryPrice - stopLoss);
    if (riskPerUnit <= 0) {
      index += 1;
      continue;
    }
    const riskAmount = balance * config.riskPerTrade / 100;
    const allocationCap = balance * config.maxTradeAllocation / entryPrice;
    const quantity = Math.min(riskAmount / riskPerUnit, allocationCap);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      index += 1;
      continue;
    }
    let exitIndex = Math.min(candles.length - 1, index + maximumHoldingBars);
    let exitPrice = candles[exitIndex].close;
    let outcome: BacktestTrade["outcome"] = "timeout";
    for (let cursor = index + 1; cursor <= exitIndex; cursor += 1) {
      const candle = candles[cursor];
      const stopHit = direction === 1 ? candle.low <= stopLoss : candle.high >= stopLoss;
      const targetHit = direction === 1 ? candle.high >= takeProfit : candle.low <= takeProfit;
      if (stopHit) {
        // If both levels occur in the same OHLC candle, take the conservative stop-first result.
        exitIndex = cursor;
        exitPrice = stopLoss * (1 - direction * slippageRate);
        outcome = "loss";
        break;
      }
      if (targetHit) {
        exitIndex = cursor;
        exitPrice = takeProfit * (1 - direction * slippageRate);
        outcome = "win";
        break;
      }
    }
    const grossPnl = (exitPrice - entryPrice) * direction * quantity;
    const fees = (entryPrice + exitPrice) * quantity * config.feeRateBps / 10_000;
    const netPnl = grossPnl - fees;
    balance += netPnl;
    equityCurve.push(balance);
    trades.push({
      id: `${symbol}-${timeframe}-${entryCandle.startTime}`,
      side: signal.signalType,
      signalTime: candles[index].time,
      entryTime: entryCandle.time,
      exitTime: candles[exitIndex].time,
      entryPrice,
      exitPrice,
      stopLoss,
      takeProfit,
      quantity,
      grossPnl,
      fees,
      netPnl,
      outcome,
      score: signal.score,
    });
    index = exitIndex + 1;
  }
  const wins = trades.filter((trade) => trade.netPnl > 0);
  const losses = trades.filter((trade) => trade.netPnl <= 0);
  const grossProfit = wins.reduce((sum, trade) => sum + trade.netPnl, 0);
  const grossLoss = Math.abs(losses.reduce((sum, trade) => sum + trade.netPnl, 0));
  return {
    symbol,
    timeframe,
    methodology: {
      closedCandlesOnly: true,
      nextBarEntry: true,
      conservativeSameBarStopPriority: true,
      includesFees: true,
      includesSlippage: true,
      confidenceCalibrated: false,
    },
    initialBalance,
    finalBalance: balance,
    netProfit: balance - initialBalance,
    returnPercent: (balance - initialBalance) / initialBalance * 100,
    maximumDrawdownPercent: maximumDrawdown(equityCurve),
    totalTrades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRatePercent: trades.length === 0 ? 0 : wins.length / trades.length * 100,
    profitFactor: grossLoss === 0 ? null : grossProfit / grossLoss,
    expectancy: trades.length === 0 ? 0 : (balance - initialBalance) / trades.length,
    equityCurve,
    trades,
    startedAt: candles[warmup - 1].time,
    endedAt: candles.at(-1)!.time,
  };
}

export function runWalkForwardEvaluation(
  symbol: SupportedSymbol,
  timeframe: Timeframe,
  candles: RawCandle[],
  config: RobotConfig,
  folds = 3,
) {
  if (!Number.isInteger(folds) || folds < 2 || folds > 6) throw new RangeError("Walk-forward folds must be an integer from 2 to 6");
  const warmup = 260;
  const usable = candles.length - warmup;
  if (usable < folds * 40) throw new RangeError("Insufficient candles for requested walk-forward folds");
  const foldSize = Math.floor(usable / folds);
  const results = [];
  for (let fold = 0; fold < folds; fold += 1) {
    const testStart = warmup + fold * foldSize;
    const testEnd = fold === folds - 1 ? candles.length : testStart + foldSize;
    const testWithWarmup = candles.slice(Math.max(0, testStart - warmup), testEnd);
    const result = runBacktest(symbol, timeframe, testWithWarmup, config, {
      initialBalance: config.accountBalance,
      warmupCandles: warmup,
    });
    results.push({
      fold: fold + 1,
      outOfSampleStart: candles[testStart].time,
      outOfSampleEnd: candles[testEnd - 1].time,
      totalTrades: result.totalTrades,
      returnPercent: result.returnPercent,
      maximumDrawdownPercent: result.maximumDrawdownPercent,
      winRatePercent: result.winRatePercent,
      profitFactor: result.profitFactor,
    });
  }
  const foldsWithTrades = results.filter((result) => result.totalTrades > 0);
  return {
    symbol,
    timeframe,
    folds: results,
    aggregate: {
      totalTrades: results.reduce((sum, result) => sum + result.totalTrades, 0),
      averageReturnPercent: results.reduce((sum, result) => sum + result.returnPercent, 0) / results.length,
      averageMaximumDrawdownPercent: results.reduce((sum, result) => sum + result.maximumDrawdownPercent, 0) / results.length,
      profitableFoldPercent: foldsWithTrades.length === 0
        ? 0
        : foldsWithTrades.filter((result) => result.returnPercent > 0).length / foldsWithTrades.length * 100,
    },
    warning: "Walk-forward results are evidence, not a guarantee of future profitability.",
  };
}
