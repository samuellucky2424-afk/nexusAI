import {
  SUPPORTED_SYMBOLS,
  type SupportedSymbol,
  type Timeframe,
} from "./bybitClient.js";
import { placePaperOrder } from "./paperTrading.js";
import { placeTestnetOrder } from "./testnetExecution.js";
import { buildOrderPlan, getConfig } from "./tradingEngine.js";
import type { RobotConfig } from "./types.js";

export const AUTO_SCAN_INTERVAL_MS = 10_000;
export const MAX_AUTO_SPREAD_BPS = 25;
export const MAX_AUTO_ORDERS_PER_CYCLE = 1;

interface AutoScanPlan {
  context: {
    symbol: SupportedSymbol;
    timeframe: Timeframe;
  };
  marketData: {
    bid: number;
    ask: number;
    turnover24h: number;
    isStale: boolean;
    latestCandleClosedAt: string;
  };
  signal: {
    signalType: string;
    confidence: number;
    dataQuality: string;
  };
}

interface AutoOrderResult {
  idempotentReplay?: boolean;
}

export interface AutoScanDependencies {
  symbols: readonly SupportedSymbol[];
  getConfig: () => RobotConfig;
  buildOrderPlan: (symbol: string, timeframe: string) => Promise<AutoScanPlan>;
  placePaperOrder: (
    symbol: string,
    timeframe: string,
    idempotencyKey: string,
  ) => Promise<AutoOrderResult>;
  placeTestnetOrder: (
    symbol: string,
    timeframe: string,
    idempotencyKey: string,
  ) => Promise<AutoOrderResult>;
}

export interface AutoScanCycleResult {
  active: boolean;
  mode: RobotConfig["executionMode"];
  timeframe: Timeframe;
  scannedSymbols: number;
  actionableBuys: number;
  ordersPlaced: number;
  idempotentReplays: number;
  skippedSymbols: number;
  errors: Array<{ symbol: SupportedSymbol; message: string }>;
}

export interface AutoScannerStatus {
  enabled: boolean;
  running: boolean;
  intervalMs: number;
  buyOnly: true;
  mode: RobotConfig["executionMode"];
  timeframe: Timeframe;
  symbols: SupportedSymbol[];
  maxSpreadBps: number;
  maxOrdersPerCycle: 1;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  lastCycle: AutoScanCycleResult | null;
}

const defaultDependencies: AutoScanDependencies = {
  symbols: Object.keys(SUPPORTED_SYMBOLS) as SupportedSymbol[],
  getConfig,
  buildOrderPlan,
  placePaperOrder,
  placeTestnetOrder,
};

function skipReason(plan: AutoScanPlan, config: RobotConfig): string | null {
  if (plan.signal.signalType !== "buy") return "not_buy";
  if (plan.signal.confidence < config.minConfidence) return "below_score";
  if (plan.signal.dataQuality !== "good" || plan.marketData.isStale)
    return "bad_data";
  if (plan.marketData.turnover24h <= 0) return "no_turnover";
  if (
    plan.marketData.bid <= 0 ||
    plan.marketData.ask <= 0 ||
    plan.marketData.ask < plan.marketData.bid
  ) {
    return "invalid_book";
  }
  const midpoint = (plan.marketData.ask + plan.marketData.bid) / 2;
  const spreadBps =
    ((plan.marketData.ask - plan.marketData.bid) / midpoint) * 10_000;
  return spreadBps > MAX_AUTO_SPREAD_BPS ? "spread_too_wide" : null;
}

export function autoOrderIdempotencyKey(
  mode: "paper" | "testnet",
  plan: Pick<AutoScanPlan, "context" | "marketData">,
): string {
  const closedAt = Date.parse(plan.marketData.latestCandleClosedAt);
  if (!Number.isFinite(closedAt))
    throw new RangeError("Latest closed-candle timestamp is invalid");
  return `auto:${mode}:${plan.context.symbol.replace("/", "-")}:${plan.context.timeframe}:${closedAt}`;
}

