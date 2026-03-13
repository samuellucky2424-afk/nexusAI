import { createHmac } from "crypto";

const BYBIT_BASE = "https://api.bybit.com";

function sign(params: Record<string, string>, apiSecret: string, timestamp: number, recvWindow = 5000): string {
  const paramStr = `${timestamp}${process.env.BYBIT_API_KEY}${recvWindow}${new URLSearchParams(params).toString()}`;
  return createHmac("sha256", apiSecret).update(paramStr).digest("hex");
}

export async function bybitPublicGet(path: string, params: Record<string, string> = {}) {
  const url = new URL(BYBIT_BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url.toString(), {
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) throw new Error(`Bybit API error: ${res.status} ${res.statusText}`);
  const json = await res.json() as { retCode: number; retMsg: string; result: unknown };
  if (json.retCode !== 0) throw new Error(`Bybit error ${json.retCode}: ${json.retMsg}`);
  return json.result;
}

export async function bybitPrivateGet(path: string, params: Record<string, string> = {}) {
  const apiKey = process.env.BYBIT_API_KEY;
  const apiSecret = process.env.BYBIT_API_SECRET;
  if (!apiKey || !apiSecret) throw new Error("BYBIT_API_KEY and BYBIT_API_SECRET must be set");

  const timestamp = Date.now();
  const recvWindow = 5000;
  const signature = sign(params, apiSecret, timestamp, recvWindow);

  const url = new URL(BYBIT_BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url.toString(), {
    headers: {
      "X-BAPI-API-KEY": apiKey,
      "X-BAPI-SIGN": signature,
      "X-BAPI-SIGN-TYPE": "2",
      "X-BAPI-TIMESTAMP": String(timestamp),
      "X-BAPI-RECV-WINDOW": String(recvWindow),
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) throw new Error(`Bybit API error: ${res.status} ${res.statusText}`);
  const json = await res.json() as { retCode: number; retMsg: string; result: unknown };
  if (json.retCode !== 0) throw new Error(`Bybit error ${json.retCode}: ${json.retMsg}`);
  return json.result;
}

const SYMBOL_MAP: Record<string, { bybit: string; category: "spot" | "linear" | "inverse"; decimals: number }> = {
  "BTC/USD":  { bybit: "BTCUSDT",  category: "spot",   decimals: 2 },
  "ETH/USD":  { bybit: "ETHUSDT",  category: "spot",   decimals: 2 },
  "EUR/USD":  { bybit: "EURUSDT",  category: "spot",   decimals: 5 },
  "GBP/USD":  { bybit: "GBPUSDT",  category: "spot",   decimals: 5 },
  "AAPL":     { bybit: "AAPLPERP", category: "linear", decimals: 2 },
  "TSLA":     { bybit: "TSLAPERP", category: "linear", decimals: 2 },
  "SPY":      { bybit: "SOLUSDT",  category: "spot",   decimals: 2 },
  "GOLD":     { bybit: "XAUUSDT",  category: "spot",   decimals: 2 },
};

const TIMEFRAME_MAP: Record<string, string> = {
  "1m":  "1",
  "5m":  "5",
  "15m": "15",
  "30m": "30",
  "1h":  "60",
  "4h":  "240",
  "1d":  "D",
};

export function toBybitSymbol(symbol: string) {
  return SYMBOL_MAP[symbol] || { bybit: symbol.replace("/", ""), category: "spot" as const, decimals: 2 };
}

export function toBybitInterval(timeframe: string): string {
  return TIMEFRAME_MAP[timeframe] || "60";
}

export type RawCandle = { time: string; open: number; high: number; low: number; close: number; volume: number };

export async function fetchKlines(symbol: string, timeframe: string, limit = 50): Promise<RawCandle[]> {
  const { bybit, category } = toBybitSymbol(symbol);
  const interval = toBybitInterval(timeframe);

  const result = await bybitPublicGet("/v5/market/kline", {
    category,
    symbol: bybit,
    interval,
    limit: String(limit),
  }) as { list: string[][] };

  return result.list
    .slice()
    .reverse()
    .map(([startTime, o, h, l, c, vol]) => ({
      time: new Date(Number(startTime)).toISOString(),
      open:   parseFloat(o),
      high:   parseFloat(h),
      low:    parseFloat(l),
      close:  parseFloat(c),
      volume: parseFloat(vol),
    }));
}

export async function fetchTicker(symbol: string) {
  const { bybit, category } = toBybitSymbol(symbol);
  const result = await bybitPublicGet("/v5/market/tickers", {
    category,
    symbol: bybit,
  }) as { list: Array<Record<string, string>> };

  const t = result.list[0];
  return {
    price:            parseFloat(t.lastPrice),
    bid:              parseFloat(t.bid1Price || t.lastPrice),
    ask:              parseFloat(t.ask1Price || t.lastPrice),
    high24h:          parseFloat(t.highPrice24h),
    low24h:           parseFloat(t.lowPrice24h),
    volume24h:        parseFloat(t.volume24h),
    change24h:        parseFloat(t.price24hPcnt) * parseFloat(t.lastPrice),
    changePercent24h: parseFloat((parseFloat(t.price24hPcnt) * 100).toFixed(2)),
  };
}

export async function fetchAccountBalance() {
  const result = await bybitPrivateGet("/v5/account/wallet-balance", {
    accountType: "UNIFIED",
  }) as { list: Array<{ totalEquity: string; totalAvailableBalance: string; coin: Array<{ coin: string; walletBalance: string; usdValue: string }> }> };

  const acc = result.list[0];
  return {
    totalEquity:    parseFloat(acc.totalEquity),
    availableBalance: parseFloat(acc.totalAvailableBalance),
    coins: (acc.coin || []).map(c => ({
      coin:     c.coin,
      balance:  parseFloat(c.walletBalance),
      usdValue: parseFloat(c.usdValue),
    })),
  };
}
