import { randomUUID } from "node:crypto";

import {
  db,
  dailyRiskStatesTable,
  executionEventsTable,
  executionOrdersTable,
  paperOrdersTable,
  robotConfigsTable,
  signalRecordsTable,
  type ExecutionOrderRow,
  type JsonObject,
  type PaperOrderRow,
} from "@workspace/db";
import { and, desc, eq, gte, sql } from "drizzle-orm";

import type { AnalysisSignal, RobotConfig } from "./types.js";

const json = (value: unknown): JsonObject => value as JsonObject;

export async function loadOrCreateConfig(defaultConfig: RobotConfig): Promise<RobotConfig> {
  const rows = await db.select().from(robotConfigsTable).where(eq(robotConfigsTable.id, 1)).limit(1);
  if (rows[0]) {
    return {
      ...structuredClone(defaultConfig),
      ...(rows[0].config as Partial<RobotConfig>),
    };
  }
  await db.insert(robotConfigsTable).values({ id: 1, version: 1, config: json(defaultConfig) });
  return structuredClone(defaultConfig);
}

export async function persistConfig(config: RobotConfig): Promise<RobotConfig> {
  await db.insert(robotConfigsTable)
    .values({ id: 1, version: 1, config: json(config), updatedAt: new Date() })
    .onConflictDoUpdate({
      target: robotConfigsTable.id,
      set: {
        config: json(config),
        version: sql`${robotConfigsTable.version} + 1`,
        updatedAt: new Date(),
      },
    });
  return structuredClone(config);
}

export async function persistSignal(signal: AnalysisSignal, snapshotId: string): Promise<string> {
  const id = randomUUID();
  await db.insert(signalRecordsTable).values({
    id,
    symbol: signal.symbol,
    timeframe: signal.timeframe,
    signalType: signal.signalType,
    confidence: String(signal.confidence),
    entryPrice: String(signal.entryPrice),
    outcome: "pending",
    snapshotId,
    payload: json(signal),
    createdAt: new Date(signal.generatedAt),
    updatedAt: new Date(signal.generatedAt),
  });
  return id;
}

export async function listSignalHistory(symbol: string, limit: number) {
  const rows = await db.select()
    .from(signalRecordsTable)
    .where(eq(signalRecordsTable.symbol, symbol))
    .orderBy(desc(signalRecordsTable.createdAt))
    .limit(limit);
  return rows.map((row) => ({
    id: row.id,
    symbol: row.symbol,
    timeframe: row.timeframe,
    signalType: row.signalType,
    confidence: Number(row.confidence),
    entryPrice: Number(row.entryPrice),
    outcome: row.outcome,
    pnl: row.pnl == null ? null : Number(row.pnl),
    createdAt: row.createdAt.toISOString(),
    snapshotId: row.snapshotId,
    payload: row.payload,
  }));
}

export async function updateSignalOutcome(
  id: string,
  outcome: "win" | "loss" | "expired" | "cancelled",
  pnl: string | null,
): Promise<void> {
  await db.update(signalRecordsTable).set({ outcome, pnl, updatedAt: new Date() })
    .where(eq(signalRecordsTable.id, id));
}

export interface NewPaperOrder {
  clientOrderId: string;
  signalId?: string;
  symbol: string;
  side: "Buy" | "Sell";
  quantity: string;
  entryPrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
  payload: JsonObject;
}

export async function findPaperOrderByClientId(clientOrderId: string): Promise<PaperOrderRow | undefined> {
  const rows = await db.select().from(paperOrdersTable)
    .where(eq(paperOrdersTable.clientOrderId, clientOrderId)).limit(1);
  return rows[0];
}

export async function findPaperOrderById(id: string): Promise<PaperOrderRow | undefined> {
  const rows = await db.select().from(paperOrdersTable)
    .where(eq(paperOrdersTable.id, id)).limit(1);
  return rows[0];
}

