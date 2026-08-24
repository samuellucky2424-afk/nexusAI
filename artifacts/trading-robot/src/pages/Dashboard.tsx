import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Play, Activity, TrendingUp, TrendingDown, Layers, 
  BarChart2, Crosshair, ShieldAlert, Zap, AlertTriangle, 
  CheckCircle2, Clock, Terminal, Bot
} from "lucide-react";
import {
  type PipelineResult,
  type Symbol,
  type Timeframe,
  getGetPaperOrdersQueryKey,
  getGetTestnetOrdersQueryKey,
  usePlacePaperOrder,
  usePlaceTestnetOrder,
  useRunPipeline,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/TradingCard";
import { Badge } from "@/components/ui/TradingBadge";
import { formatCurrency, formatPercent, cn } from "@/lib/utils";

const SYMBOLS: Symbol[] = [
  "BTC/USDT",
  "ETH/USDT",
  "SOL/USDT",
  "XRP/USDT",
  "DOT/USDT",
  "TRX/USDT",
];
const TIMEFRAMES: Timeframe[] = ["15m", "1h", "4h", "1d"];

export default function Dashboard() {
  const [symbol, setSymbol] = useState<Symbol>("BTC/USDT");
  const [timeframe, setTimeframe] = useState<Timeframe>("1h");
  
  const pipeline = useRunPipeline();

  const handleRun = () => {
    pipeline.mutate({ data: { symbol, timeframe } });
  };

  return (
    <div className="space-y-6 flex flex-col h-full">
      {/* Header / Controls */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 glass-panel p-4 rounded-2xl relative z-20">
        <div>
          <h1 className="text-2xl font-display font-bold">Terminal Control</h1>
          <p className="text-sm text-muted-foreground">Run transparent closed-candle rules to generate experimental signals</p>
        </div>
        
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="flex-1 sm:w-40 relative">
            <select 
              value={symbol}
              onChange={(e) => setSymbol(e.target.value as Symbol)}
              className="w-full appearance-none bg-secondary border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/50 transition-all font-mono"
            >
              {SYMBOLS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground">
              ▼
            </div>
          </div>
          
          <div className="flex bg-secondary border border-border rounded-xl p-1">
            {TIMEFRAMES.map(tf => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-sm font-medium transition-all duration-200",
                  timeframe === tf 
                    ? "bg-card text-foreground shadow-sm" 
                    : "text-muted-foreground hover:text-foreground hover:bg-card/50"
                )}
              >
                {tf}
              </button>
            ))}
          </div>

          <button
            onClick={handleRun}
            disabled={pipeline.isPending}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl font-semibold bg-primary text-primary-foreground shadow-[0_0_20px_rgba(0,100,255,0.3)] hover:shadow-[0_0_25px_rgba(0,100,255,0.5)] hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200"
          >
            {pipeline.isPending ? (
              <Activity className="w-5 h-5 animate-spin" />
            ) : (
              <Play className="w-5 h-5 fill-current" />
            )}
            <span>{pipeline.isPending ? "Analyzing..." : "Run Pipeline"}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-2 pb-8">
        {pipeline.isPending && (
          <div className="flex flex-col items-center justify-center py-32 space-y-6">
            <div className="relative w-24 h-24">
              <div className="absolute inset-0 rounded-full border-t-2 border-primary animate-spin" />
              <div className="absolute inset-2 rounded-full border-r-2 border-bullish animate-spin animation-delay-150" />
              <div className="absolute inset-4 rounded-full border-b-2 border-primary animate-spin animation-delay-300" />
              <div className="absolute inset-0 flex items-center justify-center">
                <Bot className="w-8 h-8 text-primary animate-pulse" />
              </div>
            </div>
            <div className="text-center space-y-2">
              <h3 className="text-xl font-display font-semibold text-foreground">Executing Rule Pipeline</h3>
              <p className="text-muted-foreground font-mono text-sm">Processing multi-stage market analysis for {symbol}...</p>
            </div>
          </div>
        )}

        {pipeline.isError && (
          <div className="p-8 text-center glass-panel rounded-2xl border-destructive/30">
            <AlertTriangle className="w-12 h-12 text-destructive mx-auto mb-4" />
            <h3 className="text-xl font-display font-semibold text-foreground mb-2">Pipeline Execution Failed</h3>
            <p className="text-muted-foreground">{pipeline.error.message || "An unknown error occurred"}</p>
          </div>
        )}

        {!pipeline.isPending && !pipeline.isError && !pipeline.data && (
          <div className="flex flex-col items-center justify-center py-32 text-center opacity-50">
            <Terminal className="w-16 h-16 text-muted-foreground mb-4" />
            <h2 className="text-2xl font-display font-bold text-foreground">System Ready</h2>
            <p className="text-muted-foreground mt-2 max-w-md">Select a crypto pair and timeframe, then run the closed-candle rule pipeline.</p>
          </div>
        )}

        {pipeline.data && (
          <PipelineDisplay data={pipeline.data} />
        )}
      </div>
    </div>
  );
}

