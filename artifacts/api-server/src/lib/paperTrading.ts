import type { PaperOrderRow } from "@workspace/db";

import { getTimeframeDurationMs, normalizeTimeframe } from "./bybitClient.js";
import {
  closePaperOrder,
  attachPaperSignal,
  cancelPaperOrder,
  countOpenPaperOrders,
  createPaperOrder,
  findPaperOrderByClientId,
  findPaperOrderById,
  getTodayPaperRealizedPnl,
  getOpenPaperNotional,
  listPaperOrders,
  persistSignal,
  updateSignalOutcome,
} from "./persistence.js";
import { assertOrderPlan, assertPortfolioLimits, clientOrderId, jsonObject } from "./orderSafety.js";
import { quantizeDecimal } from "./precision.js";
import { buildMarketData, buildOrderPlan, getConfig } from "./tradingEngine.js";
import { HttpError } from "../middlewares/errors.js";

function serialize(order: PaperOrderRow) {
  return {
    ...order,
    quantity: Number(order.quantity),
    entryPrice: Number(order.entryPrice),
    stopLoss: order.stopLoss == null ? null : Number(order.stopLoss),
    takeProfit: order.takeProfit == null ? null : Number(order.takeProfit),
    realizedPnl: order.realizedPnl == null ? null : Number(order.realizedPnl),
    openedAt: order.openedAt.toISOString(),
    closedAt: order.closedAt?.toISOString() ?? null,
    updatedAt: order.updatedAt.toISOString(),
  };
}

function simulatedExitPnl(order: PaperOrderRow, rawExitPrice: number, feeRateBps: number, slippageBps: number) {
  const direction = order.side === "Buy" ? 1 : -1;
  const slippage = slippageBps / 10_000;
  const exitPrice = rawExitPrice * (1 - direction * slippage);
  const quantity = Number(order.quantity);
  const entry = Number(order.entryPrice);
  const grossPnl = (exitPrice - entry) * direction * quantity;
  const fees = (entry + exitPrice) * quantity * feeRateBps / 10_000;
  return { exitPrice, grossPnl, fees, netPnl: grossPnl - fees };
}

export async function placePaperOrder(symbol: string, timeframe: string, idempotencyKey: string) {
  const orderLinkId = clientOrderId(idempotencyKey, "paper");
  const existing = await findPaperOrderByClientId(orderLinkId);
  if (existing) return { idempotentReplay: true, order: serialize(existing) };

  const config = getConfig();
  const plan = await buildOrderPlan(symbol, timeframe, config.accountBalance);
  const safetyPlan = { ...plan, signal: plan.executionSignal };
  assertOrderPlan(safetyPlan, config, "paper");
  const direction = safetyPlan.side === "Buy" ? 1 : -1;
  const entryPrice = quantizeDecimal(
    safetyPlan.executionPrice * (1 + direction * config.slippageBps / 10_000),
    plan.context.instrument.tickSize,
    "nearest",
  );
  const stopLoss = quantizeDecimal(safetyPlan.signal.stopLoss, plan.context.instrument.tickSize, "nearest");
  const takeProfit = quantizeDecimal(safetyPlan.signal.takeProfit[0], plan.context.instrument.tickSize, "nearest");
  const roundedLevelsValid = safetyPlan.side === "Buy"
    ? Number(stopLoss) < Number(entryPrice) && Number(takeProfit) > Number(entryPrice)
    : Number(stopLoss) > Number(entryPrice) && Number(takeProfit) < Number(entryPrice);
  if (!roundedLevelsValid) throw new HttpError(409, "Exchange-rounded protective levels are invalid at the simulated entry");
  const created = await createPaperOrder({
    clientOrderId: orderLinkId,
    symbol: plan.context.symbol,
    side: safetyPlan.side,
    quantity: plan.riskAssessment.recommendedPositionSizeExact,
    entryPrice,
    stopLoss,
    takeProfit,
    payload: jsonObject({
      environment: "paper",
      timeframe: plan.context.timeframe,
      snapshotId: plan.context.snapshotId,
      scoreIsCalibratedProbability: false,
      priceDriftBps: plan.priceDriftBps,
      feeRateBps: config.feeRateBps,
      slippageBps: config.slippageBps,
    }),
  });
  if (!created.created) return { idempotentReplay: true, order: serialize(created.order) };
  try {
    const [openOrders, realizedPnlToday, openNotional] = await Promise.all([
      countOpenPaperOrders(),
      getTodayPaperRealizedPnl(),
      getOpenPaperNotional(),
    ]);
    assertPortfolioLimits(config, config.accountBalance, Math.max(0, openOrders - 1), realizedPnlToday, openNotional);
  } catch (error) {
    await cancelPaperOrder(created.order.id);
    throw error;
  }
  let signalId: string;
  try {
    signalId = await persistSignal(plan.signal, plan.context.snapshotId);
    await attachPaperSignal(created.order.id, signalId);
  } catch (error) {
    await cancelPaperOrder(created.order.id);
    throw error;
  }
  const order = await findPaperOrderById(created.order.id);
  return { idempotentReplay: false, order: serialize(order ?? { ...created.order, signalId }) };
}

