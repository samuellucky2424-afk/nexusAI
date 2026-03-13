import { useState, useEffect } from "react";
import { useGetConfig, useUpdateConfig } from "@workspace/api-client-react";
import type { RobotConfig } from "@workspace/api-client-react/src/generated/api.schemas";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Settings as SettingsIcon, Save, AlertCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

export default function Settings() {
  const { data: config, isLoading } = useGetConfig();
  const updateMutation = useUpdateConfig();
  const { toast } = useToast();
  
  const [formData, setFormData] = useState<RobotConfig | null>(null);

  useEffect(() => {
    if (config) {
      setFormData(config);
    }
  }, [config]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData) return;
    
    updateMutation.mutate(
      { data: formData },
      {
        onSuccess: () => {
          toast({
            title: "Configuration Saved",
            description: "Robot parameters have been updated successfully.",
          });
        },
        onError: () => {
          toast({
            title: "Update Failed",
            description: "Could not save configuration. Please try again.",
            variant: "destructive"
          });
        }
      }
    );
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    
    setFormData(prev => {
      if (!prev) return prev;
      
      let parsedValue: any = value;
      if (type === 'number') parsedValue = Number(value);
      if (type === 'checkbox') parsedValue = (e.target as HTMLInputElement).checked;

      return { ...prev, [name]: parsedValue };
    });
  };

  if (isLoading || !formData) {
    return <div className="p-8 text-center text-muted-foreground">Loading configuration...</div>;
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-bold text-foreground flex items-center gap-2">
            <SettingsIcon className="w-6 h-6 text-primary" /> System Configuration
          </h1>
          <p className="text-sm text-muted-foreground">Adjust AI and risk management parameters</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Risk Management</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Account Balance ($)</label>
                <input 
                  type="number" 
                  name="accountBalance"
                  value={formData.accountBalance}
                  onChange={handleChange}
                  className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:border-primary transition-colors font-mono"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Risk Per Trade (%)</label>
                <input 
                  type="number" 
                  step="0.1"
                  name="riskPerTrade"
                  value={formData.riskPerTrade}
                  onChange={handleChange}
                  className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:border-primary transition-colors font-mono"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Max Open Trades</label>
                <input 
                  type="number" 
                  name="maxOpenTrades"
                  value={formData.maxOpenTrades}
                  onChange={handleChange}
                  className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:border-primary transition-colors font-mono"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Signal Generation</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Min Confidence Threshold (%)</label>
                <input 
                  type="number" 
                  name="minConfidence"
                  value={formData.minConfidence}
                  onChange={handleChange}
                  className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:border-primary transition-colors font-mono"
                />
                <p className="text-xs text-muted-foreground">Signals below this confidence will be filtered</p>
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">ATR Multiplier (Stop Loss)</label>
                <input 
                  type="number" 
                  step="0.1"
                  name="atrMultiplier"
                  value={formData.atrMultiplier}
                  onChange={handleChange}
                  className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:border-primary transition-colors font-mono"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Execution Automation</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between p-4 rounded-xl border border-border bg-secondary/30">
              <div>
                <div className="font-medium text-foreground mb-1">Auto Trading</div>
                <div className="text-sm text-muted-foreground">Allow the robot to execute trades automatically based on signals.</div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input 
                  type="checkbox" 
                  name="autoTrading"
                  checked={formData.autoTrading}
                  onChange={handleChange}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-secondary peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>
            
            {formData.autoTrading && (
              <div className="flex gap-3 items-start p-4 rounded-xl bg-warning/10 border border-warning/20 text-warning">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <p className="text-sm leading-relaxed">
                  Warning: Auto trading is enabled. The system will automatically place orders on connected exchange accounts when high-confidence signals are generated. Ensure your risk parameters are correct.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={updateMutation.isPending}
            className="flex items-center gap-2 px-6 py-3 rounded-xl font-semibold bg-primary text-primary-foreground shadow-[0_0_15px_rgba(0,100,255,0.3)] hover:shadow-[0_0_25px_rgba(0,100,255,0.5)] transition-all hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-50"
          >
            <Save className="w-5 h-5" />
            {updateMutation.isPending ? "Saving..." : "Save Configuration"}
          </button>
        </div>
      </form>
    </div>
  );
}
