import { Router, type IRouter, type Request, type Response } from "express";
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

function wrap(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response) => {
    fn(req, res).catch(err => {
      console.error(err);
      res.status(500).json({ error: String(err?.message ?? err) });
    });
  };
}

router.get("/market-data", wrap(async (req, res) => {
  const symbol    = String(req.query.symbol    || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  res.json(GetMarketDataResponse.parse(await buildMarketData(symbol, timeframe)));
}));

router.get("/indicators", wrap(async (req, res) => {
  const symbol    = String(req.query.symbol    || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  res.json(GetIndicatorsResponse.parse(await buildIndicators(symbol, timeframe)));
}));

router.get("/analysis/trend", wrap(async (req, res) => {
  const symbol    = String(req.query.symbol    || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  res.json(GetTrendAnalysisResponse.parse(await buildTrendAnalysis(symbol, timeframe)));
}));

router.get("/analysis/structure", wrap(async (req, res) => {
  const symbol    = String(req.query.symbol    || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  res.json(GetMarketStructureResponse.parse(await buildMarketStructure(symbol, timeframe)));
}));

router.get("/analysis/support-resistance", wrap(async (req, res) => {
  const symbol    = String(req.query.symbol    || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  res.json(GetSupportResistanceResponse.parse(await buildSupportResistance(symbol, timeframe)));
}));

router.get("/analysis/fibonacci", wrap(async (req, res) => {
  const symbol    = String(req.query.symbol    || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  res.json(GetFibonacciLevelsResponse.parse(await buildFibonacciLevels(symbol, timeframe)));
}));

router.get("/analysis/entry-timing", wrap(async (req, res) => {
  const symbol    = String(req.query.symbol    || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  res.json(GetEntryTimingResponse.parse(await buildEntryTiming(symbol, timeframe)));
}));

router.get("/risk", wrap(async (req, res) => {
  const symbol         = String(req.query.symbol || "BTC/USD");
  const accountBalance = req.query.accountBalance ? parseFloat(String(req.query.accountBalance)) : 10000;
  res.json(GetRiskAssessmentResponse.parse(await buildRiskAssessment(symbol, accountBalance)));
}));

router.get("/signals", wrap(async (req, res) => {
  const symbol    = String(req.query.symbol    || "BTC/USD");
  const timeframe = String(req.query.timeframe || "1h");
  res.json(GetSignalsResponse.parse(await buildSignal(symbol, timeframe)));
}));

router.get("/signals/history", wrap(async (req, res) => {
  const symbol  = String(req.query.symbol || "BTC/USD");
  const limit   = req.query.limit ? parseInt(String(req.query.limit)) : 20;
  const outcomes: ("win" | "loss" | "pending" | "expired")[] = ["win", "loss", "pending", "expired"];
  const types:    ("buy" | "sell" | "hold")[] = ["buy", "sell", "hold"];
  const candles = await buildMarketData(symbol);
  const basePrice = candles.price;

  const history = Array.from({ length: Math.min(limit, 20) }, (_, i) => {
    const outcome  = outcomes[i % outcomes.length];
    const sigType  = types[i % 3];
    const priceDrift = basePrice * (1 + (Math.sin(i * 1.3) * 0.05));
    const pnl = outcome === "win"  ? parseFloat((Math.random() * 800 + 100).toFixed(2))
              : outcome === "loss" ? parseFloat((-Math.random() * 400 - 50).toFixed(2))
              : 0;
    return {
      id:         `sig-${Date.now() - i * 3_600_000}`,
      symbol,
      timeframe:  "1h",
      signalType: sigType,
      confidence: Math.floor(55 + Math.random() * 40),
      entryPrice: parseFloat(priceDrift.toFixed(2)),
      outcome,
      pnl,
      createdAt:  new Date(Date.now() - i * 4 * 3_600_000).toISOString(),
    };
  });
  res.json(GetSignalHistoryResponse.parse(history));
}));

router.post("/pipeline/run", wrap(async (req, res) => {
  const body   = RunPipelineBody.parse(req.body);
  const result = await runFullPipeline(body.symbol, body.timeframe || "1h", body.accountBalance || 10000);
  res.json(RunPipelineResponse.parse(result));
}));

router.get("/config", (_req, res) => {
  res.json(GetConfigResponse.parse(getConfig()));
});

router.put("/config", (req, res) => {
  const body = UpdateConfigBody.parse(req.body);
  res.json(GetConfigResponse.parse(updateConfig(body)));
});

router.get("/watchlist", wrap(async (_req, res) => {
  res.json(GetWatchlistResponse.parse(await buildWatchlist()));
}));

export default router;
