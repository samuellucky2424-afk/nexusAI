import { pool } from "@workspace/db";

import app from "./app.js";
import { startAutoScanner } from "./lib/autoScanner.js";
import { loadOrCreateConfig } from "./lib/persistence.js";
import { isTestnetExecutionConfigured } from "./lib/bybitClient.js";
import { replaceConfig } from "./lib/tradingEngine.js";
import { DEFAULT_CONFIG } from "./lib/types.js";
import { RobotConfigSchema } from "./lib/validation.js";

async function start(): Promise<void> {
  if (process.env.NODE_ENV === "production" && !process.env.NEXUS_API_KEY) {
    throw new Error("NEXUS_API_KEY is required in production");
  }
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) {
    throw new Error(`Invalid PORT value: "${process.env.PORT}"`);
  }
  const persistedConfig = RobotConfigSchema.parse(await loadOrCreateConfig(DEFAULT_CONFIG));
  replaceConfig(persistedConfig);
  const server = app.listen(port, () => {
    console.log(`Nexus API listening on port ${port}; private execution is ${isTestnetExecutionConfigured() ? "testnet-only" : "disabled"}`);
  });
  const stopAutoScanner = startAutoScanner();
  const shutdown = (signal: string) => {
    console.log(`${signal} received; shutting down`);
    stopAutoScanner();
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

start().catch((error) => {
  console.error("API startup failed", error);
  void pool.end().finally(() => process.exit(1));
});
