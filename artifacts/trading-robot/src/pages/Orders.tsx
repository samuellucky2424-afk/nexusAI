import { useQueryClient } from "@tanstack/react-query";
import { Activity, KeyRound, ListOrdered, XCircle } from "lucide-react";

import {
  getGetPaperOrdersQueryKey,
  getGetTestnetOrdersQueryKey,
  useClosePaperOrder,
  useGetPaperOrders,
  useGetTestnetOrders,
} from "@workspace/api-client-react";
import { Badge } from "@/components/ui/TradingBadge";
import { Card } from "@/components/ui/TradingCard";
import { formatCurrency } from "@/lib/utils";

export default function Orders() {
  const queryClient = useQueryClient();
  const paper = useGetPaperOrders({ limit: 100 });
  const testnet = useGetTestnetOrders({ limit: 100 });
  const closePaper = useClosePaperOrder({
    mutation: {
      onSuccess: () => void queryClient.invalidateQueries({ queryKey: getGetPaperOrdersQueryKey({ limit: 100 }) }),
    },
  });
  const missingKey = paper.error?.message.includes("401") || testnet.error?.message.includes("401");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-display font-bold"><ListOrdered className="h-6 w-6 text-primary" /> Order Ledger</h1>
        <p className="text-sm text-muted-foreground">Persistent paper and Bybit testnet states. No mainnet order mode exists.</p>
      </div>
      {missingKey && <div className="flex gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-warning"><KeyRound className="h-5 w-5" /><p className="text-sm">Store the administrative session key in Configuration to view protected order data.</p></div>}
      <OrderSection title="Paper orders" loading={paper.isLoading} error={paper.error?.message} rows={(paper.data ?? []).map((order) => ({
        id: order.id,
        symbol: order.symbol,
        side: order.side,
        quantity: order.quantity,
        notional: order.entryPrice * order.quantity,
        status: order.status,
        pnl: order.realizedPnl ?? null,
        createdAt: order.openedAt,
        canClose: order.status === "open",
      }))} onClose={(id) => closePaper.mutate({ id })} closing={closePaper.isPending} />
      <OrderSection title="Bybit testnet orders" loading={testnet.isLoading} error={testnet.error?.message} rows={(testnet.data ?? []).map((order) => ({
        id: order.id,
        symbol: order.symbol,
        side: order.side,
        quantity: order.quantity,
        notional: order.estimatedNotional,
        status: order.status,
        pnl: order.realizedPnl ?? null,
        createdAt: order.createdAt,
        canClose: false,
      }))} />
    </div>
  );
}

interface OrderRow {
  id: string;
  symbol: string;
  side: string;
  quantity: number;
  notional: number;
  status: string;
  pnl: number | null;
  createdAt: string;
  canClose: boolean;
}

function OrderSection({ title, rows, loading, error, onClose, closing }: { title: string; rows: OrderRow[]; loading: boolean; error?: string; onClose?: (id: string) => void; closing?: boolean }) {
  return <Card className="overflow-hidden">
    <div className="border-b border-border px-5 py-4 font-semibold">{title}</div>
    {loading ? <div className="flex items-center gap-2 p-6 text-muted-foreground"><Activity className="h-4 w-4 animate-spin" /> Loading...</div>
      : error ? <div className="p-6 text-sm text-destructive">{error}</div>
        : rows.length === 0 ? <div className="p-6 text-sm text-muted-foreground">No orders recorded.</div>
          : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-secondary/50 text-xs uppercase text-muted-foreground"><tr><th className="px-5 py-3">Created</th><th className="px-5 py-3">Pair</th><th className="px-5 py-3">Side</th><th className="px-5 py-3">Quantity</th><th className="px-5 py-3">Notional</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">PnL</th><th className="px-5 py-3" /></tr></thead><tbody className="divide-y divide-border">{rows.map((row) => <tr key={row.id}><td className="px-5 py-3 font-mono text-xs">{new Date(row.createdAt).toLocaleString()}</td><td className="px-5 py-3 font-medium">{row.symbol}</td><td className="px-5 py-3">{row.side}</td><td className="px-5 py-3 font-mono">{row.quantity}</td><td className="px-5 py-3 font-mono">{formatCurrency(row.notional)}</td><td className="px-5 py-3"><Badge variant={row.status === "open" || row.status === "Filled" ? "warning" : "neutral"}>{row.status}</Badge></td><td className="px-5 py-3 font-mono">{row.pnl == null ? "—" : formatCurrency(row.pnl)}</td><td className="px-5 py-3">{row.canClose && onClose && <button disabled={closing} onClick={() => onClose(row.id)} className="flex items-center gap-1 text-xs text-destructive disabled:opacity-50"><XCircle className="h-4 w-4" /> Close</button>}</td></tr>)}</tbody></table></div>}
  </Card>;
}
