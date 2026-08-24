import WebSocket, { type RawData } from "ws";

import type { ExecutionOrderRow } from "@workspace/db";

import {
  BybitError,
  SUPPORTED_SYMBOLS,
  TESTNET_PRIVATE_WS,
  bybitPrivateGet,
  bybitPrivatePost,
  fetchAccountBalance,
  getPrivateWebSocketAuth,
  isDefiniteBybitRejection,
  isTestnetExecutionConfigured,
} from "./bybitClient.js";
import {
  countOpenExecutionOrders,
  createExecutionOrder,
  findExecutionOrder,
  getTodayRealizedPnl,
  getOpenExecutionNotional,
  listExecutionOrders,
  persistSignal,
  recordAndGetDailyEquityChange,
  recordExecutionEvent,
  releaseLegacyDefiniteRejections,
  updateExecutionOrder,
} from "./persistence.js";
import {
  assertOrderPlan,
  assertPortfolioLimits,
  buildProtectedSpotIocLimitOrder,
  clientOrderId,
  jsonObject,
} from "./orderSafety.js";
import { quantizeDecimal } from "./precision.js";
import { buildOrderPlan, getConfig } from "./tradingEngine.js";
import { HttpError } from "../middlewares/errors.js";

interface OrderEvent {
  orderId?: string;
  orderLinkId?: string;
  orderStatus?: string;
  rejectReason?: string;
  avgPrice?: string;
  cumExecQty?: string;
  cumExecFee?: string;
  updatedTime?: string;
}

function serialize(order: ExecutionOrderRow) {
  return {
    ...order,
    quantity: Number(order.quantity),
    realizedPnl: order.realizedPnl == null ? null : Number(order.realizedPnl),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  };
}

async function prepareOrderConfirmation(orderLinkId: string) {
  const auth = await getPrivateWebSocketAuth();
  const socket = new WebSocket(TESTNET_PRIVATE_WS);
  let settled = false;
  let eventResolve: (event: OrderEvent | null) => void = () => undefined;
  const eventPromise = new Promise<OrderEvent | null>((resolve) => { eventResolve = resolve; });
  const readyPromise = new Promise<void>((resolve, reject) => {
    let connectionTimer: ReturnType<typeof setTimeout>;
    const fail = (error: Error) => {
      clearTimeout(connectionTimer);
      if (!settled) {
        socket.terminate();
        reject(error);
      }
    };
    connectionTimer = setTimeout(() => fail(new Error("Bybit private WebSocket connection timed out")), 8_000);
    socket.once("error", fail);
    socket.once("open", () => {
      socket.send(JSON.stringify({ op: "auth", args: [auth.apiKey, auth.expires, auth.signature] }));
    });
    socket.on("message", (raw: RawData) => {
      try {
        const message = JSON.parse(raw.toString()) as {
          op?: string;
          success?: boolean;
          ret_msg?: string;
          topic?: string;
          data?: OrderEvent[];
        };
        if (message.op === "auth") {
          if (!message.success) return fail(new Error(`Bybit WebSocket authentication failed: ${message.ret_msg ?? "unknown error"}`));
          socket.send(JSON.stringify({ op: "subscribe", args: ["order"] }));
          return;
        }
        if (message.op === "subscribe") {
          if (!message.success) return fail(new Error(`Bybit order subscription failed: ${message.ret_msg ?? "unknown error"}`));
          clearTimeout(connectionTimer);
          settled = true;
          resolve();
          return;
        }
        if (message.topic === "order" && Array.isArray(message.data)) {
          const orderEvent = message.data.find((event) => event.orderLinkId === orderLinkId);
          if (orderEvent) eventResolve(orderEvent);
        }
      } catch {
        // Ignore unrelated or malformed frames; REST reconciliation remains the fallback.
      }
    });
    socket.once("close", () => eventResolve(null));
  });
  await readyPromise;
  const ping = setInterval(() => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ op: "ping" }));
  }, 20_000);
  return {
    async wait(): Promise<OrderEvent | null> {
      return Promise.race([
        eventPromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000)),
      ]);
    },
    close(): void {
      clearInterval(ping);
      socket.close();
    },
  };
}

async function reconcileByRest(orderLinkId: string): Promise<OrderEvent | null> {
  const result = await bybitPrivateGet<{ list: OrderEvent[] }>("/v5/order/realtime", {
    category: "spot",
    orderLinkId,
  });
  return result.list?.find((order) => order.orderLinkId === orderLinkId) ?? null;
}

