/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import type { LucideIcon } from "lucide-react";

interface StatCardProps {
  label: string;
  value: number | string;
  subtext?: string;
  icon: LucideIcon;
  variant?: "default" | "success" | "warning" | "danger" | "info";
  onClick?: () => void;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subtext,
  icon: Icon,
  variant = "default",
  onClick,
}) => {
  const getVariantStyles = () => {
    switch (variant) {
      case "success":
        return {
          iconBg: "bg-emerald-50 text-emerald-600 border-emerald-100",
          valColor: "text-slate-900",
        };
      case "warning":
        return {
          iconBg: "bg-amber-50 text-amber-600 border-amber-100",
          valColor: "text-slate-900",
        };
      case "danger":
        return {
          iconBg: "bg-rose-50 text-rose-600 border-rose-100",
          valColor: "text-slate-900",
        };
      case "info":
        return {
          iconBg: "bg-blue-50 text-blue-600 border-blue-100",
          valColor: "text-slate-900",
        };
      default:
        return {
          iconBg: "bg-slate-100 text-slate-600 border-slate-200",
          valColor: "text-slate-900",
        };
    }
  };

  const styles = getVariantStyles();

  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs transition-all ${
        onClick ? "hover:border-slate-300 hover:shadow-sm cursor-pointer" : ""
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
          {label}
        </span>
        <div
          className={`w-9 h-9 rounded-lg border flex items-center justify-center ${styles.iconBg}`}
        >
          <Icon className="w-4 h-4" />
        </div>
      </div>
      <div className="mt-3">
        <div className={`text-2xl font-bold font-mono tabular-nums ${styles.valColor}`}>
          {value}
        </div>
        {subtext && <div className="mt-1 text-xs text-slate-500">{subtext}</div>}
      </div>
    </div>
  );
};
