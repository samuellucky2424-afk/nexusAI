import { useEffect, useState } from "react";
import {
  AlertCircle,
  KeyRound,
  Save,
  Settings as SettingsIcon,
  ShieldAlert,
} from "lucide-react";

import {
  getGetAutomationStatusQueryKey,
  type RobotConfig,
  useGetAutomationStatus,
  useGetConfig,
  useUpdateConfig,
} from "@workspace/api-client-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/TradingCard";
import { useToast } from "@/hooks/use-toast";

const inputClass =
  "w-full rounded-xl border border-border bg-background px-4 py-2.5 font-mono text-foreground transition-colors focus:border-primary focus:outline-none";

export default function Settings() {
  const { data: config, isLoading } = useGetConfig();
  const { data: automationStatus } = useGetAutomationStatus({
    query: {
      queryKey: getGetAutomationStatusQueryKey(),
      refetchInterval: 10_000,
    },
  });
  const updateMutation = useUpdateConfig();
  const { toast } = useToast();
  const [formData, setFormData] = useState<RobotConfig | null>(null);
  const [apiKey, setApiKey] = useState(
    () => window.sessionStorage.getItem("nexus-api-key") ?? "",
  );

  useEffect(() => {
    if (config) setFormData(config);
  }, [config]);

  const storeApiKey = () => {
    const trimmed = apiKey.trim();
    if (trimmed) window.sessionStorage.setItem("nexus-api-key", trimmed);
    else window.sessionStorage.removeItem("nexus-api-key");
    toast({
      title: trimmed ? "Session key stored" : "Session key cleared",
      description: "The key remains only in this browser tab session.",
    });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!formData) return;
    updateMutation.mutate(
      { data: formData },
      {
        onSuccess: (saved) => {
          setFormData(saved);
          toast({
            title: "Configuration saved",
            description: "The validated robot configuration was persisted.",
          });
        },
        onError: (error) =>
          toast({
            title: "Update failed",
            description: error.message,
            variant: "destructive",
          }),
      },
    );
  };

  const updateNumber = (name: keyof RobotConfig, value: string) => {
    setFormData((previous) =>
      previous ? { ...previous, [name]: Number(value) } : previous,
    );
  };

  const updateBoolean = (name: keyof RobotConfig, value: boolean) => {
    setFormData((previous) =>
      previous ? { ...previous, [name]: value } : previous,
    );
  };

  if (isLoading || !formData)
    return (
      <div className="p-8 text-center text-muted-foreground">
        Loading configuration...
      </div>
    );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-display font-bold">
          <SettingsIcon className="h-6 w-6 text-primary" /> System Configuration
        </h1>
        <p className="text-sm text-muted-foreground">
          Conservative risk controls for rule-based crypto analysis and
          non-mainnet execution.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" /> Administrative session key
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-3">
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              className={inputClass}
              autoComplete="off"
              placeholder="NEXUS_API_KEY"
            />
            <button
              type="button"
              onClick={storeApiKey}
              className="rounded-xl bg-secondary px-5 font-medium hover:bg-secondary/80"
            >
              Store
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Required for pipeline writes, configuration changes, backtests, and
            orders. Stored in sessionStorage only; never add an exchange secret
            here.
          </p>
        </CardContent>
      </Card>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card glow={formData.killSwitch ? "warning" : "none"}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4" /> Execution safety
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <label className="space-y-2 text-sm">
              Execution mode
              <select
                value={formData.executionMode}
                onChange={(event) =>
                  setFormData({
                    ...formData,
                    executionMode: event.target
                      .value as RobotConfig["executionMode"],
                    balanceSource:
                      event.target.value === "testnet"
                        ? "testnet"
                        : formData.balanceSource,
                  })
                }
                className={inputClass}
              >
                <option value="disabled">Disabled</option>
                <option value="paper">Paper</option>
                <option value="testnet">Bybit testnet</option>
              </select>
            </label>
            <label className="space-y-2 text-sm">
              Balance source
              <select
                value={formData.balanceSource}
                disabled={formData.executionMode === "testnet"}
                onChange={(event) =>
                  setFormData({
                    ...formData,
                    balanceSource: event.target
                      .value as RobotConfig["balanceSource"],
                  })
                }
                className={inputClass}
              >
                <option value="configured">Configured balance</option>
                <option value="testnet">Bybit testnet equity</option>
              </select>
            </label>
            <label className="flex items-center justify-between rounded-xl border border-warning/30 bg-warning/10 p-4 md:col-span-2">
              <span>
                <span className="block font-medium">Kill switch</span>
                <span className="text-xs text-muted-foreground">
                  When enabled, every paper and testnet order is blocked.
                </span>
              </span>
              <input
                type="checkbox"
                checked={formData.killSwitch}
                onChange={(event) =>
                  updateBoolean("killSwitch", event.target.checked)
                }
                className="h-5 w-5"
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-border p-4 md:col-span-2">
              <span>
                <span className="block font-medium">
                  10-second automatic BUY scanner
                </span>
                <span className="text-xs text-muted-foreground">
                  Scans every robot-supported Spot pair and may place only a
                  qualifying BUY on paper or Bybit Testnet. Closed-candle
                  idempotency prevents duplicate orders.
                </span>
              </span>
              <input
                type="checkbox"
                checked={formData.autoTrading}
                onChange={(event) =>
                  updateBoolean("autoTrading", event.target.checked)
                }
                className="h-5 w-5"
              />
            </label>
          </CardContent>
        </Card>

        <Card glow={automationStatus?.enabled ? "bullish" : "none"}>
          <CardHeader>
            <CardTitle>Automatic scanner status</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
            <StatusValue
              label="State"
              value={
                automationStatus?.enabled
                  ? automationStatus.running
                    ? "Scanning"
                    : "Armed"
                  : "Off"
              }
            />
            <StatusValue
              label="Interval"
              value={
                automationStatus
                  ? `${automationStatus.intervalMs / 1_000}s`
                  : "—"
              }
            />
            <StatusValue
              label="Pairs"
              value={
                automationStatus ? String(automationStatus.symbols.length) : "—"
              }
            />
            <StatusValue label="Mode" value={automationStatus?.mode ?? "—"} />
            <StatusValue
              label="Last scanned"
              value={
                automationStatus?.lastCycle
                  ? String(automationStatus.lastCycle.scannedSymbols)
                  : "—"
              }
            />
            <StatusValue
              label="Good BUYs"
              value={
                automationStatus?.lastCycle
                  ? String(automationStatus.lastCycle.actionableBuys)
                  : "—"
              }
            />
            <StatusValue
              label="Orders placed"
              value={
                automationStatus?.lastCycle
                  ? String(automationStatus.lastCycle.ordersPlaced)
                  : "—"
              }
            />
            <StatusValue
              label="Cycle errors"
              value={
                automationStatus?.lastCycle
                  ? String(automationStatus.lastCycle.errors.length)
                  : "—"
              }
            />
            <p className="col-span-2 text-xs text-muted-foreground md:col-span-4">
              BUY-only, maximum {automationStatus?.maxSpreadBps ?? 25} bps
              spread, at most {automationStatus?.maxOrdersPerCycle ?? 1} new
              order per cycle, and one idempotency key per pair/timeframe/closed
              candle.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Risk limits</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <NumberField
              label="Configured balance (USDT)"
              value={formData.accountBalance}
              onChange={(value) => updateNumber("accountBalance", value)}
              step="1"
            />
            <NumberField
              label="Risk per trade (%)"
              value={formData.riskPerTrade}
              onChange={(value) => updateNumber("riskPerTrade", value)}
              step="0.1"
            />
            <NumberField
              label="Maximum open trades"
              value={formData.maxOpenTrades}
              onChange={(value) => updateNumber("maxOpenTrades", value)}
              step="1"
            />
            <NumberField
              label="Per-trade allocation (0.02 = 2%)"
              value={formData.maxTradeAllocation}
              onChange={(value) => updateNumber("maxTradeAllocation", value)}
              step="0.005"
              note="Caps one BUY independently of the total portfolio limit."
            />
            <NumberField
              label="Total portfolio allocation (0.20 = 20%)"
              value={formData.maxPortfolioAllocation}
              onChange={(value) =>
                updateNumber("maxPortfolioAllocation", value)
              }
              step="0.01"
            />
            <NumberField
              label="Daily loss limit (%)"
              value={formData.maxDailyLoss}
              onChange={(value) => updateNumber("maxDailyLoss", value)}
              step="0.1"
            />
            <NumberField
              label="Estimated fee (bps/side)"
              value={formData.feeRateBps}
              onChange={(value) => updateNumber("feeRateBps", value)}
              step="1"
            />
            <NumberField
              label="Estimated slippage (bps/side)"
              value={formData.slippageBps}
              onChange={(value) => updateNumber("slippageBps", value)}
              step="1"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Signal rules</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <NumberField
              label="Minimum absolute rule score"
              value={formData.minConfidence}
              onChange={(value) => updateNumber("minConfidence", value)}
              step="1"
              note="This is a transparent rule score, not a calibrated win probability."
            />
            <NumberField
              label="ATR stop multiplier"
              value={formData.atrMultiplier}
              onChange={(value) => updateNumber("atrMultiplier", value)}
              step="0.1"
            />
            <NumberField
              label="RSI overbought"
              value={formData.rsiOverbought}
              onChange={(value) => updateNumber("rsiOverbought", value)}
              step="1"
            />
            <NumberField
              label="RSI oversold"
              value={formData.rsiOversold}
              onChange={(value) => updateNumber("rsiOversold", value)}
              step="1"
            />
          </CardContent>
        </Card>

        {formData.executionMode !== "disabled" && !formData.killSwitch && (
          <div className="flex gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-warning">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="text-sm">
              Execution is armed for {formData.executionMode}. Signals and
              backtests are experimental evidence, never a guarantee of profit.
            </p>
          </div>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={updateMutation.isPending}
            className="flex items-center gap-2 rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-50"
          >
            <Save className="h-5 w-5" />
            {updateMutation.isPending
              ? "Saving..."
              : "Save validated configuration"}
          </button>
        </div>
      </form>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  step,
  note,
}: {
  label: string;
  value: number;
  onChange: (value: string) => void;
  step: string;
  note?: string;
}) {
  return (
    <label className="space-y-2 text-sm">
      {label}
      <input
        type="number"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        step={step}
        className={inputClass}
      />
      {note && (
        <span className="block text-xs text-muted-foreground">{note}</span>
      )}
    </label>
  );
}

function StatusValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border p-3">
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className="font-mono font-semibold">{value}</span>
    </div>
  );
}