export async function createPaperOrder(order: NewPaperOrder): Promise<{ order: PaperOrderRow; created: boolean }> {
  const id = randomUUID();
  const rows = await db.insert(paperOrdersTable).values({
    id,
    clientOrderId: order.clientOrderId,
    signalId: order.signalId,
    symbol: order.symbol,
    side: order.side,
    quantity: order.quantity,
    entryPrice: order.entryPrice,
    stopLoss: order.stopLoss,
    takeProfit: order.takeProfit,
    status: "open",
    payload: order.payload,
  }).onConflictDoNothing({ target: paperOrdersTable.clientOrderId }).returning();
  if (rows[0]) return { order: rows[0], created: true };
  const existing = await findPaperOrderByClientId(order.clientOrderId);
  if (!existing) throw new Error("Paper order idempotency conflict could not be reconciled");
  return { order: existing, created: false };
}

export async function attachPaperSignal(id: string, signalId: string): Promise<void> {
  await db.update(paperOrdersTable).set({ signalId, updatedAt: new Date() })
    .where(and(eq(paperOrdersTable.id, id), sql`${paperOrdersTable.signalId} is null`));
}

export async function listPaperOrders(status?: string, limit = 100): Promise<PaperOrderRow[]> {
  const query = db.select().from(paperOrdersTable);
  return status
    ? query.where(eq(paperOrdersTable.status, status)).orderBy(desc(paperOrdersTable.openedAt)).limit(limit)
    : query.orderBy(desc(paperOrdersTable.openedAt)).limit(limit);
}

export async function closePaperOrder(id: string, exitPrice: string, pnl: string): Promise<boolean> {
  const current = await db.select().from(paperOrdersTable).where(eq(paperOrdersTable.id, id)).limit(1);
  if (!current[0]) throw new RangeError("Paper order not found");
  const rows = await db.update(paperOrdersTable).set({
    status: "closed",
    realizedPnl: pnl,
    closedAt: new Date(),
    updatedAt: new Date(),
    payload: json({ ...current[0].payload, exitPrice }),
  }).where(and(eq(paperOrdersTable.id, id), eq(paperOrdersTable.status, "open"))).returning({ id: paperOrdersTable.id });
  return rows.length > 0;
}

export async function countOpenPaperOrders(): Promise<number> {
  const rows = await db.select({ count: sql<number>`count(*)::int` })
    .from(paperOrdersTable)
    .where(eq(paperOrdersTable.status, "open"));
  return Number(rows[0]?.count ?? 0);
}

export async function getOpenPaperNotional(): Promise<number> {
  const rows = await db.select({
    notional: sql<string>`coalesce(sum(${paperOrdersTable.quantity} * ${paperOrdersTable.entryPrice}), 0)`,
  }).from(paperOrdersTable).where(eq(paperOrdersTable.status, "open"));
  return Number(rows[0]?.notional ?? 0);
}

export async function cancelPaperOrder(id: string): Promise<void> {
  await db.update(paperOrdersTable).set({ status: "cancelled", closedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(paperOrdersTable.id, id), eq(paperOrdersTable.status, "open")));
}

export async function getTodayPaperRealizedPnl(): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const rows = await db.select({
    pnl: sql<string>`coalesce(sum(${paperOrdersTable.realizedPnl}), 0)`,
  }).from(paperOrdersTable).where(and(
    gte(paperOrdersTable.updatedAt, start),
    eq(paperOrdersTable.status, "closed"),
  ));
  return Number(rows[0]?.pnl ?? 0);
}

export async function findExecutionOrder(idempotencyKey: string): Promise<ExecutionOrderRow | undefined> {
  const rows = await db.select().from(executionOrdersTable)
    .where(eq(executionOrdersTable.idempotencyKey, idempotencyKey)).limit(1);
  return rows[0];
}

export async function createExecutionOrder(input: {
  idempotencyKey: string;
  clientOrderId: string;
  symbol: string;
  side: string;
  quantity: string;
  estimatedNotional: string;
  request: JsonObject;
}): Promise<{ order: ExecutionOrderRow; created: boolean }> {
  const rows = await db.insert(executionOrdersTable).values({
    id: randomUUID(),
    idempotencyKey: input.idempotencyKey,
    clientOrderId: input.clientOrderId,
    environment: "testnet",
    symbol: input.symbol,
    side: input.side,
    quantity: input.quantity,
    estimatedNotional: input.estimatedNotional,
    status: "pending_submit",
    request: input.request,
  }).onConflictDoNothing({ target: executionOrdersTable.idempotencyKey }).returning();
  if (rows[0]) return { order: rows[0], created: true };
  const existing = await findExecutionOrder(input.idempotencyKey);
  if (!existing) throw new Error("Execution idempotency conflict could not be reconciled");
  return { order: existing, created: false };
}

