import { Router, type IRouter } from "express";
import {
  GetMarketDataResponse,
  GetIndicatorsResponse,
  GetTrendAnalysisResponse,
  GetMarketStructureResponse,
  GetSupportResistanceResponse,
  GetFibonacciLevelsResponse,
  GetEntryTimingResponse,
  GetRiskAssessmentResponse,
  GetSignalsResponse,
  GetSignalHistoryResponse,
  RunPipelineBody,
  RunPipelineResponse,
  GetConfigResponse,
  UpdateConfigBody,
  GetWatchlistResponse,
} from "@workspace/api-zod";
import {
  buildMarketData,
  buildIndicators,
  buildTrendAnalysis,
  buildMarketStructure,
  buildSupportResistance,
  buildFibonacciLevels,
  buildEntryTiming,
  buildRiskAssessment,
  buildSignal,
  buildWatchlist,
  runFullPipeline,
  getConfig,
  updateConfig,
} from "../lib/tradingEngine.js";

const router: IRouter = Router();

router.get("/market-data", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  const data = GetMarketDataResponse.parse(buildMarketData(symbol, timeframe));
  res.json(data);
});

router.get("/indicators", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  const data = GetIndicatorsResponse.parse(buildIndicators(symbol, timeframe));
  res.json(data);
});

router.get("/analysis/trend", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  const data = GetTrendAnalysisResponse.parse(buildTrendAnalysis(symbol, timeframe));
  res.json(data);
});

router.get("/analysis/structure", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  const data = GetMarketStructureResponse.parse(buildMarketStructure(symbol, timeframe));
  res.json(data);
});

router.get("/analysis/support-resistance", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  const data = GetSupportResistanceResponse.parse(buildSupportResistance(symbol, timeframe));
  res.json(data);
});

router.get("/analysis/fibonacci", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  const data = GetFibonacciLevelsResponse.parse(buildFibonacciLevels(symbol, timeframe));
  res.json(data);
});

router.get("/analysis/entry-timing", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  const data = GetEntryTimingResponse.parse(buildEntryTiming(symbol, timeframe));
  res.json(data);
});

router.get("/risk", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const accountBalance = req.query.accountBalance ? parseFloat(String(req.query.accountBalance)) : 10000;
  const data = GetRiskAssessmentResponse.parse(buildRiskAssessment(symbol, accountBalance));
  res.json(data);
});

router.get("/signals", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  const data = GetSignalsResponse.parse(buildSignal(symbol, timeframe));
  res.json(data);
});

router.get("/signals/history", (req, res) => {
  const symbol = String(req.query.symbol || "BTC/USD");
  const limit = req.query.limit ? parseInt(String(req.query.limit)) : 20;
  const outcomes: ("win" | "loss" | "pending" | "expired")[] = ["win", "loss", "pending", "expired"];
  const types: ("buy" | "sell" | "hold" | "no_signal")[] = ["buy", "sell", "hold"];
  const history = Array.from({ length: Math.min(limit, 20) }, (_, i) => {
    const outcome = outcomes[i % outcomes.length];
    const sigType = types[i % 3];
    const price = 67500 + (Math.sin(i * 1.3) * 2000);
    const pnl = outcome === "win" ? parseFloat((Math.random() * 800 + 100).toFixed(2))
      : outcome === "loss" ? parseFloat((-Math.random() * 400 - 50).toFixed(2))
      : 0;
    return {
      id: `sig-${Date.now() - i * 3600000}`,
      symbol,
      timeframe: "1h",
      signalType: sigType,
      confidence: Math.floor(55 + Math.random() * 40),
      entryPrice: parseFloat(price.toFixed(2)),
      outcome,
      pnl,
      createdAt: new Date(Date.now() - i * 4 * 3600000).toISOString(),
    };
  });
  const data = GetSignalHistoryResponse.parse(history);
  res.json(data);
});

router.post("/pipeline/run", (req, res) => {
  const body = RunPipelineBody.parse(req.body);
  const result = runFullPipeline(body.symbol, body.timeframe || "1h", body.accountBalance || 10000);
  const data = RunPipelineResponse.parse(result);
  res.json(data);
});

router.get("/config", (_req, res) => {
  const data = GetConfigResponse.parse(getConfig());
  res.json(data);
});

router.put("/config", (req, res) => {
  const body = UpdateConfigBody.parse(req.body);
  const data = GetConfigResponse.parse(updateConfig(body));
  res.json(data);
});

router.get("/watchlist", (_req, res) => {
  const data = GetWatchlistResponse.parse(buildWatchlist());
  res.json(data);
});

export default router;
