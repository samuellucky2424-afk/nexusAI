import { getGetWatchlistQueryKey, useGetWatchlist } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/TradingCard";
import { Badge } from "@/components/ui/TradingBadge";
import { Activity, TrendingUp, TrendingDown, Clock } from "lucide-react";
import { formatCurrency, formatPercent, cn } from "@/lib/utils";
import { format } from "date-fns";

export default function Watchlist() {
  const { data: watchlist, isLoading, error } = useGetWatchlist({
    query: { queryKey: getGetWatchlistQueryKey(), refetchInterval: 30_000, refetchOnWindowFocus: true, retry: 2 },
  });

  if (isLoading) {
    return <div className="flex items-center justify-center h-full text-primary"><Activity className="w-8 h-8 animate-spin" /></div>;
  }

  if (error || !watchlist) {
    return <div className="text-destructive p-4">Failed to load watchlist</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-bold text-foreground">Market Watchlist</h1>
          <p className="text-sm text-muted-foreground">Bybit prices and closed-candle rule scores; refreshed every 30 seconds</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {watchlist.map((item) => {
          const isUp = item.changePercent24h >= 0;
          const isBullish = item.signalType === 'buy';
          const isBearish = item.signalType === 'sell';

          return (
            <Card key={item.symbol} className="hover:-translate-y-1 hover:shadow-lg transition-all duration-300">
              <CardContent className="p-5">
                <div className="flex justify-between items-start mb-4">
                  <div className="font-display font-bold text-lg">{item.symbol}</div>
                  <Badge variant={isBullish ? 'bullish' : isBearish ? 'bearish' : 'neutral'}>
                    {item.signalType.replace('_', ' ')}
                  </Badge>
                  {item.isStale && <Badge variant="warning">STALE</Badge>}
                </div>
                
                <div className="space-y-1 mb-4">
                  <div className="text-2xl font-mono font-bold">
                    {formatCurrency(item.price)}
                  </div>
                  <div className={cn(
                    "flex items-center gap-1 font-medium text-sm",
                    isUp ? "text-bullish" : "text-bearish"
                  )}>
                    {isUp ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                    {formatPercent(item.changePercent24h)}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-border/50 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1">
                    <Activity className="w-3 h-3" />
                    Rule score: {item.confidence}
                  </div>
                  <div className="flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {format(new Date(item.lastUpdated), "HH:mm:ss")}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
