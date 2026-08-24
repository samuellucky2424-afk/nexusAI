import { z } from "zod";

import {
  SUPPORTED_TIMEFRAMES,
  type SupportedSymbol,
  type Timeframe,
} from "./bybitClient.js";
import { SUPPORTED_SYMBOLS } from "./bybitClient.js";

const symbolValues = Object.keys(SUPPORTED_SYMBOLS) as [
  SupportedSymbol,
  ...SupportedSymbol[],
];
const timeframeValues = [...SUPPORTED_TIMEFRAMES] as [
  Timeframe,
  ...Timeframe[],
];

export const SymbolSchema = z.enum(symbolValues);
export const TimeframeSchema = z.enum(timeframeValues);

export const MarketQuerySchema = z
  .object({
    symbol: SymbolSchema.default("BTC/USDT"),
    timeframe: TimeframeSchema.default("1h"),
  })
  .strict();

export const RiskQuerySchema = MarketQuerySchema.extend({
  accountBalance: z.coerce
    .number()
    .finite()
    .positive()
    .max(1_000_000_000)
    .optional(),
}).strict();

export const HistoryQuerySchema = z
  .object({
    symbol: SymbolSchema.default("BTC/USDT"),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

export const PipelineBodySchema = z
  .object({
    symbol: SymbolSchema,
    timeframe: TimeframeSchema.default("1h"),
    accountBalance: z
      .number()
      .finite()
      .positive()
      .max(1_000_000_000)
      .optional(),
  })
  .strict();

export const RobotConfigSchema = z
  .object({
    defaultSymbols: z
      .array(SymbolSchema)
      .min(1)
      .max(symbolValues.length)
      .refine(
        (symbols) => new Set(symbols).size === symbols.length,
        "defaultSymbols must not contain duplicates",
      ),
    defaultTimeframe: TimeframeSchema,
    accountBalance: z.number().finite().positive().max(1_000_000_000),
    balanceSource: z.enum(["configured", "testnet"]),
    riskPerTrade: z.number().finite().min(0.1).max(2),
    maxOpenTrades: z.number().int().min(1).max(10),
    maxTradeAllocation: z.number().finite().min(0.005).max(0.1).default(0.02),
    maxPortfolioAllocation: z.number().finite().min(0.01).max(0.5),
    maxDailyLoss: z.number().finite().min(0.1).max(10),
    executionMode: z.enum(["disabled", "paper", "testnet"]),
    autoTrading: z.boolean(),
    killSwitch: z.boolean(),
    alertsEnabled: z.boolean(),
    minConfidence: z.number().finite().min(50).max(95),
    rsiOverbought: z.number().finite().min(55).max(90),
    rsiOversold: z.number().finite().min(10).max(45),
    atrMultiplier: z.number().finite().min(1).max(5),
    feeRateBps: z.number().finite().min(0).max(100),
    slippageBps: z.number().finite().min(0).max(100),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.rsiOversold >= value.rsiOverbought) {
      context.addIssue({
        code: "custom",
        path: ["rsiOversold"],
        message: "RSI oversold must be below RSI overbought",
      });
    }
    if (
      value.executionMode === "testnet" &&
      value.balanceSource !== "testnet"
    ) {
      context.addIssue({
        code: "custom",
        path: ["balanceSource"],
        message: "Testnet execution requires testnet balance source",
      });
    }
    if (value.autoTrading && value.executionMode === "disabled") {
      context.addIssue({
        code: "custom",
        path: ["autoTrading"],
        message: "Auto trading requires paper or testnet execution mode",
      });
    }
    if (value.maxTradeAllocation > value.maxPortfolioAllocation) {
      context.addIssue({
        code: "custom",
        path: ["maxTradeAllocation"],
        message:
          "Per-trade allocation cannot exceed the total portfolio allocation",
      });
    }
  });

export const BacktestBodySchema = z
  .object({
    symbol: SymbolSchema,
    timeframe: TimeframeSchema.default("1h"),
    candleCount: z.number().int().min(300).max(999).default(800),
    initialBalance: z
      .number()
      .finite()
      .positive()
      .max(1_000_000_000)
      .optional(),
    maximumHoldingBars: z.number().int().min(1).max(100).default(20),
    walkForwardFolds: z.number().int().min(2).max(6).default(3),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.candleCount - 260 < value.walkForwardFolds * 40) {
      context.addIssue({
        code: "custom",
        path: ["candleCount"],
        message: `At least ${260 + value.walkForwardFolds * 40} candles are required for ${value.walkForwardFolds} walk-forward folds`,
      });
    }
  });

export const OrderRequestSchema = z
  .object({
    symbol: SymbolSchema,
    timeframe: TimeframeSchema.default("1h"),
    idempotencyKey: z
      .string()
      .trim()
      .min(8)
      .max(64)
      .regex(/^[A-Za-z0-9._:-]+$/),
  })
  .strict();

export const PaperOrderQuerySchema = z
  .object({
    status: z.enum(["open", "closed", "cancelled"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  })
  .strict();

export const OrderIdParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();