function PipelineDisplay({ data }: { data: PipelineResult }) {
  const queryClient = useQueryClient();
  const paperOrder = usePlacePaperOrder();
  const testnetOrder = usePlaceTestnetOrder();
  const [orderMessage, setOrderMessage] = useState("");
  const isBullish = data.signal.signalType === 'buy';
  const isBearish = data.signal.signalType === 'sell';
  const isActionableSignal = isBullish || isBearish;
  const signalGlow = isBullish ? 'bullish' : isBearish ? 'bearish' : 'primary';
  const submitOrder = () => {
    const mutation = data.execution.mode === "paper" ? paperOrder : testnetOrder;
    mutation.mutate({ data: { symbol: data.symbol, timeframe: data.timeframe, idempotencyKey: crypto.randomUUID() } }, {
      onSuccess: (result) => {
        const queryKey = data.execution.mode === "paper"
          ? getGetPaperOrdersQueryKey({ limit: 100 })
          : getGetTestnetOrdersQueryKey({ limit: 100 });
        void queryClient.invalidateQueries({ queryKey });
        setOrderMessage(`${data.execution.mode} order ${result.order.status}; ${result.idempotentReplay ? "replayed" : "new"}.`);
      },
      onError: (error) => setOrderMessage(error.message),
    });
  };
  const orderPending = paperOrder.isPending || testnetOrder.isPending;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      
      {/* Left Column: Pipeline Stages (Timeline) */}
      <div className="lg:col-span-3 space-y-4">
        <h3 className="font-display font-semibold text-sm text-muted-foreground uppercase tracking-wider mb-2">Execution Stages</h3>
        <div className="space-y-3 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-border before:to-transparent">
          {data.pipelineStages.map((stage, i) => (
            <motion.div 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.1, duration: 0.4 }}
              key={stage.stage}
              className="relative flex items-center justify-between p-3 rounded-xl bg-card border border-border shadow-sm z-10"
            >
              <div className="flex items-center gap-3">
                <div className={cn(
                  "w-2 h-2 rounded-full",
                  stage.status === 'success' ? "bg-bullish shadow-[0_0_5px_rgba(0,255,0,0.5)]" : 
                  stage.status === 'warning' ? "bg-warning" : "bg-destructive"
                )} />
                <div>
                  <div className="text-sm font-medium">{stage.stage}</div>
                  <div className="text-[10px] text-muted-foreground font-mono">{stage.processingTimeMs}ms</div>
                </div>
              </div>
              {stage.status === 'success' && <CheckCircle2 className="w-4 h-4 text-bullish/50" />}
            </motion.div>
          ))}
        </div>
      </div>

      {/* Right Content: Data Display */}
      <div className="lg:col-span-9 space-y-6">
        
        {/* Top Row: Hero Signal & Market Data */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          
          {/* Main Signal Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.4, type: "spring" }}
          >
            <Card glow={signalGlow} className="h-full flex flex-col justify-center p-6 relative overflow-hidden">
              <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
                <Zap className="w-32 h-32" />
              </div>
              
              <div className="flex justify-between items-start mb-6 z-10">
                <div>
                  <h2 className="text-muted-foreground font-medium mb-1">Rule-based recommendation</h2>
                  <div className="flex items-baseline gap-3">
                    <span className={cn(
                      "text-5xl font-display font-bold uppercase tracking-tighter",
                      isBullish ? "text-bullish drop-shadow-[0_0_15px_rgba(0,255,0,0.3)]" : 
                      isBearish ? "text-bearish drop-shadow-[0_0_15px_rgba(255,0,0,0.3)]" : "text-foreground"
                    )}>
                      {data.signal.signalType}
                    </span>
                    <Badge variant={isBullish ? 'bullish' : isBearish ? 'bearish' : 'neutral'}>
                      {data.signal.strength} Signal
                    </Badge>
                  </div>
                </div>
                
                <div className="text-right">
                  <div className="text-sm text-muted-foreground mb-1">Absolute rule score</div>
                  <div className="text-3xl font-mono font-bold text-foreground">
                    {data.signal.confidence}
                  </div>
                </div>
              </div>

              {data.signal.signalType !== 'hold' && data.signal.signalType !== 'no_signal' && (
                <div className="grid grid-cols-3 gap-4 pt-6 border-t border-border/50 z-10">
                  <div>
                    <div className="text-xs text-muted-foreground mb-1">Entry Price</div>
                    <div className="font-mono font-medium">{formatCurrency(data.signal.entryPrice)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground mb-1">Stop Loss</div>
                    <div className="font-mono font-medium text-destructive">{formatCurrency(data.signal.stopLoss ?? 0)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground mb-1">Take Profit (T1)</div>
                    <div className="font-mono font-medium text-bullish">{formatCurrency(data.signal.takeProfit[0])}</div>
                  </div>
                </div>
              )}
              <div className="z-10 mt-4 space-y-3">
                <p className="text-xs text-muted-foreground">Score is not a calibrated probability. Pipeline runs never place an order.</p>
                {isActionableSignal && (
                  <div className="space-y-3 rounded-xl border border-warning/30 bg-warning/5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold">Order action</span>
                      <Badge variant={data.execution.eligible ? "bullish" : "warning"}>
                        {data.execution.eligible ? `${data.execution.mode} ready` : "blocked"}
                      </Badge>
                    </div>
                    {!data.execution.eligible && data.execution.blockers.length > 0 && (
                      <ul className="space-y-1 text-xs text-warning">
                        {data.execution.blockers.map((blocker) => <li key={blocker}>• {blocker}</li>)}
                      </ul>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={submitOrder}
                        disabled={orderPending || !data.execution.eligible || data.execution.mode === "disabled"}
                        className="rounded-lg border border-warning/30 bg-warning/10 px-4 py-2 text-sm font-semibold text-warning disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {orderPending
                          ? "Revalidating safety gates..."
                          : data.execution.eligible
                            ? `Place ${data.execution.mode} ${data.signal.signalType.toUpperCase()} order`
                            : "Order blocked by safety gates"}
                      </button>
                      <Link href="/settings" className="rounded-lg border border-border bg-secondary/60 px-4 py-2 text-sm font-medium hover:bg-secondary">
                        Configuration
                      </Link>
                      <Link href="/orders" className="rounded-lg border border-border bg-secondary/60 px-4 py-2 text-sm font-medium hover:bg-secondary">
                        Order Ledger
                      </Link>
                    </div>
                    <p className="text-[11px] text-muted-foreground">Price drift, portfolio limits, and protective levels are checked again when you click.</p>
                  </div>
                )}
                {orderMessage && <p className="rounded-lg border border-border bg-secondary/40 p-3 text-xs text-foreground">{orderMessage} <Link href="/orders" className="font-semibold text-primary hover:underline">Open Order Ledger</Link></p>}
              </div>
            </Card>
          </motion.div>

          {/* Market Context */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5 }}
          >
            <Card className="h-full">
              <CardHeader>
                <CardTitle className="flex justify-between items-center text-base">
                  <span>{data.marketData.symbol} <span className="text-muted-foreground font-normal">Market Data</span></span>
                  <div className="flex gap-2"><Badge variant={data.marketData.isStale ? "warning" : "outline"}>{data.marketData.isStale ? "STALE" : "BYBIT · CLOSED CANDLES"}</Badge><Badge variant="outline">{data.marketData.timeframe}</Badge></div>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="flex justify-between items-end">
                  <div>
                    <div className="text-4xl font-mono font-bold text-foreground">
                      {formatCurrency(data.marketData.price)}
                    </div>
                    <div className={cn(
                      "flex items-center gap-1 font-medium mt-1",
                      data.marketData.changePercent24h >= 0 ? "text-bullish" : "text-bearish"
                    )}>
                      {data.marketData.changePercent24h >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                      {formatPercent(data.marketData.changePercent24h)}
                      <span className="text-muted-foreground text-sm ml-1">24h</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-muted-foreground mb-1">24h Turnover ({data.marketData.turnoverUnit})</div>
                    <div className="font-mono font-medium">{formatCurrency(data.marketData.turnover24h, 0)}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 rounded-lg bg-secondary/50 border border-border">
                    <div className="text-xs text-muted-foreground mb-1">Trend Structure</div>
                    <div className="font-medium capitalize flex items-center gap-2">
                      <Layers className="w-4 h-4 text-primary" />
                      {data.trendAnalysis.primaryTrend.replace('_', ' ')}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-secondary/50 border border-border">
                    <div className="text-xs text-muted-foreground mb-1">Risk Profile</div>
                    <div className="font-medium capitalize flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-warning" />
                      {data.riskAssessment.riskLevel.replace('_', ' ')}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </div>

        {/* Detailed Analysis Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          
          {/* Indicators */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }}>
            <Card className="h-full">
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Activity className="w-4 h-4" /> Technicals
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-border">
                  <div className="p-4 flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">RSI (14)</span>
                    <span className={cn(
                      "font-mono font-medium",
                      data.indicators.rsi > 70 ? "text-bearish" : data.indicators.rsi < 30 ? "text-bullish" : "text-foreground"
                    )}>{data.indicators.rsi.toFixed(2)}</span>
                  </div>
                  <div className="p-4 flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">MACD</span>
                    <span className={cn(
                      "font-mono font-medium",
                      data.indicators.macd.histogram > 0 ? "text-bullish" : "text-bearish"
                    )}>{data.indicators.macd.histogram.toFixed(4)}</span>
                  </div>
                  <div className="p-4 flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Stoch (K/D)</span>
                    <span className="font-mono font-medium">
                      {data.indicators.stochastic.k.toFixed(1)} / {data.indicators.stochastic.d.toFixed(1)}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Key Levels (S/R) */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }}>
            <Card className="h-full">
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Crosshair className="w-4 h-4" /> Key Levels
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-border">
                  {data.supportResistance.resistanceLevels.slice(0, 2).map((res, i) => (
                    <div key={`res-${i}`} className="p-3 flex justify-between items-center bg-bearish/5">
                      <span className="text-xs font-medium text-bearish">Resistance {i+1}</span>
                      <span className="font-mono text-sm">{formatCurrency(res.price)}</span>
                    </div>
                  ))}
                  <div className="p-2 text-center bg-secondary/30">
                    <span className="text-xs text-muted-foreground font-mono">Current: {formatCurrency(data.marketData.price)}</span>
                  </div>
                  {data.supportResistance.supportLevels.slice(0, 2).map((sup, i) => (
                    <div key={`sup-${i}`} className="p-3 flex justify-between items-center bg-bullish/5">
                      <span className="text-xs font-medium text-bullish">Support {i+1}</span>
                      <span className="font-mono text-sm">{formatCurrency(sup.price)}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Signal Reasons */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.8 }}>
            <Card className="h-full bg-secondary/20">
              <CardHeader className="py-3 px-4 border-none">
                <CardTitle className="text-sm">Analysis Factors</CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-4 pt-0 space-y-4">
                <div>
                  <div className="text-xs text-muted-foreground mb-2">Confluence</div>
                  <ul className="space-y-1.5">
                    {data.signal.reasons.slice(0, 3).map((r, i) => (
                      <li key={i} className="text-sm flex gap-2 items-start">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span className="text-foreground/90 leading-tight">{r}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                
                {data.signal.warnings.length > 0 && (
                  <div className="pt-3 border-t border-border">
                    <div className="text-xs text-warning mb-2 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" /> Risk Factors
                    </div>
                    <ul className="space-y-1.5">
                      {data.signal.warnings.slice(0, 2).map((w, i) => (
                        <li key={i} className="text-sm flex gap-2 items-start text-muted-foreground">
                          <span className="text-warning text-xs mt-0.5">•</span>
                          <span className="leading-tight">{w}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>

        </div>
      </div>
    </div>
  );
}
