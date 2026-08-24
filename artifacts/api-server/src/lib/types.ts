import type { SupportedSymbol, Timeframe } from "./bybitClient.js";

export type ExecutionMode = "disabled" | "paper" | "testnet";

export interface RobotConfig {
  defaultSymbols: SupportedSymbol[];
  defaultTimeframe: Timeframe;
  accountBalance: number;
  balanceSource: "configured" | "testnet";
  riskPerTrade: number;
  maxOpenTrades: number;
  maxTradeAllocation: number;
  maxPortfolioAllocation: number;
  maxDailyLoss: number;
  executionMode: ExecutionMode;
  autoTrading: boolean;
  killSwitch: boolean;
  alertsEnabled: boolean;
  minConfidence: number;
  rsiOverbought: number;
  rsiOversold: number;
  atrMultiplier: number;
  feeRateBps: number;
  slippageBps: number;
}

export const DEFAULT_CONFIG: RobotConfig = {
  defaultSymbols: ["BTC/USDT", "ETH/USDT", "SOL/USDT"],
  defaultTimeframe: "1h",
  accountBalance: 10_000,
  balanceSource: "configured",
  riskPerTrade: 0.5,
  maxOpenTrades: 2,
  maxTradeAllocation: 0.02,
  maxPortfolioAllocation: 0.2,
  maxDailyLoss: 2,
  executionMode: "disabled",
  autoTrading: false,
  killSwitch: true,
  alertsEnabled: true,
  minConfidence: 65,
  rsiOverbought: 70,
  rsiOversold: 30,
  atrMultiplier: 2,
  feeRateBps: 10,
  slippageBps: 10,
};

export interface AnalysisSignal {
  symbol: SupportedSymbol;
  timeframe: Timeframe;
  signalType: "buy" | "sell" | "hold" | "no_signal";
  strength: "strong" | "moderate" | "weak";
  confidence: number;
  score: number;
  confidenceIsCalibrated: false;
  modelVersion: string;
  dataQuality: "good" | "stale" | "insufficient";
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number[];
  riskReward: number | null;
  reasons: string[];
  warnings: string[];
  generatedAt: string;
  expiresAt: string;
}

export interface PersistedSignalRecord {
  id: string;
  symbol: SupportedSymbol;
  timeframe: Timeframe;
  signalType: AnalysisSignal["signalType"];
  confidence: number;
  entryPrice: number;
  outcome: "pending" | "win" | "loss" | "expired" | "cancelled";
  pnl: number | null;
  createdAt: string;
  payload: AnalysisSignal;
}
