import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface BadgeProps {
  children: ReactNode;
  variant?: 'default' | 'bullish' | 'bearish' | 'warning' | 'neutral' | 'outline';
  className?: string;
}

export function Badge({ children, variant = 'default', className }: BadgeProps) {
  const variants = {
    default: "bg-primary/15 text-primary border-primary/20",
    bullish: "bg-bullish-muted text-bullish border-bullish/20 shadow-[0_0_10px_rgba(0,255,0,0.1)]",
    bearish: "bg-bearish-muted text-bearish border-bearish/20 shadow-[0_0_10px_rgba(255,0,0,0.1)]",
    warning: "bg-warning/15 text-warning border-warning/20",
    neutral: "bg-secondary text-foreground border-border",
    outline: "bg-transparent border-border text-muted-foreground"
  };

  return (
    <span className={cn(
      "px-2.5 py-0.5 rounded-md text-xs font-semibold uppercase tracking-wider border inline-flex items-center",
      variants[variant],
      className
    )}>
      {children}
    </span>
  );
}
