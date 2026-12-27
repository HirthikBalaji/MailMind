import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        default: "border-black/10 bg-[#F5F5F7] text-[#1D1D1F]",
        p0: "border-red-200 bg-red-50 text-red-700",
        p1: "border-orange-200 bg-orange-50 text-orange-700",
        p2: "border-blue-200 bg-blue-50 text-blue-700",
        p3: "border-slate-200 bg-slate-50 text-slate-600",
        p4: "border-neutral-200 bg-neutral-100 text-neutral-600",
        accent: "border-[#0071E3]/20 bg-[#0071E3]/8 text-[#0071E3]",
        success: "border-emerald-200 bg-emerald-50 text-emerald-700",
        warning: "border-amber-200 bg-amber-50 text-amber-800",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export function priorityBadgeVariant(
  priority: string
): "p0" | "p1" | "p2" | "p3" | "p4" {
  switch (priority) {
    case "P0":
      return "p0";
    case "P1":
      return "p1";
    case "P2":
      return "p2";
    case "P3":
      return "p3";
    default:
      return "p4";
  }
}

export function priorityLabel(priority: string): string {
  switch (priority) {
    case "P0":
      return "Critical";
    case "P1":
      return "High";
    case "P2":
      return "Medium";
    case "P3":
      return "Low";
    default:
      return "Info";
  }
}
