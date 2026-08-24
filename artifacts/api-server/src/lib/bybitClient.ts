import { createHmac, timingSafeEqual } from "node:crypto";

const MAINNET_HTTP = "https://api.bybit.com";
const TESTNET_HTTP = "https://api-testnet.bybit.com";
export const TESTNET_PRIVATE_WS = "wss://stream-testnet.bybit.com/v5/private";

export const SUPPORTED_TIMEFRAMES = ["1m", "5m", "15m", "30m", "1h", "4h", "1d"] as const;
export type Timeframe = (typeof SUPPORTED_TIMEFRAMES)[number];
export type BybitCategory = "spot" | "linear" | "inverse";

export interface SymbolDefinition {
  symbol: string;
  bybit: string;
  category: BybitCategory;
  baseCoin: string;
  quoteCoin: string;
}

export const SUPPORTED_SYMBOLS = {
  "BTC/USDT": { symbol: "BTC/USDT", bybit: "BTCUSDT", category: "spot", baseCoin: "BTC", quoteCoin: "USDT" },
  "ETH/USDT": { symbol: "ETH/USDT", bybit: "ETHUSDT", category: "spot", baseCoin: "ETH", quoteCoin: "USDT" },
  "SOL/USDT": { symbol: "SOL/USDT", bybit: "SOLUSDT", category: "spot", baseCoin: "SOL", quoteCoin: "USDT" },
  "XRP/USDT": { symbol: "XRP/USDT", bybit: "XRPUSDT", category: "spot", baseCoin: "XRP", quoteCoin: "USDT" },
  "DOT/USDT": { symbol: "DOT/USDT", bybit: "DOTUSDT", category: "spot", baseCoin: "DOT", quoteCoin: "USDT" },
  "TRX/USDT": { symbol: "TRX/USDT", bybit: "TRXUSDT", category: "spot", baseCoin: "TRX", quoteCoin: "USDT" },
} as const satisfies Record<string, SymbolDefinition>;

export type SupportedSymbol = keyof typeof SUPPORTED_SYMBOLS;

const LEGACY_ALIASES: Record<string, SupportedSymbol> = {
  "BTC/USD": "BTC/USDT",
  "ETH/USD": "ETH/USDT",
};

const TIMEFRAME_MAP: Record<Timeframe, { bybit: string; durationMs: number }> = {
  "1m": { bybit: "1", durationMs: 60_000 },
  "5m": { bybit: "5", durationMs: 5 * 60_000 },
  "15m": { bybit: "15", durationMs: 15 * 60_000 },
  "30m": { bybit: "30", durationMs: 30 * 60_000 },
  "1h": { bybit: "60", durationMs: 60 * 60_000 },
  "4h": { bybit: "240", durationMs: 4 * 60 * 60_000 },
  "1d": { bybit: "D", durationMs: 24 * 60 * 60_000 },
};

export class BybitError extends Error {
  constructor(
    message: string,
    readonly code: number | string,
    readonly retryable = false,
    readonly responseReceived = false,
  ) {
    super(message);
    this.name = "BybitError";
  }
}

interface BybitEnvelope<T> {
  retCode: number;
  retMsg: string;
  result: T;
  time?: number;
}

export interface RawCandle {
  startTime: number;
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
  closed: true;
}

export interface TickerSnapshot {
  price: number;
  previousPrice24h: number;
  bid: number;
  ask: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  turnover24h: number;
  change24h: number;
  changePercent24h: number;
  exchangeTime: number;
}

export interface InstrumentSpec {
  symbol: SupportedSymbol;
  bybitSymbol: string;
  category: BybitCategory;
  tickSize: string;
  qtyStep: string;
  minOrderQty: string;
  minOrderAmount: string;
  maxMarketOrderQty: string;
  status: string;
}

function publicBaseUrl(): string {
  return process.env.BYBIT_MARKET_ENV === "testnet" ? TESTNET_HTTP : MAINNET_HTTP;
}

function privateBaseUrl(): string {
  if (process.env.BYBIT_ENV !== "testnet") {
    throw new Error("Private Bybit operations are hard-disabled unless BYBIT_ENV=testnet");
  }
  if (process.env.ALLOW_TESTNET_EXECUTION !== "true") {
    throw new Error("Private Bybit operations require ALLOW_TESTNET_EXECUTION=true");
  }
  return TESTNET_HTTP;
}

export function isTestnetExecutionConfigured(): boolean {
  return process.env.BYBIT_ENV === "testnet"
    && process.env.ALLOW_TESTNET_EXECUTION === "true"
    && Boolean(process.env.BYBIT_API_KEY)
    && Boolean(process.env.BYBIT_API_SECRET);
}

