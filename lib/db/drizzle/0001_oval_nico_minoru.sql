ALTER TABLE "execution_orders" ADD COLUMN "estimated_notional" numeric(30, 12) DEFAULT 0 NOT NULL;
ALTER TABLE "execution_orders" ALTER COLUMN "estimated_notional" DROP DEFAULT;