export async function placeTestnetOrder(symbol: string, timeframe: string, idempotencyKey: string) {
  const existing = await findExecutionOrder(idempotencyKey);
  if (existing) return { idempotentReplay: true, confirmationSource: "database", order: serialize(existing) };

  const config = getConfig();
  if (config.executionMode !== "testnet" || config.balanceSource !== "testnet") {
    throw new HttpError(409, "Robot configuration must use testnet execution and testnet balance");
  }
  if (!isTestnetExecutionConfigured()) {
    throw new HttpError(503, "Bybit testnet execution is not configured. Relaunch with BYBIT_ENV=testnet, ALLOW_TESTNET_EXECUTION=true, BYBIT_API_KEY, and BYBIT_API_SECRET");
  }
  await releaseLegacyDefiniteRejections();
  const account = await fetchAccountBalance();
  const plan = await buildOrderPlan(symbol, timeframe, account.totalEquity);
  const safetyPlan = { ...plan, signal: plan.executionSignal };
  assertOrderPlan(safetyPlan, config, "testnet");
  const quantity = plan.riskAssessment.recommendedPositionSizeExact;
  const definition = SUPPORTED_SYMBOLS[plan.context.symbol];
  if (safetyPlan.side === "Buy") {
    const requiredQuote = Number(quantity) * safetyPlan.executionPrice * (1 + config.feeRateBps / 10_000);
    if (account.availableBalance < requiredQuote) throw new HttpError(409, "Insufficient available testnet quote balance");
  } else {
    const base = account.coins.find((coin) => coin.coin === definition.baseCoin);
    if (!base || base.available < Number(quantity)) throw new HttpError(409, `Insufficient ${definition.baseCoin} testnet balance for spot sell`);
  }

  const orderLinkId = clientOrderId(idempotencyKey, "tn");
  const stopLoss = quantizeDecimal(safetyPlan.signal.stopLoss, plan.context.instrument.tickSize, "nearest");
  const takeProfit = quantizeDecimal(safetyPlan.signal.takeProfit[0], plan.context.instrument.tickSize, "nearest");
  const roundedLevelsValid = safetyPlan.side === "Buy"
    ? Number(stopLoss) < safetyPlan.executionPrice && Number(takeProfit) > safetyPlan.executionPrice
    : Number(stopLoss) > safetyPlan.executionPrice && Number(takeProfit) < safetyPlan.executionPrice;
  if (!roundedLevelsValid) throw new HttpError(409, "Exchange-rounded protective levels are invalid at the executable price");
  // Bybit only supports attached TP/SL on Spot Limit entries. An IOC limit
  // at the validated executable quote either fills immediately (possibly
  // partially) or cancels instead of leaving a stale entry resting.
  const request = buildProtectedSpotIocLimitOrder({
    symbol: plan.context.instrument.bybitSymbol,
    side: safetyPlan.side,
    quantity,
    price: quantizeDecimal(safetyPlan.executionPrice, plan.context.instrument.tickSize, "nearest"),
    orderLinkId,
    takeProfit,
    stopLoss,
  });
  const created = await createExecutionOrder({
    idempotencyKey,
    clientOrderId: orderLinkId,
    symbol: plan.context.symbol,
    side: safetyPlan.side,
    quantity,
    estimatedNotional: String(Number(quantity) * safetyPlan.executionPrice),
    request: jsonObject({ ...request, snapshotId: plan.context.snapshotId }),
  });
  if (!created.created) return { idempotentReplay: true, confirmationSource: "database_race", order: serialize(created.order) };
  const persisted = created.order;
  try {
    const [openOrders, realizedPnlToday, equityChangeToday, openNotional] = await Promise.all([
      countOpenExecutionOrders(),
      getTodayRealizedPnl(),
      recordAndGetDailyEquityChange(account.totalEquity),
      getOpenExecutionNotional(),
    ]);
    assertPortfolioLimits(
      config,
      account.totalEquity,
      Math.max(0, openOrders - 1),
      Math.min(realizedPnlToday, equityChangeToday),
      openNotional,
    );
  } catch (error) {
    await updateExecutionOrder(persisted.id, { status: "blocked_risk_limits" });
    throw error;
  }
  try {
    const signalId = await persistSignal(plan.signal, plan.context.snapshotId);
    await recordExecutionEvent(persisted.id, "submission_prepared", jsonObject({ ...request, signalId }));
  } catch (error) {
    await updateExecutionOrder(persisted.id, { status: "blocked_persistence" });
    throw error;
  }

  let confirmation: Awaited<ReturnType<typeof prepareOrderConfirmation>> | undefined;
  try {
    confirmation = await prepareOrderConfirmation(orderLinkId);
    const acknowledgement = await bybitPrivatePost<{ orderId: string; orderLinkId: string }>("/v5/order/create", request);
    await updateExecutionOrder(persisted.id, {
      bybitOrderId: acknowledgement.orderId,
      status: "accepted",
      response: jsonObject({ acknowledgement }),
    });
    await recordExecutionEvent(persisted.id, "rest_acknowledged", jsonObject(acknowledgement));
    let event = await confirmation.wait();
    let confirmationSource = "websocket";
    if (!event) {
      confirmationSource = "rest_reconciliation";
      event = await reconcileByRest(orderLinkId);
    }
    if (event) {
      await updateExecutionOrder(persisted.id, {
        bybitOrderId: event.orderId ?? acknowledgement.orderId,
        status: event.orderStatus ?? "accepted",
        response: jsonObject({ acknowledgement, orderEvent: event }),
      });
      await recordExecutionEvent(persisted.id, "order_confirmed", jsonObject({ confirmationSource, ...event }));
    } else {
      await updateExecutionOrder(persisted.id, { status: "confirmation_pending" });
      await recordExecutionEvent(persisted.id, "confirmation_pending", jsonObject({ orderLinkId }));
    }
    const current = await findExecutionOrder(idempotencyKey);
    return {
      idempotentReplay: false,
      confirmationSource: event ? confirmationSource : "pending_manual_reconciliation",
      order: serialize(current ?? persisted),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown execution error";
    const definiteRejection = isDefiniteBybitRejection(error);
    const status = definiteRejection ? "rejected" : confirmation ? "submission_unknown" : "blocked_before_submit";
    const response = jsonObject({
      error: message,
      ...(error instanceof BybitError ? { bybitCode: error.code, retryable: error.retryable } : {}),
    });
    await updateExecutionOrder(persisted.id, { status, response });
    await recordExecutionEvent(persisted.id, status, response);
    const suffix = definiteRejection
      ? "Bybit definitively rejected the order; no portfolio allocation was reserved"
      : "the same idempotency key will not be submitted again until reconciled";
    throw new HttpError(definiteRejection ? 422 : 502, `${message}; ${suffix}`);
  } finally {
    confirmation?.close();
  }
}

export async function getTestnetOrders(limit = 100) {
  return (await listExecutionOrders(limit)).map(serialize);
}