export function normalizeSymbol(value: string): SupportedSymbol {
  const normalized = value.trim().toUpperCase();
  const aliased = LEGACY_ALIASES[normalized] ?? normalized;
  if (!(aliased in SUPPORTED_SYMBOLS)) {
    throw new RangeError(`Unsupported symbol: ${value}`);
  }
  return aliased as SupportedSymbol;
}

export function normalizeTimeframe(value: string): Timeframe {
  const normalized = value.trim().toLowerCase();
  if (!SUPPORTED_TIMEFRAMES.includes(normalized as Timeframe)) {
    throw new RangeError(`Unsupported timeframe: ${value}`);
  }
  return normalized as Timeframe;
}

export function getTimeframeDurationMs(timeframe: Timeframe): number {
  return TIMEFRAME_MAP[timeframe].durationMs;
}

export function getSymbolDefinition(symbol: string): SymbolDefinition {
  return SUPPORTED_SYMBOLS[normalizeSymbol(symbol)];
}

function sortedParams(params: Record<string, string>): URLSearchParams {
  return new URLSearchParams(
    Object.entries(params).sort(([left], [right]) => left.localeCompare(right)),
  );
}

function requireFiniteNumber(value: unknown, field: string): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) {
    throw new BybitError(`Invalid numeric value for ${field}`, "INVALID_DATA");
  }
  return number;
}

function validateCandle(candle: RawCandle): RawCandle {
  const fields: Array<keyof Pick<RawCandle, "open" | "high" | "low" | "close" | "volume" | "turnover">> = [
    "open", "high", "low", "close", "volume", "turnover",
  ];
  for (const field of fields) requireFiniteNumber(candle[field], field);
  if (candle.open <= 0 || candle.close <= 0 || candle.high <= 0 || candle.low <= 0) {
    throw new BybitError("Candle contains a non-positive price", "INVALID_DATA");
  }
  if (candle.high < Math.max(candle.open, candle.close) || candle.low > Math.min(candle.open, candle.close)) {
    throw new BybitError("Candle violates OHLC invariants", "INVALID_DATA");
  }
  if (candle.volume < 0 || candle.turnover < 0) {
    throw new BybitError("Candle contains negative volume", "INVALID_DATA");
  }
  return candle;
}

const sleep = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

async function requestEnvelope<T>(
  baseUrl: string,
  path: string,
  init: RequestInit,
  attempts = 3,
): Promise<BybitEnvelope<T>> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(baseUrl + path, {
        ...init,
        signal: AbortSignal.timeout(8_000),
      });
      const retryableStatus = response.status === 429 || response.status >= 500;
      if (!response.ok) {
        throw new BybitError(
          `Bybit HTTP ${response.status}`,
          response.status,
          retryableStatus,
          true,
        );
      }
      const envelope = (await response.json()) as BybitEnvelope<T>;
      if (envelope.retCode !== 0) {
        const retryableCode = envelope.retCode === 10006 || envelope.retCode === 10016;
        throw new BybitError(
          `Bybit rejected the request: ${envelope.retMsg}`,
          envelope.retCode,
          retryableCode,
          true,
        );
      }
      if (envelope.result == null) {
        throw new BybitError("Bybit returned no result", "EMPTY_RESULT");
      }
      return envelope;
    } catch (error) {
      lastError = error;
      const retryable = error instanceof BybitError ? error.retryable : error instanceof TypeError;
      if (!retryable || attempt === attempts - 1) break;
      await sleep(250 * 2 ** attempt + Math.floor(Math.random() * 100));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Bybit request failed");
}

