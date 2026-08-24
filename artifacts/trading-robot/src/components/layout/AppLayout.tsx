import { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { 
  Activity, 
  LineChart, 
  History, 
  Settings, 
  Terminal,
  Bot,
  ListOrdered,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getReadinessCheckQueryKey, useReadinessCheck } from "@workspace/api-client-react";

const NAV_ITEMS = [
  { path: "/", label: "Terminal", icon: Terminal },
  { path: "/watchlist", label: "Watchlist", icon: Activity },
  { path: "/history", label: "Signal History", icon: History },
  { path: "/orders", label: "Order Ledger", icon: ListOrdered },
  { path: "/settings", label: "Configuration", icon: Settings },
];

export function AppLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const readiness = useReadinessCheck({ query: { queryKey: getReadinessCheckQueryKey(), refetchInterval: 30_000, retry: 1 } });
  const isReady = readiness.data?.status === "ready";

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Sidebar */}
      <aside className="w-64 flex-shrink-0 flex flex-col border-r border-border bg-card/50 backdrop-blur-sm z-20">
        <div className="h-16 flex items-center px-6 border-b border-border">
          <div className="flex items-center gap-3 text-primary">
            <div className="p-2 rounded-xl bg-primary/10 border border-primary/20 shadow-[0_0_15px_rgba(0,100,255,0.2)]">
              <Bot className="w-5 h-5" />
            </div>
            <span className="font-display font-bold text-lg text-foreground tracking-wide">
              NEXUS<span className="text-primary">AI</span>
            </span>
          </div>
        </div>

        <nav className="flex-1 py-6 px-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const isActive = location === item.path;
            const Icon = item.icon;
            
            return (
              <Link 
                key={item.path} 
                href={item.path}
                className={cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 group relative",
                  isActive 
                    ? "bg-primary/10 text-primary font-medium" 
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                {isActive && (
                  <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-primary rounded-r-full shadow-[0_0_10px_rgba(0,100,255,0.5)]" />
                )}
                <Icon className={cn(
                  "w-5 h-5 transition-colors",
                  isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                )} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-border">
          <div className="px-4 py-3 rounded-xl bg-secondary/50 border border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className={cn("h-2 w-2 rounded-full", isReady ? "bg-bullish shadow-[0_0_8px_rgba(0,255,0,0.6)]" : "bg-destructive")} />
              <span className="text-xs text-muted-foreground font-mono">{isReady ? `Ready · ${readiness.data?.executionEnvironment}` : readiness.isLoading ? "Checking..." : "Not ready"}</span>
            </div>
            <Activity className="w-4 h-4 text-muted-foreground" />
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Subtle glow effect behind content */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-primary/5 rounded-full blur-[120px] pointer-events-none" />
        
        <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8 z-10">
          <div className="max-w-7xl mx-auto h-full">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
