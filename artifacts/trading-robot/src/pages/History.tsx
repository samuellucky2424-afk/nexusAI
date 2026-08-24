import { useState } from "react";
import { type Symbol, useGetSignalHistory } from "@workspace/api-client-react";
import { Card } from "@/components/ui/TradingCard";
import { Badge } from "@/components/ui/TradingBadge";
import { History as HistoryIcon, ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import { format } from "date-fns";

export default function History() {
  const [symbolFilter, setSymbolFilter] = useState<Symbol>("BTC/USDT");
  const { data: history, isLoading } = useGetSignalHistory({ symbol: symbolFilter, limit: 50 });

  return (
    <div className="space-y-6 h-full flex flex-col">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-bold text-foreground flex items-center gap-2">
            <HistoryIcon className="w-6 h-6 text-primary" /> Signal History
          </h1>
          <p className="text-sm text-muted-foreground">Persisted pipeline signals; pending means no verified outcome is recorded</p>
        </div>
        
        <select 
          value={symbolFilter}
          onChange={(e) => setSymbolFilter(e.target.value as Symbol)}
          className="bg-secondary border border-border rounded-xl px-4 py-2 text-foreground focus:outline-none focus:border-primary transition-all font-mono text-sm"
        >
          <option value="BTC/USDT">BTC/USDT</option>
          <option value="ETH/USDT">ETH/USDT</option>
          <option value="SOL/USDT">SOL/USDT</option>
          <option value="XRP/USDT">XRP/USDT</option>
          <option value="DOT/USDT">DOT/USDT</option>
          <option value="TRX/USDT">TRX/USDT</option>
        </select>
      </div>

      <Card className="flex-1 overflow-hidden flex flex-col">
        <div className="overflow-x-auto flex-1">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-muted-foreground uppercase bg-secondary/50 sticky top-0 z-10 backdrop-blur-sm">
              <tr>
                <th className="px-6 py-4 font-medium">Date</th>
                <th className="px-6 py-4 font-medium">Symbol/TF</th>
                <th className="px-6 py-4 font-medium">Signal</th>
                <th className="px-6 py-4 font-medium">Entry Price</th>
                <th className="px-6 py-4 font-medium">Outcome</th>
                <th className="px-6 py-4 font-medium text-right">PnL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr><td colSpan={6} className="px-6 py-8 text-center text-muted-foreground">Loading history...</td></tr>
              ) : history?.length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-8 text-center text-muted-foreground">No history found for {symbolFilter}</td></tr>
              ) : (
                history?.map((item) => (
                  <tr key={item.id} className="hover:bg-secondary/20 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap text-muted-foreground font-mono">
                      {format(new Date(item.createdAt), "MMM dd, HH:mm")}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap font-medium">
                      {item.symbol} <span className="text-muted-foreground font-normal ml-1">{item.timeframe}</span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <Badge variant={item.signalType === 'buy' ? 'bullish' : item.signalType === 'sell' ? 'bearish' : 'neutral'}>
                        {item.signalType}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap font-mono">
                      {formatCurrency(item.entryPrice)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 capitalize">
                        {item.outcome === 'win' && <ArrowUpRight className="w-4 h-4 text-bullish" />}
                        {item.outcome === 'loss' && <ArrowDownRight className="w-4 h-4 text-bearish" />}
                        {(item.outcome === 'pending' || item.outcome === 'expired') && <Minus className="w-4 h-4 text-muted-foreground" />}
                        <span className={cn(
                          item.outcome === 'win' ? "text-bullish" : 
                          item.outcome === 'loss' ? "text-bearish" : "text-muted-foreground"
                        )}>{item.outcome}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right font-mono font-medium">
                      {item.pnl == null ? (
                        <span className="text-muted-foreground">-</span>
                      ) : (
                        <span className={item.pnl >= 0 ? "text-bullish" : "text-bearish"}>
                          {item.pnl >= 0 ? '+' : ''}{formatCurrency(item.pnl)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