export async function bybitPublicGet<T>(
  path: string,
  params: Record<string, string> = {},
): Promise<BybitEnvelope<T>> {
  const query = sortedParams(params);
  const queryString = query.toString();
  const suffix = queryString ? `?${queryString}` : "";
  return requestEnvelope<T>(publicBaseUrl(), path + suffix, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
}

const clockCache = new Map<string, { offsetMs: number; checkedAt: number }>();

export async function getBybitServerTimeMs(baseUrl = publicBaseUrl()): Promise<number> {
  const cached = clockCache.get(baseUrl);
  if (cached && Date.now() - cached.checkedAt < 60_000) return Date.now() + cached.offsetMs;
  const before = Date.now();
  const response = await requestEnvelope<{ timeSecond?: string }>(
    baseUrl,
    "/v5/market/time",
    { method: "GET", headers: { Accept: "application/json" } },
  );
  const after = Date.now();
  const serverTime = response.time ?? Number(response.result.timeSecond) * 1_000;
  if (!Number.isFinite(serverTime)) throw new BybitError("Invalid Bybit server time", "INVALID_TIME");
  const offsetMs = serverTime - Math.floor((before + after) / 2);
  clockCache.set(baseUrl, { offsetMs, checkedAt: after });
  return after + offsetMs;
}

function privateCredentials(): { apiKey: string; apiSecret: string } {
  const apiKey = process.env.BYBIT_API_KEY?.trim();
  const apiSecret = process.env.BYBIT_API_SECRET?.trim();
  if (!apiKey || !apiSecret) throw new Error("BYBIT_API_KEY and BYBIT_API_SECRET must be set");
  return { apiKey, apiSecret };
}

export function isDefiniteBybitRejection(error: unknown): error is BybitError {
  return error instanceof BybitError && error.responseReceived && !error.retryable;
}

function signature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

async function privateHeaders(payload: string): Promise<Record<string, string>> {
  const { apiKey, apiSecret } = privateCredentials();
  const timestamp = await getBybitServerTimeMs(privateBaseUrl());
  const recvWindow = 5_000;
  return {
    "X-BAPI-API-KEY": apiKey,
    "X-BAPI-SIGN": signature(`${timestamp}${apiKey}${recvWindow}${payload}`, apiSecret),
    "X-BAPI-SIGN-TYPE": "2",
    "X-BAPI-TIMESTAMP": String(timestamp),
    "X-BAPI-RECV-WINDOW": String(recvWindow),
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

export async function bybitPrivateGet<T>(
  path: string,
  params: Record<string, string> = {},
): Promise<T> {
  const baseUrl = privateBaseUrl();
  const query = sortedParams(params).toString();
  const headers = await privateHeaders(query);
  const response = await requestEnvelope<T>(
    baseUrl,
    path + (query ? `?${query}` : ""),
    { method: "GET", headers },
    1,
  );
  return response.result;
}

export async function bybitPrivatePost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const baseUrl = privateBaseUrl();
  const jsonBody = JSON.stringify(body);
  const headers = await privateHeaders(jsonBody);
  const response = await requestEnvelope<T>(
    baseUrl,
    path,
    { method: "POST", headers, body: jsonBody },
    1,
  );
  return response.result;
}

export async function fetchKlines(
  symbolValue: string,
  timeframeValue: string,
  limit = 260,
): Promise<RawCandle[]> {
  const symbol = normalizeSymbol(symbolValue);
  const timeframe = normalizeTimeframe(timeframeValue);
  if (!Number.isInteger(limit) || limit < 220 || limit > 999) {
    throw new RangeError("Candle limit must be an integer between 220 and 999");
  }
  const definition = SUPPORTED_SYMBOLS[symbol];
  const interval = TIMEFRAME_MAP[timeframe];
  const [response, serverTime] = await Promise.all([
    bybitPublicGet<{ list: string[][] }>("/v5/market/kline", {
      category: definition.category,
      symbol: definition.bybit,
      interval: interval.bybit,
      limit: String(Math.min(1_000, limit + 2)),
    }),
    getBybitServerTimeMs(),
  ]);
  if (!Array.isArray(response.result.list) || response.result.list.length === 0) {
    throw new BybitError(`No candles returned for ${symbol}`, "EMPTY_CANDLES");
  }
  const candles = response.result.list
    .map(([startTime, open, high, low, close, volume, turnover]) => {
      const start = requireFiniteNumber(startTime, "startTime");
      return validateCandle({
        startTime: start,
        time: new Date(start).toISOString(),
        open: requireFiniteNumber(open, "open"),
        high: requireFiniteNumber(high, "high"),
        low: requireFiniteNumber(low, "low"),
        close: requireFiniteNumber(close, "close"),
        volume: requireFiniteNumber(volume, "volume"),
        turnover: requireFiniteNumber(turnover, "turnover"),
        closed: true,
      });
    })
    .filter((candle) => candle.startTime + interval.durationMs <= serverTime)
    .sort((left, right) => left.startTime - right.startTime)
    .slice(-limit);
  if (candles.length < 220) {
    throw new BybitError(`Insufficient closed candles for ${symbol}: ${candles.length}`, "INSUFFICIENT_DATA");
  }
  return candles;
}

export async function fetchTicker(symbolValue: string): Promise<TickerSnapshot> {
  const symbol = normalizeSymbol(symbolValue);
  const definition = SUPPORTED_SYMBOLS[symbol];
  const response = await bybitPublicGet<{ list: Array<Record<string, string>> }>("/v5/market/tickers", {
    category: definition.category,
    symbol: definition.bybit,
  });
  const ticker = response.result.list?.[0];
  if (!ticker) throw new BybitError(`No ticker returned for ${symbol}`, "EMPTY_TICKER");
  const price = requireFiniteNumber(ticker.lastPrice, "lastPrice");
  const previousPrice24h = requireFiniteNumber(ticker.prevPrice24h, "prevPrice24h");
  return {
    price,
    previousPrice24h,
    bid: requireFiniteNumber(ticker.bid1Price || ticker.lastPrice, "bid1Price"),
    ask: requireFiniteNumber(ticker.ask1Price || ticker.lastPrice, "ask1Price"),
    high24h: requireFiniteNumber(ticker.highPrice24h, "highPrice24h"),
    low24h: requireFiniteNumber(ticker.lowPrice24h, "lowPrice24h"),
    volume24h: requireFiniteNumber(ticker.volume24h, "volume24h"),
    turnover24h: requireFiniteNumber(ticker.turnover24h, "turnover24h"),
    change24h: price - previousPrice24h,
    changePercent24h: previousPrice24h === 0 ? 0 : ((price - previousPrice24h) / previousPrice24h) * 100,
    exchangeTime: response.time ?? Date.now(),
  };
}

const instrumentCache = new Map<SupportedSymbol, { value: InstrumentSpec; fetchedAt: number }>();

export async function fetchInstrumentSpec(symbolValue: string): Promise<InstrumentSpec> {
  const symbol = normalizeSymbol(symbolValue);
  const cached = instrumentCache.get(symbol);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60_000) return cached.value;
  const definition = SUPPORTED_SYMBOLS[symbol];
  const response = await bybitPublicGet<{
    list: Array<{
      status: string;
      priceFilter: { tickSize: string };
      lotSizeFilter: {
        basePrecision?: string;
        minOrderQty?: string;
        minOrderAmt?: string;
        minNotionalValue?: string;
        maxMarketOrderQty?: string;
        maxMktOrderQty?: string;
        qtyStep?: string;
      };
    }>;
  }>("/v5/market/instruments-info", {
    category: definition.category,
    symbol: definition.bybit,
  });
  const instrument = response.result.list?.[0];
  if (!instrument) throw new BybitError(`No instrument metadata for ${symbol}`, "EMPTY_INSTRUMENT");
  const spec: InstrumentSpec = {
    symbol,
    bybitSymbol: definition.bybit,
    category: definition.category,
    tickSize: instrument.priceFilter.tickSize,
    qtyStep: instrument.lotSizeFilter.qtyStep ?? instrument.lotSizeFilter.basePrecision ?? "0.00000001",
    minOrderQty: instrument.lotSizeFilter.minOrderQty ?? "0",
    minOrderAmount: instrument.lotSizeFilter.minOrderAmt ?? instrument.lotSizeFilter.minNotionalValue ?? "0",
    maxMarketOrderQty: instrument.lotSizeFilter.maxMarketOrderQty ?? instrument.lotSizeFilter.maxMktOrderQty ?? "0",
    status: instrument.status,
  };
  instrumentCache.set(symbol, { value: spec, fetchedAt: Date.now() });
  return spec;
}

export async function fetchAccountBalance() {
  const result = await bybitPrivateGet<{
    list: Array<{
      totalEquity: string;
      totalAvailableBalance: string;
      coin: Array<{ coin: string; walletBalance: string; usdValue: string; availableToWithdraw?: string }>;
    }>;
  }>("/v5/account/wallet-balance", { accountType: "UNIFIED" });
  const account = result.list?.[0];
  if (!account) throw new BybitError("No account balance returned", "EMPTY_BALANCE");
  return {
    totalEquity: requireFiniteNumber(account.totalEquity, "totalEquity"),
    availableBalance: requireFiniteNumber(account.totalAvailableBalance, "totalAvailableBalance"),
    coins: (account.coin ?? []).map((coin) => ({
      coin: coin.coin,
      balance: requireFiniteNumber(coin.walletBalance, "walletBalance"),
      available: requireFiniteNumber(coin.availableToWithdraw || coin.walletBalance, "availableToWithdraw"),
      usdValue: requireFiniteNumber(coin.usdValue, "usdValue"),
    })),
  };
}

export function safeTokenEquals(expected: string, supplied: string): boolean {
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

export async function getPrivateWebSocketAuth(): Promise<{ apiKey: string; expires: number; signature: string }> {
  privateBaseUrl();
  const { apiKey, apiSecret } = privateCredentials();
  const expires = await getBybitServerTimeMs(TESTNET_HTTP) + 10_000;
  return { apiKey, expires, signature: signature(`GET/realtime${expires}`, apiSecret) };
}
