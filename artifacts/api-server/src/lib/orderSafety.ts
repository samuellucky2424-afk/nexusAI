import { createHash } from "node:crypto";

import type { JsonObject } from "@workspace/db";

import type { RobotConfig } from "./types.js";
import { HttpError } from "../middlewares/errors.js";

export interface SafetyPlan {
  side: "Buy" | "Sell" | null;
  signal: {
    signalType: string;
    confidence: number;
    dataQuality: string;
    stopLoss: number | null;
    takeProfit: number[];
    generatedAt: string;
    expiresAt: string;
  };
  riskAssessment: {
    tradable: boolean;
    recommendedPositionSizeExact: string;
  };
  marketData: { isStale: boolean; exchangeTimestamp?: string };
  executionPrice: number;
  priceDriftBps: number;
}

export interface ProtectedSpotIocLimitOrderInput {
  symbol: string;
  side: "Buy" | "Sell";
  quantity: string;
  price: string;
  orderLinkId: string;
  stopLoss: string;
  takeProfit: string;
}

export function buildProtectedSpotIocLimitOrder(input: ProtectedSpotIocLimitOrderInput) {
  return {
    category: "spot",
    symbol: input.symbol,
    side: input.side,
    orderType: "Limit",
    qty: input.quantity,
    price: input.price,
    timeInForce: "IOC",
    orderLinkId: input.orderLinkId,
    isLeverage: 0,
    orderFilter: "Order",
    takeProfit: input.takeProfit,
    stopLoss: input.stopLoss,
    tpOrderType: "Market",
    slOrderType: "Market",
  };
}

export function jsonObject(value: unknown): JsonObject {
  return value as JsonObject;
}

export function clientOrderId(idempotencyKey: string, prefix: "paper" | "tn"): string {
  const digest = createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 24);
  return `nx-${prefix}-${digest}`;
}

export function assertOrderPlan(
  plan: SafetyPlan,
  config: RobotConfig,
  requiredMode: "paper" | "testnet",
): asserts plan is SafetyPlan & { side: "Buy" | "Sell"; signal: SafetyPlan["signal"] & { stopLoss: number } } {
  if (config.executionMode !== requiredMode) {
    throw new HttpError(409, `Robot execution mode must be ${requiredMode}`);
  }
  if (config.killSwitch) throw new HttpError(423, "The trading kill switch is enabled");
  if (plan.marketData.isStale || plan.signal.dataQuality !== "good") {
    throw new HttpError(409, "Market data is stale or insufficient; order blocked");
  }
  if (plan.side == null || (plan.signal.signalType !== "buy" && plan.signal.signalType !== "sell")) {
    throw new HttpError(409, "There is no actionable buy or sell signal");
  }
  if (plan.signal.confidence < config.minConfidence) {
    throw new HttpError(409, "Signal score is below the configured threshold");
  }
  const exchangeNow = plan.marketData.exchangeTimestamp ? Date.parse(plan.marketData.exchangeTimestamp) : Date.now();
  if (Date.parse(plan.signal.expiresAt) <= exchangeNow) throw new HttpError(409, "Signal has expired");
  if (plan.signal.stopLoss == null || plan.signal.takeProfit.length === 0) {
    throw new HttpError(409, "A protective stop and take-profit are required");
  }
  if (!plan.riskAssessment.tradable || Number(plan.riskAssessment.recommendedPositionSizeExact) <= 0) {
    throw new HttpError(409, "Exchange-aware position sizing rejected this order");
  }
  const maximumDriftBps = Math.max(50, config.slippageBps * 5);
  if (!Number.isFinite(plan.priceDriftBps) || plan.priceDriftBps > maximumDriftBps) {
    throw new HttpError(409, `Price moved ${plan.priceDriftBps} bps from the closed-candle signal; order blocked`);
  }
  const directionValid = plan.side === "Buy"
    ? plan.signal.stopLoss < plan.executionPrice && plan.signal.takeProfit[0] > plan.executionPrice
    : plan.signal.stopLoss > plan.executionPrice && plan.signal.takeProfit[0] < plan.executionPrice;
  if (!directionValid) throw new HttpError(409, "Protective levels are no longer valid at the current executable price");
}

export function assertPortfolioLimits(
  config: RobotConfig,
  accountBalance: number,
  openOrders: number,
  realizedPnlToday: number,
  openNotional = 0,
): void {
  if (openOrders >= config.maxOpenTrades) {
    throw new HttpError(409, `Maximum open trades (${config.maxOpenTrades}) reached`);
  }
  const maximumDailyLoss = accountBalance * config.maxDailyLoss / 100;
  if (realizedPnlToday <= -maximumDailyLoss) {
    throw new HttpError(423, `Daily loss limit of ${config.maxDailyLoss}% reached`);
  }
  const maximumPortfolioNotional = accountBalance * config.maxPortfolioAllocation;
  if (openNotional > maximumPortfolioNotional + 0.01) {
    throw new HttpError(409, `Portfolio allocation limit of ${config.maxPortfolioAllocation * 100}% would be exceeded`);
  }
}
