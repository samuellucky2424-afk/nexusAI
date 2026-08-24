CREATE TABLE "daily_risk_states" (
	"id" varchar(40) PRIMARY KEY NOT NULL,
	"environment" varchar(16) NOT NULL,
	"day" varchar(10) NOT NULL,
	"starting_equity" numeric(30, 12) NOT NULL,
	"last_equity" numeric(30, 12) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "execution_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"correlation_id" varchar(80) NOT NULL,
	"event_type" varchar(48) NOT NULL,
	"environment" varchar(16) NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "execution_orders" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"idempotency_key" varchar(80) NOT NULL,
	"bybit_order_id" varchar(80),
	"client_order_id" varchar(64) NOT NULL,
	"environment" varchar(16) NOT NULL,
	"symbol" varchar(24) NOT NULL,
	"side" varchar(8) NOT NULL,
	"quantity" numeric(30, 12) NOT NULL,
	"status" varchar(32) NOT NULL,
	"realized_pnl" numeric(30, 12),
	"request" jsonb NOT NULL,
	"response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "paper_orders" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"client_order_id" varchar(64) NOT NULL,
	"signal_id" varchar(64),
	"symbol" varchar(24) NOT NULL,
	"side" varchar(8) NOT NULL,
	"quantity" numeric(30, 12) NOT NULL,
	"entry_price" numeric(30, 12) NOT NULL,
	"stop_loss" numeric(30, 12),
	"take_profit" numeric(30, 12),
	"status" varchar(24) NOT NULL,
	"realized_pnl" numeric(30, 12),
	"payload" jsonb NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "robot_configs" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"config" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "signal_records" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"symbol" varchar(24) NOT NULL,
	"timeframe" varchar(8) NOT NULL,
	"signal_type" varchar(16) NOT NULL,
	"confidence" numeric(6, 2) NOT NULL,
	"entry_price" numeric(30, 12) NOT NULL,
	"outcome" varchar(16) DEFAULT 'pending' NOT NULL,
	"pnl" numeric(30, 12),
	"snapshot_id" varchar(160) NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "daily_risk_states_environment_day_unique" ON "daily_risk_states" USING btree ("environment","day");--> statement-breakpoint
CREATE INDEX "execution_events_correlation_idx" ON "execution_events" USING btree ("correlation_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "execution_orders_idempotency_unique" ON "execution_orders" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "execution_orders_client_order_unique" ON "execution_orders" USING btree ("client_order_id");--> statement-breakpoint
CREATE INDEX "execution_orders_status_idx" ON "execution_orders" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "paper_orders_client_order_unique" ON "paper_orders" USING btree ("client_order_id");--> statement-breakpoint
CREATE INDEX "paper_orders_status_idx" ON "paper_orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "signal_records_symbol_created_idx" ON "signal_records" USING btree ("symbol","created_at");--> statement-breakpoint
CREATE INDEX "signal_records_outcome_idx" ON "signal_records" USING btree ("outcome");