export async function updateExecutionOrder(
  id: string,
  values: { bybitOrderId?: string; status?: string; response?: JsonObject; realizedPnl?: string },
): Promise<void> {
  await db.update(executionOrdersTable).set({ ...values, updatedAt: new Date() })
    .where(eq(executionOrdersTable.id, id));
}

/**
 * Version 0.1.1 stored every post-confirmation failure as submission_unknown,
 * including explicit non-zero Bybit responses. Those responses prove that the
 * exchange rejected the request and must not reserve portfolio allocation.
 */
export async function releaseLegacyDefiniteRejections(): Promise<number> {
  const released = await db.update(executionOrdersTable).set({
    status: "rejected",
    updatedAt: new Date(),
  }).where(and(
    eq(executionOrdersTable.environment, "testnet"),
    eq(executionOrdersTable.status, "submission_unknown"),
    sql`${executionOrdersTable.bybitOrderId} is null`,
    sql`${executionOrdersTable.response} ->> 'error' like 'Bybit rejected the request:%'`,
  )).returning({ id: executionOrdersTable.id });

  if (released.length > 0) {
    await db.insert(executionEventsTable).values(released.map(({ id }) => ({
      correlationId: id,
      eventType: "legacy_rejection_reclassified",
      environment: "testnet",
      payload: json({ previousStatus: "submission_unknown", status: "rejected" }),
    })));
  }
  return released.length;
}

export async function recordExecutionEvent(
  correlationId: string,
  eventType: string,
  payload: JsonObject,
): Promise<void> {
  await db.insert(executionEventsTable).values({
    correlationId,
    eventType,
    environment: "testnet",
    payload,
  });
}

export async function countOpenExecutionOrders(): Promise<number> {
  const rows = await db.select({ count: sql<number>`count(*)::int` })
    .from(executionOrdersTable)
    .where(and(
      eq(executionOrdersTable.environment, "testnet"),
      sql`${executionOrdersTable.status} in ('pending_submit', 'accepted', 'confirmation_pending', 'submission_unknown', 'New', 'PartiallyFilled', 'Filled')`,
    ));
  return Number(rows[0]?.count ?? 0);
}

export async function getOpenExecutionNotional(): Promise<number> {
  const rows = await db.select({
    notional: sql<string>`coalesce(sum(${executionOrdersTable.estimatedNotional}), 0)`,
  }).from(executionOrdersTable).where(and(
    eq(executionOrdersTable.environment, "testnet"),
    sql`${executionOrdersTable.status} in ('pending_submit', 'accepted', 'confirmation_pending', 'submission_unknown', 'New', 'PartiallyFilled', 'Filled')`,
  ));
  return Number(rows[0]?.notional ?? 0);
}

export async function listExecutionOrders(limit = 100): Promise<ExecutionOrderRow[]> {
  return db.select().from(executionOrdersTable)
    .orderBy(desc(executionOrdersTable.createdAt))
    .limit(limit);
}

export async function getTodayRealizedPnl(): Promise<number> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const rows = await db.select({
    pnl: sql<string>`coalesce(sum(${executionOrdersTable.realizedPnl}), 0)`,
  }).from(executionOrdersTable).where(gte(executionOrdersTable.updatedAt, start));
  return Number(rows[0]?.pnl ?? 0);
}

export async function recordAndGetDailyEquityChange(currentEquity: number): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  const id = `testnet:${day}`;
  await db.insert(dailyRiskStatesTable).values({
    id,
    environment: "testnet",
    day,
    startingEquity: String(currentEquity),
    lastEquity: String(currentEquity),
  }).onConflictDoNothing({ target: dailyRiskStatesTable.id });
  await db.update(dailyRiskStatesTable).set({
    lastEquity: String(currentEquity),
    updatedAt: new Date(),
  }).where(eq(dailyRiskStatesTable.id, id));
  const rows = await db.select().from(dailyRiskStatesTable)
    .where(eq(dailyRiskStatesTable.id, id)).limit(1);
  const state = rows[0];
  if (!state) throw new Error("Daily risk state could not be loaded");
  return currentEquity - Number(state.startingEquity);
}

export async function databaseHealthCheck(): Promise<void> {
  await db.execute(sql`select 1`);
}
