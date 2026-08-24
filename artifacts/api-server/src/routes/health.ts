import { Router, type IRouter } from "express";

import { databaseHealthCheck } from "../lib/persistence.js";
import { isTestnetExecutionConfigured } from "../lib/bybitClient.js";
import { asyncRoute } from "../middlewares/errors.js";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  res.json({ status: "ok", service: "nexus-api", timestamp: new Date().toISOString() });
});

router.get("/readyz", asyncRoute(async (_req, res) => {
  await databaseHealthCheck();
  res.json({
    status: "ready",
    database: "connected",
    executionEnvironment: isTestnetExecutionConfigured() ? "testnet" : "disabled",
    timestamp: new Date().toISOString(),
  });
}));

export default router;
