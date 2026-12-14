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
  Scale,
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
  | "settings"
  | "legal";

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
  const navGroups: Array<{
    title: string;
    items: Array<{ id: NavView; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }>;
  }> = [
    {
      title: "Overview",
      items: [
        { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
        { id: "products", label: "My Products", icon: Package },
        { id: "warranty-intelligence", label: "Warranty Details", icon: BookOpenText },
      ],
    },
    {
      title: "Workflows",
      items: [
        { id: "extraction", label: "Document Scanner", icon: FileScan },
        { id: "claim-copilot", label: "Claim Copilot", icon: Sparkles },
        { id: "claim-history", label: "Claim History", icon: Clock },
        { id: "service-history", label: "Service History", icon: Wrench },
      ],
    },
    {
      title: "Account & Trust",
      items: [
        {
          id: "notifications",
          label: "Alerts",
          icon: Bell,
          badge: unreadCount > 0 ? unreadCount : undefined,
        },
        { id: "settings", label: "Settings & Privacy", icon: Settings },
        { id: "legal", label: "Privacy & Legal", icon: Scale },
      ],
    },
  ];

  return (
    <aside className="hidden lg:flex flex-col w-60 bg-[#0B132B] text-slate-200 border-r border-[#1E2947] shrink-0 select-none">
      {/* Brand Header */}
      <div className="px-5 py-4 border-b border-[#1E2947]">
        <button
          type="button"
          onClick={() => onNavigate("landing")}
          className="flex items-center gap-2.5 text-left group w-full cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-[#0F766E] flex items-center justify-center text-white">
            <ShieldCheck className="w-4 h-4 stroke-[2.2]" />
          </div>
          <div>
            <div className="font-bold text-white text-sm tracking-tight">
              WarrantyWise AI
            </div>
            <div className="text-[11px] text-slate-400">Warranty &amp; Claims Vault</div>
          </div>
        </button>
      </div>

      {/* Primary Action */}
      <div className="px-4 pt-4 pb-2">
        <button
          type="button"
          onClick={() => onNavigate("extraction")}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg font-semibold text-xs transition-colors cursor-pointer"
        >
          <FileScan className="w-3.5 h-3.5" />
          <span>Upload Document</span>
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav aria-label="Workspace navigation" className="flex-1 px-3 py-3 space-y-5 overflow-y-auto">
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              {group.title}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive =
                currentView === item.id ||
                (item.id === "products" && currentView === "add-product");
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors text-left cursor-pointer ${
                    isActive
                      ? "bg-white/10 text-white border-l-2 border-[#0D9488]"
                      : "text-slate-300 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? "text-[#2DD4BF]" : "text-slate-400"
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.badge !== undefined && (
                    <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold bg-[#0F766E] text-white rounded-md">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Account Footer */}
      <div className="p-3 border-t border-[#1E2947] bg-[#080E20]">
        <button
          type="button"
          onClick={onOpenAuth}
          className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-white/5 transition-colors text-left group cursor-pointer"
        >
          <div className="w-8 h-8 rounded-full bg-[#162145] border border-[#2C3E6B] flex items-center justify-center font-semibold text-xs text-slate-100 shrink-0">
            {(user.displayName || "G").charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-semibold text-slate-100 truncate">
              {user.displayName}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {user.email || "Sign in or register"}
            </div>
          </div>
          <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-200 shrink-0" />
        </button>
      </div>
    </aside>
  );
};
