# Nexus trading safety runbook

This service produces experimental, rule-based crypto signals. A score is not a calibrated probability and no backtest guarantees future profitability. The default configuration is execution-disabled with the kill switch enabled.

## Start safely

1. Copy `.env.example` to your local environment and replace every placeholder. Never put Bybit credentials in the browser.
2. Run `corepack pnpm install --frozen-lockfile`.
3. Apply PostgreSQL migrations with `corepack pnpm --filter @workspace/db run migrate`.
4. Start the API and confirm both `/api/healthz` and `/api/readyz` succeed.
5. In Configuration, store only `NEXUS_API_KEY` in the session-key field. It is kept in `sessionStorage` and is cleared when the browser session ends.

## Promotion sequence

Use this order and review recorded orders, slippage, fees, drawdown, and data freshness at each stage:

1. Execution disabled: run signals and walk-forward tests.
2. Paper mode: keep the kill switch enabled while saving limits, then disable it deliberately. Paper fills use bid/ask, configured slippage and fees, exchange increments, next-price exits, and conservative stop-first handling when both levels occur in one candle.
3. Bybit testnet: use testnet-only API credentials, `BYBIT_ENV=testnet`, and `ALLOW_TESTNET_EXECUTION=true`. The service authenticates a private testnet WebSocket before sending one non-retried REST order and reconciles the asynchronous acknowledgement.

There is no private mainnet base URL or live-order mode in this codebase. A filled spot entry remains counted against portfolio/open-trade limits until its lifecycle is reconciled; this is deliberately conservative.

## Mandatory order gates

Every paper or testnet request requires an administrative API key, an idempotency key, an actionable unexpired signal, fresh closed-candle data, valid stop/target direction, exchange tick/quantity precision, minimum order constraints, balance, daily-loss headroom, open-trade headroom, portfolio-allocation headroom, the correct execution mode, and a disabled kill switch.

`autoTrading` records authorization for a separately deployed scheduler. This repository does not start a background autonomous-order loop; dashboard orders require an explicit click and are fully revalidated.

## Verification

Run:

```text
corepack pnpm run typecheck
corepack pnpm --filter @workspace/api-server test
corepack pnpm run build
corepack pnpm audit --prod
```

Do not promote if any command fails, readiness cannot reach PostgreSQL, market data is stale, or testnet order reconciliation remains unknown.
