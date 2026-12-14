/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  LayoutDashboard,
  Package,
  FileScan,
  Sparkles,
  Menu,
  ShieldCheck,
  Bell,
  BookOpenText,
  Clock,
  Wrench,
  Settings,
  Scale,
  X,
  User,
} from "lucide-react";
import type { NavView } from "./Sidebar.tsx";
import type { UserProfile } from "../types/warranty.ts";

interface MobileNavProps {
  currentView: NavView;
  onNavigate: (view: NavView) => void;
  unreadCount: number;
  user: UserProfile;
  onOpenAuth: () => void;
}

export const MobileNav: React.FC<MobileNavProps> = ({
  currentView,
  onNavigate,
  unreadCount,
  user,
  onOpenAuth,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const getTitle = () => {
    switch (currentView) {
      case "dashboard":
        return "Dashboard";
      case "products":
        return "Products & Warranties";
      case "add-product":
        return "Add Product";
      case "extraction":
        return "Document Extraction";
      case "claim-copilot":
        return "Claim Copilot";
      case "warranty-intelligence":
        return "Warranty Intel";
      case "claim-history":
        return "Claim Vault";
      case "service-history":
        return "Service History";
      case "notifications":
        return "Alerts & Reminders";
      case "settings":
        return "Settings & Privacy";
      case "legal":
        return "Privacy & Legal";
      case "landing":
        return "WarrantyWise AI";
      default:
        return "WarrantyWise AI";
    }
  };

  const handleNav = (v: NavView) => {
    onNavigate(v);
    setDrawerOpen(false);
  };

  return (
    <>
      {/* Top Mobile Bar */}
      <header className="lg:hidden sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 flex items-center justify-between">
        <button
          onClick={() => handleNav("landing")}
          className="flex items-center gap-2 text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shadow-sm">
            <ShieldCheck className="w-5 h-5 stroke-[2.2]" />
          </div>
          <span className="font-bold text-slate-900 dark:text-white text-sm tracking-tight">
            WarrantyWise
          </span>
        </button>

        <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 max-w-[140px] truncate">
          {getTitle()}
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => handleNav("notifications")}
            className="p-2 relative text-slate-600 dark:text-slate-300 hover:text-blue-600"
            aria-label="Notifications"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-blue-600 ring-2 ring-white"></span>
            )}
          </button>
        </div>
      </header>

      {/* Bottom Fixed Navigation Bar */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 flex items-center justify-around">
        <button
          onClick={() => handleNav("dashboard")}
          className={`flex flex-col items-center justify-center w-14 h-12 rounded-lg transition-colors cursor-pointer ${
            currentView === "dashboard"
              ? "text-blue-600 dark:text-blue-400 font-semibold"
              : "text-slate-500 hover:text-slate-900"
          }`}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span className="text-[10px] tracking-tight mt-1">Home</span>
        </button>

        <button
          onClick={() => handleNav("products")}
          className={`flex flex-col items-center justify-center w-14 h-12 rounded-lg transition-colors cursor-pointer ${
            currentView === "products"
              ? "text-blue-600 dark:text-blue-400 font-semibold"
              : "text-slate-500 hover:text-slate-900"
          }`}
        >
          <Package className="w-5 h-5" />
          <span className="text-[10px] tracking-tight mt-1">Products</span>
        </button>

        {/* Centerpiece Scan Button */}
        <button
          onClick={() => handleNav("extraction")}
          className="flex flex-col items-center justify-center -mt-5 cursor-pointer"
        >
          <div className="w-12 h-12 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-lg shadow-blue-600/30 active:scale-95 transition-transform">
            <FileScan className="w-6 h-6 stroke-[2.2]" />
          </div>
          <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 mt-1">
            Scan
          </span>
        </button>

        <button
          onClick={() => handleNav("claim-copilot")}
          className={`flex flex-col items-center justify-center w-14 h-12 rounded-lg transition-colors cursor-pointer ${
            currentView === "claim-copilot"
              ? "text-blue-600 dark:text-blue-400 font-semibold"
              : "text-slate-500 hover:text-slate-900"
          }`}
        >
          <Sparkles className="w-5 h-5" />
          <span className="text-[10px] tracking-tight mt-1">Copilot</span>
        </button>

        <button
          onClick={() => setDrawerOpen(true)}
          className={`flex flex-col items-center justify-center w-14 h-12 rounded-lg transition-colors cursor-pointer ${
            drawerOpen ? "text-blue-600" : "text-slate-500 hover:text-slate-900"
          }`}
        >
          <Menu className="w-5 h-5" />
          <span className="text-[10px] tracking-tight mt-1">More</span>
        </button>
      </nav>

      {/* Drawer Overlay for "More" */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex flex-col justify-end">
          <div className="bg-white dark:bg-slate-900 rounded-t-3xl max-h-[85vh] overflow-y-auto p-5 shadow-2xl animate-in slide-in-from-bottom duration-200">
            {/* Grab handle */}
            <div className="w-10 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto mb-4" />

            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-400 flex items-center justify-center font-bold text-sm">
                  {user.displayName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">
                    {user.displayName}
                  </div>
                  <div className="text-xs text-slate-500">{user.email}</div>
                </div>
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-3 space-y-1">
              <button
                onClick={() => handleNav("warranty-intelligence")}
                className="w-full flex items-center gap-3 p-3 rounded-xl text-left text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <BookOpenText className="w-5 h-5 text-blue-600" />
                <span>Warranty Intelligence</span>
              </button>
              <button
                onClick={() => handleNav("claim-history")}
                className="w-full flex items-center gap-3 p-3 rounded-xl text-left text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Clock className="w-5 h-5 text-blue-600" />
                <span>Claims Vault</span>
              </button>
              <button
                onClick={() => handleNav("service-history")}
                className="w-full flex items-center gap-3 p-3 rounded-xl text-left text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Wrench className="w-5 h-5 text-blue-600" />
                <span>Service History</span>
              </button>
              <button
                onClick={() => handleNav("notifications")}
                className="w-full flex items-center justify-between p-3 rounded-xl text-left text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <div className="flex items-center gap-3">
                  <Bell className="w-5 h-5 text-blue-600" />
                  <span>Alerts & Reminders</span>
                </div>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 text-xs font-bold bg-blue-600 text-white rounded-full">
                    {unreadCount}
                  </span>
                )}
              </button>
              <button
                onClick={() => handleNav("settings")}
                className="w-full flex items-center gap-3 p-3 rounded-xl text-left text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Settings className="w-5 h-5 text-slate-600" />
                <span>Settings & Privacy</span>
              </button>
              <button
                onClick={() => handleNav("legal")}
                className="w-full flex items-center gap-3 p-3 rounded-xl text-left text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Scale className="w-5 h-5 text-teal-700" />
                <span>Privacy Policy & Legal</span>
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenAuth();
                }}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 text-slate-700 dark:text-slate-300 font-medium text-xs flex items-center justify-center gap-2 hover:bg-slate-50"
              >
                <User className="w-4 h-4" />
                <span>Switch / Manage Profile</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
