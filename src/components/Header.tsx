/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { Bell, Sparkles, Plus, FileScan, CheckCircle2, Play, PowerOff, ShieldCheck } from "lucide-react";
import type { NavView } from "./Sidebar.tsx";
import type { UserProfile } from "../types/warranty.ts";

interface HeaderProps {
  currentView: NavView;
  onNavigate: (view: NavView) => void;
  unreadCount: number;
  user: UserProfile;
  geminiReady?: boolean;
  isDemoMode?: boolean;
  onToggleDemoMode?: (active: boolean) => void;
  onOpenAuth?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onNavigate,
  unreadCount,
  user,
  geminiReady = true,
  isDemoMode = false,
  onToggleDemoMode,
  onOpenAuth,
}) => {
  const getBreadcrumbs = () => {
    switch (currentView) {
      case "dashboard":
        return ["Workspace", "Dashboard"];
      case "products":
        return ["Registry", "Products & Warranties"];
      case "add-product":
        return ["Registry", "Add New Product"];
      case "extraction":
        return ["Engines", "Document Extraction"];
      case "claim-copilot":
        return ["Engines", "Autonomous Claim Copilot"];
      case "warranty-intelligence":
        return ["Intelligence", "Coverage & Clauses"];
      case "claim-history":
        return ["Vault", "Claims Vault"];
      case "service-history":
        return ["Vault", "Service History"];
      case "notifications":
        return ["System", "Alerts & Reminders"];
      case "settings":
        return ["Preferences", "Settings & Privacy"];
      case "landing":
        return ["Home", "Overview"];
      default:
        return ["Workspace", "Dashboard"];
    }
  };

  const breadcrumbs = getBreadcrumbs();

  return (
    <header className="hidden lg:flex items-center justify-between h-16 px-8 border-b border-slate-200 bg-white sticky top-0 z-20">
      {/* Breadcrumb Trail */}
      <div className="flex items-center gap-2 text-xs">
        <span className="text-slate-400 font-medium">{breadcrumbs[0]}</span>
        <span className="text-slate-300">/</span>
        <span className="text-slate-900 font-semibold tracking-tight">{breadcrumbs[1]}</span>

        {/* Quiet AI Model indicator */}
        <span className="ml-4 inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-100">
          <Sparkles className="w-3 h-3 text-blue-600" />
          <span>Gemini 3.8 Flash</span>
        </span>

        {/* Demo Mode Badge */}
        {isDemoMode && (
          <span className="ml-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
            <span>🎭 Demo Mode Active</span>
          </span>
        )}
      </div>

      {/* Right Action Zone */}
      <div className="flex items-center gap-3">
        {/* Demo Mode Presentation Toggle (Requirement 7) */}
        {onToggleDemoMode && (
          <button
            onClick={() => onToggleDemoMode(!isDemoMode)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer border ${
              isDemoMode
                ? "bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100"
                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
            title={isDemoMode ? "Exit Presentation Demo Mode" : "Switch to Presentation Demo Mode"}
          >
            {isDemoMode ? (
              <>
                <PowerOff className="w-3.5 h-3.5 text-amber-700" />
                <span>Exit Demo</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 text-slate-600" />
                <span>Demo Mode</span>
              </>
            )}
          </button>
        )}

        {/* Quick Scan Action */}
        <button
          onClick={() => onNavigate("extraction")}
          className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
        >
          <FileScan className="w-3.5 h-3.5 text-slate-600" />
          <span>Scan Document</span>
        </button>

        {/* New Claim Action */}
        <button
          onClick={() => onNavigate("claim-copilot")}
          className="flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>New Claim</span>
        </button>

        <div className="h-4 w-px bg-slate-200 mx-1" />

        {/* Notification Bell */}
        <button
          onClick={() => onNavigate("notifications")}
          className="relative p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
          aria-label="Notifications"
        >
          <Bell className="w-4 h-4" />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-blue-600 ring-2 ring-white" />
          )}
        </button>

        {/* User Account / Firebase Cloud Sync */}
        {onOpenAuth && (
          <button
            onClick={onOpenAuth}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-medium text-slate-800 transition-colors cursor-pointer border border-slate-200"
            title="Manage Firebase Account & Cloud Sync"
          >
            <div className="w-6 h-6 rounded-full bg-blue-600 text-white font-bold text-[10px] flex items-center justify-center">
              {user.displayName ? user.displayName.slice(0, 1).toUpperCase() : "U"}
            </div>
            <span className="max-w-[100px] truncate">{user.displayName ? user.displayName.split(" ")[0] : "Account"}</span>
          </button>
        )}
      </div>
    </header>
  );
};