async function closeAtPrice(order: PaperOrderRow, rawExitPrice: number, reason: string) {
  const config = getConfig();
  const result = simulatedExitPnl(order, rawExitPrice, config.feeRateBps, config.slippageBps);
  const closedNow = await closePaperOrder(order.id, String(result.exitPrice), String(result.netPnl));
  if (closedNow && order.signalId) {
    await updateSignalOutcome(order.signalId, result.netPnl > 0 ? "win" : "loss", String(result.netPnl));
  }
  const closed = await findPaperOrderById(order.id);
  return {
    reason,
    grossPnl: result.grossPnl,
    fees: result.fees,
    order: closed ? serialize(closed) : null,
  };
}

export async function closePaperPosition(id: string) {
  const order = await findPaperOrderById(id);
  if (!order) throw new HttpError(404, "Paper order not found");
  if (order.status !== "open") return { reason: "already_closed", order: serialize(order) };
  const timeframe = typeof order.payload.timeframe === "string" ? order.payload.timeframe : "1h";
  const market = await buildMarketData(order.symbol, timeframe);
  const executablePrice = order.side === "Buy" ? market.bid : market.ask;
  return closeAtPrice(order, executablePrice, "manual_close");
}

async function reconcileOne(order: PaperOrderRow): Promise<ReturnType<typeof serialize>> {
  if (order.status !== "open" || order.stopLoss == null || order.takeProfit == null) return serialize(order);
  const timeframe = normalizeTimeframe(typeof order.payload.timeframe === "string" ? order.payload.timeframe : "1h");
  const market = await buildMarketData(order.symbol, timeframe);
  const duration = getTimeframeDurationMs(timeframe);
  const relevant = market.candles.filter((candle) => candle.startTime + duration > order.openedAt.getTime());
  const stop = Number(order.stopLoss);
  const target = Number(order.takeProfit);
  for (const candle of relevant) {
    const stopHit = order.side === "Buy" ? candle.low <= stop : candle.high >= stop;
    const targetHit = order.side === "Buy" ? candle.high >= target : candle.low <= target;
    if (stopHit) {
      await closeAtPrice(order, stop, targetHit ? "stop_first_same_candle" : "stop_loss");
      return serialize((await findPaperOrderById(order.id))!);
    }
    if (targetHit) {
      await closeAtPrice(order, target, "take_profit");
      return serialize((await findPaperOrderById(order.id))!);
    }
  }
  const livePrice = order.side === "Buy" ? market.bid : market.ask;
  const liveStop = order.side === "Buy" ? livePrice <= stop : livePrice >= stop;
  const liveTarget = order.side === "Buy" ? livePrice >= target : livePrice <= target;
  if (liveStop || liveTarget) {
    await closeAtPrice(order, liveStop ? stop : target, liveStop ? "stop_loss_live" : "take_profit_live");
    return serialize((await findPaperOrderById(order.id))!);
  }
  return serialize(order);
}

export async function getPaperOrders(status?: string, limit = 100, reconcile = true) {
  const orders = await listPaperOrders(status, limit);
  if (!reconcile) return orders.map(serialize);
  return Promise.all(orders.map(reconcileOne));
}
