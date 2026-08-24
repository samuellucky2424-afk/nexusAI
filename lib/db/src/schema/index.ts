import {
  bigserial,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export type JsonObject = Record<string, unknown>;

export const robotConfigsTable = pgTable("robot_configs", {
  id: integer("id").primaryKey().default(1),
  version: integer("version").notNull().default(1),
  config: jsonb("config").$type<JsonObject>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const signalRecordsTable = pgTable("signal_records", {
  id: varchar("id", { length: 64 }).primaryKey(),
  symbol: varchar("symbol", { length: 24 }).notNull(),
  timeframe: varchar("timeframe", { length: 8 }).notNull(),
  signalType: varchar("signal_type", { length: 16 }).notNull(),
  confidence: numeric("confidence", { precision: 6, scale: 2 }).notNull(),
  entryPrice: numeric("entry_price", { precision: 30, scale: 12 }).notNull(),
  outcome: varchar("outcome", { length: 16 }).notNull().default("pending"),
  pnl: numeric("pnl", { precision: 30, scale: 12 }),
  snapshotId: varchar("snapshot_id", { length: 160 }).notNull(),
  payload: jsonb("payload").$type<JsonObject>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("signal_records_symbol_created_idx").on(table.symbol, table.createdAt),
  index("signal_records_outcome_idx").on(table.outcome),
]);

export const paperOrdersTable = pgTable("paper_orders", {
  id: varchar("id", { length: 64 }).primaryKey(),
  clientOrderId: varchar("client_order_id", { length: 64 }).notNull(),
  signalId: varchar("signal_id", { length: 64 }),
  symbol: varchar("symbol", { length: 24 }).notNull(),
  side: varchar("side", { length: 8 }).notNull(),
  quantity: numeric("quantity", { precision: 30, scale: 12 }).notNull(),
  entryPrice: numeric("entry_price", { precision: 30, scale: 12 }).notNull(),
  stopLoss: numeric("stop_loss", { precision: 30, scale: 12 }),
  takeProfit: numeric("take_profit", { precision: 30, scale: 12 }),
  status: varchar("status", { length: 24 }).notNull(),
  realizedPnl: numeric("realized_pnl", { precision: 30, scale: 12 }),
  payload: jsonb("payload").$type<JsonObject>().notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("paper_orders_client_order_unique").on(table.clientOrderId),
  index("paper_orders_status_idx").on(table.status),
]);

export const executionOrdersTable = pgTable("execution_orders", {
  id: varchar("id", { length: 64 }).primaryKey(),
  idempotencyKey: varchar("idempotency_key", { length: 80 }).notNull(),
  bybitOrderId: varchar("bybit_order_id", { length: 80 }),
  clientOrderId: varchar("client_order_id", { length: 64 }).notNull(),
  environment: varchar("environment", { length: 16 }).notNull(),
  symbol: varchar("symbol", { length: 24 }).notNull(),
  side: varchar("side", { length: 8 }).notNull(),
  quantity: numeric("quantity", { precision: 30, scale: 12 }).notNull(),
  estimatedNotional: numeric("estimated_notional", { precision: 30, scale: 12 }).notNull(),
  status: varchar("status", { length: 32 }).notNull(),
  realizedPnl: numeric("realized_pnl", { precision: 30, scale: 12 }),
  request: jsonb("request").$type<JsonObject>().notNull(),
  response: jsonb("response").$type<JsonObject>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("execution_orders_idempotency_unique").on(table.idempotencyKey),
  uniqueIndex("execution_orders_client_order_unique").on(table.clientOrderId),
  index("execution_orders_status_idx").on(table.status),
]);

export const executionEventsTable = pgTable("execution_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  correlationId: varchar("correlation_id", { length: 80 }).notNull(),
  eventType: varchar("event_type", { length: 48 }).notNull(),
  environment: varchar("environment", { length: 16 }).notNull(),
  payload: jsonb("payload").$type<JsonObject>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("execution_events_correlation_idx").on(table.correlationId, table.createdAt),
]);

export const dailyRiskStatesTable = pgTable("daily_risk_states", {
  id: varchar("id", { length: 40 }).primaryKey(),
  environment: varchar("environment", { length: 16 }).notNull(),
  day: varchar("day", { length: 10 }).notNull(),
  startingEquity: numeric("starting_equity", { precision: 30, scale: 12 }).notNull(),
  lastEquity: numeric("last_equity", { precision: 30, scale: 12 }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("daily_risk_states_environment_day_unique").on(table.environment, table.day),
]);

export type RobotConfigRow = typeof robotConfigsTable.$inferSelect;
export type SignalRecordRow = typeof signalRecordsTable.$inferSelect;
export type PaperOrderRow = typeof paperOrdersTable.$inferSelect;
export type ExecutionOrderRow = typeof executionOrdersTable.$inferSelect;
export type ExecutionEventRow = typeof executionEventsTable.$inferSelect;
export type DailyRiskStateRow = typeof dailyRiskStatesTable.$inferSelect;
