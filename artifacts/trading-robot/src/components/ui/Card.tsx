import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface CardProps {
  children: ReactNode;
  className?: string;
  glow?: 'primary' | 'bullish' | 'bearish' | 'warning' | 'none';
}

export function Card({ children, className, glow = 'none' }: CardProps) {
  const glowStyles = {
    none: "",
    primary: "shadow-[0_0_15px_rgba(0,100,255,0.05)] border-primary/20",
    bullish: "shadow-[0_0_15px_rgba(0,255,0,0.05)] border-bullish/20",
    bearish: "shadow-[0_0_15px_rgba(255,0,0,0.05)] border-bearish/20",
    warning: "shadow-[0_0_15px_rgba(255,165,0,0.05)] border-warning/20",
  };

  return (
    <div className={cn(
      "bg-card border rounded-xl overflow-hidden transition-all duration-300",
      glowStyles[glow] || "border-border",
      className
    )}>
      {children}
    </div>
  );
}

export function CardHeader({ children, className }: { children: ReactNode, className?: string }) {
  return (
    <div className={cn("px-5 py-4 border-b border-border/50 bg-card/50", className)}>
      {children}
    </div>
  );
}

export function CardTitle({ children, className }: { children: ReactNode, className?: string }) {
  return (
    <h3 className={cn("font-display font-semibold text-lg text-foreground", className)}>
      {children}
    </h3>
  );
}

export function CardContent({ children, className }: { children: ReactNode, className?: string }) {
  return (
    <div className={cn("p-5", className)}>
      {children}
    </div>
  );
}
