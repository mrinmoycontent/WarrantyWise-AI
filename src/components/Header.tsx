/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { Bell, FileScan, Plus, Play, PowerOff, Scale } from "lucide-react";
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
  const getBreadcrumbs = (): [string, string] => {
    switch (currentView) {
      case "dashboard":
        return ["Overview", "Dashboard"];
      case "products":
        return ["Registry", "My Products"];
      case "add-product":
        return ["Registry", "Register Product"];
      case "extraction":
        return ["Workflows", "Document Scanner"];
      case "claim-copilot":
        return ["Workflows", "Claim Copilot"];
      case "warranty-intelligence":
        return ["Overview", "Warranty Details"];
      case "claim-history":
        return ["Workflows", "Claim History"];
      case "service-history":
        return ["Workflows", "Service History"];
      case "notifications":
        return ["Account", "Alerts & Reminders"];
      case "settings":
        return ["Account", "Settings & Privacy"];
      case "legal":
        return ["Trust", "Privacy & Legal"];
      case "landing":
        return ["Overview", "Product Overview"];
      default:
        return ["Overview", "Dashboard"];
    }
  };

  const [section, pageTitle] = getBreadcrumbs();

  return (
    <header className="hidden lg:flex items-center justify-between h-14 px-8 border-b border-[#D8D5CE] bg-white sticky top-0 z-20">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-slate-500 font-medium">{section}</span>
        <span className="text-slate-300">/</span>
        <span className="text-[#0B132B] font-semibold tracking-tight">{pageTitle}</span>

        {!geminiReady && (
          <span className="ml-3 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
            AI Key Unconfigured
          </span>
        )}

        {isDemoMode && (
          <span className="ml-3 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-300">
            Demo Mode Active
          </span>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        {onToggleDemoMode && (
          <button
            type="button"
            onClick={() => onToggleDemoMode(!isDemoMode)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer border ${
              isDemoMode
                ? "bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100"
                : "bg-[#FAF9F6] text-slate-700 border-[#D8D5CE] hover:bg-slate-100"
            }`}
            title={isDemoMode ? "Exit Demo Presentation Mode" : "View illustrative demo records"}
          >
            {isDemoMode ? <PowerOff className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isDemoMode ? "Exit Demo" : "Demo Mode"}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onNavigate("extraction")}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0B132B] bg-[#FAF9F6] hover:bg-slate-100 border border-[#D8D5CE] rounded-lg transition-colors cursor-pointer"
        >
          <FileScan className="w-3.5 h-3.5 text-[#0F766E]" />
          <span>Scan Document</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("claim-copilot")}
          className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Claim</span>
        </button>

        <div className="h-4 w-px bg-[#E4E2DD] mx-0.5" />

        <button
          type="button"
          onClick={() => onNavigate("legal")}
          className="p-2 rounded-lg text-slate-500 hover:text-[#0B132B] hover:bg-[#FAF9F6] transition-colors cursor-pointer"
          aria-label="Privacy & Legal Documents"
          title="Privacy Policy & Legal"
        >
          <Scale className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate("notifications")}
          className="relative p-2 rounded-lg text-slate-500 hover:text-[#0B132B] hover:bg-[#FAF9F6] transition-colors cursor-pointer"
          aria-label="Notifications"
          title="Alerts & Reminders"
        >
          <Bell className="w-4 h-4" />
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#0F766E] ring-2 ring-white" />
          )}
        </button>

        {onOpenAuth && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 bg-[#FAF9F6] hover:bg-slate-100 rounded-lg text-xs font-medium text-[#0B132B] transition-colors cursor-pointer border border-[#D8D5CE]"
            title="Sign in or manage your account"
          >
            <div className="w-6 h-6 rounded-full bg-[#0B132B] text-white font-semibold text-[10px] flex items-center justify-center">
              {(user.displayName || "U").slice(0, 1).toUpperCase()}
            </div>
            <span className="max-w-[100px] truncate">
              {user.id === "usr_guest" ? "Sign In" : user.displayName.split(" ")[0]}
            </span>
          </button>
        )}
      </div>
    </header>
  );
};
