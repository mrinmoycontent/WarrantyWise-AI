/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  ShieldCheck,
  LayoutDashboard,
  Package,
  FileScan,
  Sparkles,
  BookOpenText,
  Clock,
  Wrench,
  Bell,
  Settings,
  Plus,
  ExternalLink,
} from "lucide-react";
import type { UserProfile } from "../types/warranty.ts";

export type NavView =
  | "landing"
  | "dashboard"
  | "products"
  | "add-product"
  | "extraction"
  | "warranty-intelligence"
  | "claim-copilot"
  | "claim-history"
  | "service-history"
  | "notifications"
  | "settings";

interface SidebarProps {
  currentView: NavView;
  onNavigate: (view: NavView) => void;
  unreadCount: number;
  user: UserProfile;
  onOpenAuth: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentView,
  onNavigate,
  unreadCount,
  user,
  onOpenAuth,
}) => {
  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "products", label: "Products & Warranties", icon: Package },
    {
      id: "extraction",
      label: "Document Scanner",
      icon: FileScan,
      highlight: true,
      tag: "Gemini Vision",
    },
    {
      id: "claim-copilot",
      label: "Claim Copilot",
      icon: Sparkles,
      highlight: true,
      tag: "AI Reasoning",
    },
    {
      id: "warranty-intelligence",
      label: "Warranty Intelligence",
      icon: BookOpenText,
    },
    { id: "claim-history", label: "Claims Vault", icon: Clock },
    { id: "service-history", label: "Service History", icon: Wrench },
    {
      id: "notifications",
      label: "Reminders & Alerts",
      icon: Bell,
      badge: unreadCount > 0 ? unreadCount : undefined,
    },
    { id: "settings", label: "Settings & Privacy", icon: Settings },
  ];

  return (
    <aside className="hidden lg:flex flex-col w-64 bg-slate-900 text-slate-200 border-r border-slate-800 shrink-0 select-none">
      {/* Brand Header */}
      <div className="p-5 border-b border-slate-800">
        <button
          onClick={() => onNavigate("landing")}
          className="flex items-center gap-3 text-left group w-full"
        >
          <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20 group-hover:scale-105 transition-transform">
            <ShieldCheck className="w-6 h-6 stroke-[2.2]" />
          </div>
          <div>
            <div className="font-bold text-white text-base tracking-tight flex items-center gap-1.5">
              <span>WarrantyWise</span>
              <span className="text-[10px] font-semibold tracking-wider text-blue-400 uppercase bg-blue-950/80 px-1.5 py-0.5 rounded border border-blue-800/60">
                AI
              </span>
            </div>
            <div className="text-xs text-slate-400">Claims & Protection Engine</div>
          </div>
        </button>
      </div>

      {/* Quick Action Button */}
      <div className="px-4 pt-4 pb-2">
        <button
          onClick={() => onNavigate("extraction")}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-medium text-xs shadow-sm transition-colors cursor-pointer"
        >
          <FileScan className="w-4 h-4" />
          <span>Upload Document</span>
        </button>
      </div>

      {/* Navigation List */}
      <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
        <div className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Main Menu
        </div>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id as NavView)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer ${
                isActive
                  ? "bg-blue-600/20 text-white border border-blue-500/30"
                  : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? "text-blue-400" : "text-slate-400"
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </div>
              {item.badge !== undefined && (
                <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold bg-blue-600 text-white rounded-full">
                  {item.badge}
                </span>
              )}
              {item.tag && !item.badge && (
                <span className="text-[9px] uppercase tracking-wider text-blue-300 bg-blue-950 px-1.5 py-0.5 rounded border border-blue-800/50">
                  {item.tag}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* User / Authentication Footer */}
      <div className="p-3 border-t border-slate-800 bg-slate-950/60">
        <button
          onClick={onOpenAuth}
          className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-slate-800/60 transition-colors text-left group"
        >
          <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-xs text-blue-400 group-hover:border-blue-500 transition-colors">
            {user.displayName.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-semibold text-slate-200 truncate">
              {user.displayName}
            </div>
            <div className="text-[11px] text-slate-400 truncate">{user.email}</div>
          </div>
          <ExternalLink className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300" />
        </button>
      </div>
    </aside>
  );
};
