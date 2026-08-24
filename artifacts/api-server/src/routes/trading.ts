import { Router, type IRouter } from "express";

import { runBacktest, runWalkForwardEvaluation } from "../lib/backtest.js";
import { getAutoScannerStatus } from "../lib/autoScanner.js";
import { fetchKlines } from "../lib/bybitClient.js";
import { closePaperPosition, getPaperOrders, placePaperOrder } from "../lib/paperTrading.js";
import { listSignalHistory, persistConfig, persistSignal } from "../lib/persistence.js";
import { getTestnetOrders, placeTestnetOrder } from "../lib/testnetExecution.js";
import {
  buildEntryTiming,
  buildFibonacciLevels,
  buildIndicators,
  buildMarketData,
  buildMarketStructure,
  buildRiskAssessment,
  buildSignal,
  buildSupportResistance,
  buildTrendAnalysis,
  buildWatchlist,
  getConfig,
  replaceConfig,
  runFullPipeline,
} from "../lib/tradingEngine.js";
import {
  BacktestBodySchema,
  HistoryQuerySchema,
  MarketQuerySchema,
  OrderIdParamsSchema,
  OrderRequestSchema,
  PaperOrderQuerySchema,
  PipelineBodySchema,
  RiskQuerySchema,
  RobotConfigSchema,
} from "../lib/validation.js";
import { asyncRoute } from "../middlewares/errors.js";
import { rateLimit, requireApiKey } from "../middlewares/security.js";

const router: IRouter = Router();
const analysisLimit = rateLimit({ windowMs: 60_000, maximum: 60, namespace: "analysis" });
const writeLimit = rateLimit({ windowMs: 60_000, maximum: 10, namespace: "write" });

router.get("/market-data", analysisLimit, asyncRoute(async (req, res) => {
  const query = MarketQuerySchema.parse(req.query);
  res.json(await buildMarketData(query.symbol, query.timeframe));
}));

router.get("/indicators", analysisLimit, asyncRoute(async (req, res) => {
  const query = MarketQuerySchema.parse(req.query);
  res.json(await buildIndicators(query.symbol, query.timeframe));
}));

router.get("/analysis/trend", analysisLimit, asyncRoute(async (req, res) => {
  const query = MarketQuerySchema.parse(req.query);
  res.json(await buildTrendAnalysis(query.symbol, query.timeframe));
}));

router.get("/analysis/structure", analysisLimit, asyncRoute(async (req, res) => {
  const query = MarketQuerySchema.parse(req.query);
  res.json(await buildMarketStructure(query.symbol, query.timeframe));
}));

router.get("/analysis/support-resistance", analysisLimit, asyncRoute(async (req, res) => {
  const query = MarketQuerySchema.parse(req.query);
  res.json(await buildSupportResistance(query.symbol, query.timeframe));
}));

router.get("/analysis/fibonacci", analysisLimit, asyncRoute(async (req, res) => {
  const query = MarketQuerySchema.parse(req.query);
  res.json(await buildFibonacciLevels(query.symbol, query.timeframe));
}));

router.get("/analysis/entry-timing", analysisLimit, asyncRoute(async (req, res) => {
  const query = MarketQuerySchema.parse(req.query);
  res.json(await buildEntryTiming(query.symbol, query.timeframe));
}));

router.get("/risk", analysisLimit, asyncRoute(async (req, res) => {
  const query = RiskQuerySchema.parse(req.query);
  res.json(await buildRiskAssessment(query.symbol, query.accountBalance ?? getConfig().accountBalance, query.timeframe));
}));

router.get("/signals", analysisLimit, asyncRoute(async (req, res) => {
  const query = MarketQuerySchema.parse(req.query);
  res.json(await buildSignal(query.symbol, query.timeframe));
}));

router.get("/signals/history", analysisLimit, asyncRoute(async (req, res) => {
  const query = HistoryQuerySchema.parse(req.query);
  res.json(await listSignalHistory(query.symbol, query.limit));
}));

router.post("/pipeline/run", writeLimit, requireApiKey, asyncRoute(async (req, res) => {
  const body = PipelineBodySchema.parse(req.body);
  const result = await runFullPipeline(body.symbol, body.timeframe, body.accountBalance ?? getConfig().accountBalance);
  const signalRecordId = await persistSignal(result.signal, result.marketData.snapshotId);
  res.json({ ...result, signalRecordId });
}));

router.post("/backtests", writeLimit, requireApiKey, asyncRoute(async (req, res) => {
  const body = BacktestBodySchema.parse(req.body);
  const candles = await fetchKlines(body.symbol, body.timeframe, body.candleCount);
  const config = getConfig();
  const backtest = runBacktest(body.symbol, body.timeframe, candles, config, {
    initialBalance: body.initialBalance,
    maximumHoldingBars: body.maximumHoldingBars,
  });
  const walkForward = runWalkForwardEvaluation(body.symbol, body.timeframe, candles, config, body.walkForwardFolds);
  res.json({ backtest, walkForward });
}));

router.get("/config", (_req, res) => {
  res.json(getConfig());
});

router.get("/automation/status", (_req, res) => {
  res.json(getAutoScannerStatus());
});

router.put("/config", writeLimit, requireApiKey, asyncRoute(async (req, res) => {
  const nextConfig = RobotConfigSchema.parse(req.body);
  await persistConfig(nextConfig);
  res.json(replaceConfig(nextConfig));
}));

router.get("/watchlist", analysisLimit, asyncRoute(async (_req, res) => {
  res.json(await buildWatchlist());
}));

router.post("/orders/paper", writeLimit, requireApiKey, asyncRoute(async (req, res) => {
  const body = OrderRequestSchema.parse(req.body);
  res.status(201).json(await placePaperOrder(body.symbol, body.timeframe, body.idempotencyKey));
}));

router.get("/orders/paper", requireApiKey, asyncRoute(async (req, res) => {
  const query = PaperOrderQuerySchema.parse(req.query);
  res.json(await getPaperOrders(query.status, query.limit));
}));

router.post("/orders/paper/:id/close", writeLimit, requireApiKey, asyncRoute(async (req, res) => {
  const params = OrderIdParamsSchema.parse(req.params);
  res.json(await closePaperPosition(params.id));
}));

router.post("/orders/testnet", writeLimit, requireApiKey, asyncRoute(async (req, res) => {
  const body = OrderRequestSchema.parse(req.body);
  res.status(202).json(await placeTestnetOrder(body.symbol, body.timeframe, body.idempotencyKey));
}));

router.get("/orders/testnet", requireApiKey, asyncRoute(async (req, res) => {
  const query = PaperOrderQuerySchema.pick({ limit: true }).parse(req.query);
  res.json(await getTestnetOrders(query.limit));
}));

export default router;