export async function runAutoScanCycle(
  dependencies: AutoScanDependencies = defaultDependencies,
): Promise<AutoScanCycleResult> {
  const config = dependencies.getConfig();
  const result: AutoScanCycleResult = {
    active:
      config.autoTrading &&
      !config.killSwitch &&
      config.executionMode !== "disabled",
    mode: config.executionMode,
    timeframe: config.defaultTimeframe,
    scannedSymbols: 0,
    actionableBuys: 0,
    ordersPlaced: 0,
    idempotentReplays: 0,
    skippedSymbols: 0,
    errors: [],
  };
  if (!result.active || config.executionMode === "disabled") return result;

  const analyses = await Promise.all(
    dependencies.symbols.map(async (symbol) => {
      try {
        return {
          symbol,
          plan: await dependencies.buildOrderPlan(
            symbol,
            config.defaultTimeframe,
          ),
        };
      } catch (error) {
        return { symbol, error };
      }
    }),
  );

  for (const analysis of analyses) {
    result.scannedSymbols += 1;
    if ("error" in analysis) {
      result.errors.push({
        symbol: analysis.symbol,
        message:
          analysis.error instanceof Error
            ? analysis.error.message
            : "Unknown automatic scan error",
      });
      continue;
    }

    const { plan, symbol } = analysis;
    if (skipReason(plan, config)) {
      result.skippedSymbols += 1;
      continue;
    }
    result.actionableBuys += 1;
    if (result.ordersPlaced >= MAX_AUTO_ORDERS_PER_CYCLE) {
      result.skippedSymbols += 1;
      continue;
    }
    try {
      const idempotencyKey = autoOrderIdempotencyKey(
        config.executionMode,
        plan,
      );
      const response =
        config.executionMode === "paper"
          ? await dependencies.placePaperOrder(
              symbol,
              config.defaultTimeframe,
              idempotencyKey,
            )
          : await dependencies.placeTestnetOrder(
              symbol,
              config.defaultTimeframe,
              idempotencyKey,
            );
      if (response.idempotentReplay) result.idempotentReplays += 1;
      else result.ordersPlaced += 1;
    } catch (error) {
      result.errors.push({
        symbol,
        message:
          error instanceof Error
            ? error.message
            : "Unknown automatic order error",
      });
    }
  }
  return result;
}

let interval: ReturnType<typeof setInterval> | null = null;
let running = false;
let status: AutoScannerStatus = {
  enabled: false,
  running: false,
  intervalMs: AUTO_SCAN_INTERVAL_MS,
  buyOnly: true,
  mode: "disabled",
  timeframe: "1h",
  symbols: [...defaultDependencies.symbols],
  maxSpreadBps: MAX_AUTO_SPREAD_BPS,
  maxOrdersPerCycle: MAX_AUTO_ORDERS_PER_CYCLE,
  lastStartedAt: null,
  lastCompletedAt: null,
  lastCycle: null,
};

export function getAutoScannerStatus(): AutoScannerStatus {
  const config = getConfig();
  return {
    ...status,
    enabled:
      config.autoTrading &&
      !config.killSwitch &&
      config.executionMode !== "disabled",
    running,
    mode: config.executionMode,
    timeframe: config.defaultTimeframe,
    symbols: [...defaultDependencies.symbols],
  };
}

export function startAutoScanner(): () => void {
  if (interval) return stopAutoScanner;

  const tick = async () => {
    if (running) return;
    running = true;
    status = {
      ...getAutoScannerStatus(),
      running: true,
      lastStartedAt: new Date().toISOString(),
    };
    try {
      const lastCycle = await runAutoScanCycle();
      status = {
        ...getAutoScannerStatus(),
        running: false,
        lastCompletedAt: new Date().toISOString(),
        lastCycle,
      };
      if (lastCycle.ordersPlaced > 0) {
        console.log(
          `Automatic BUY scanner placed ${lastCycle.ordersPlaced} ${lastCycle.mode} order(s)`,
        );
      }
    } catch (error) {
      console.error("Automatic BUY scanner cycle failed", error);
    } finally {
      running = false;
      status = { ...status, running: false };
    }
  };

  void tick();
  interval = setInterval(() => void tick(), AUTO_SCAN_INTERVAL_MS);
  interval.unref();
  return stopAutoScanner;
}

export function stopAutoScanner(): void {
  if (interval) clearInterval(interval);
  interval = null;
  running = false;
  status = { ...status, running: false };
}
