/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  Bell,
  Clock,
  Sparkles,
  ShieldAlert,
  CheckCircle2,
  CheckCheck,
  ArrowRight,
  Filter,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import {
  markNotificationAsReadAsync,
  markAllNotificationsAsReadAsync,
  addNotification,
  isDemoModeActive,
} from "../services/storageService.ts";
import type { NotificationRecord, ProductItem } from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface NotificationsViewProps {
  notifications: NotificationRecord[];
  products: ProductItem[];
  onNavigate: (view: NavView) => void;
  onInspectProduct?: (productId: string, tab?: "specs" | "warranty") => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  products,
  onNavigate,
  onInspectProduct,
}) => {
  const [filter, setFilter] = useState<string>("all");
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [notifSuccess, setNotifSuccess] = useState<string | null>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const filteredNotifications = notifications.filter((n) => {
    if (filter === "unread") return !n.read;
    if (filter === "warranty") return n.type === "warranty_expiry";
    if (filter === "claims") return n.type === "claim_update";
    return true;
  });

  const handleMarkAllRead = async () => {
    if (isMarkingAllRead || unreadCount === 0) return;
    setIsMarkingAllRead(true);
    setNotifError(null);
    setNotifSuccess(null);
    try {
      const updatedCount = await markAllNotificationsAsReadAsync();
      setNotifSuccess(
        updatedCount > 0
          ? `Marked ${updatedCount} alert${updatedCount === 1 ? "" : "s"} as read.`
          : "All alerts are already read."
      );
    } catch (err) {
      setNotifError(
        err instanceof Error ? err.message : "Could not mark alerts as read. Please try again."
      );
    } finally {
      setIsMarkingAllRead(false);
    }
  };

  const handleNotificationClick = async (notif: NotificationRecord) => {
    setNotifError(null);
    if (!notif.read) {
      try {
        await markNotificationAsReadAsync(notif.id);
      } catch (err) {
        setNotifError(
          err instanceof Error ? err.message : "Could not mark alert as read."
        );
        return;
      }
    }
    if (notif.linkTarget) {
      onNavigate(notif.linkTarget as NavView);
    }
  };

  const handleSimulateReminder = () => {
    if (!isDemoModeActive() || products.length === 0) return;
    const randomProduct = products[0];
    addNotification({
      id: `notif_${Date.now()}`,
      userId: randomProduct.userId,
      productId: randomProduct.id,
      type: "warranty_expiry",
      title: `30-Day Expiration Reminder: ${randomProduct.name}`,
      message: `Your manufacturer warranty policy will lapse in 30 days. Inspect hardware function now to request warranty service if needed.`,
      date: new Date().toISOString(),
      read: false,
      priority: "urgent",
      linkTarget: "warranty-intelligence",
    });
  };

  const getPriorityStyle = (priority: string) => {
    switch (priority) {
      case "urgent":
        return "border-l-4 border-l-rose-500 bg-rose-50/20";
      case "high":
        return "border-l-4 border-l-amber-500 bg-amber-50/20";
      default:
        return "border-l-4 border-l-blue-500";
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between pb-4 border-b border-[#D8D5CE] gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-[#0F766E] mb-1">
            <Bell className="w-3.5 h-3.5" />
            <span>In-App Expiration &amp; Claim Alerts</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0B132B] tracking-tight">
            Alerts &amp; Expiration Reminders
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            In-app reminders for approaching warranty deadlines and saved claim status updates.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
            {unreadCount} Unread
          </span>
          {isDemoModeActive() && (
          <button
            type="button"
            onClick={handleSimulateReminder}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg border border-slate-300 transition-colors cursor-pointer"
          >
            Simulate 30-Day Alert
          </button>
          )}
          <button
            type="button"
            onClick={handleMarkAllRead}
            disabled={isMarkingAllRead || unreadCount === 0}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isMarkingAllRead ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCheck className="w-4 h-4" />
            )}
            <span>{isMarkingAllRead ? "Marking Read..." : "Mark All Read"}</span>
          </button>
        </div>
      </div>

      {notifError && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{notifError}</span>
        </div>
      )}

      {notifSuccess && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notifSuccess}</span>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
        {["all", "unread", "warranty", "claims"].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              filter === f
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {f === "all"
              ? "All Alerts"
              : f === "unread"
              ? "Unread Only"
              : f === "warranty"
              ? "Warranty Expiry"
              : "Claim Updates"}
          </button>
        ))}
      </div>

      {/* Notifications List */}
      {filteredNotifications.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs">
          <Bell className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-900">All caught up!</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            No unread alerts or approaching expiration deadlines right now.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotifications.map((notif) => {
            const linkedProduct = notif.productId
              ? products.find((p) => p.id === notif.productId)
              : undefined;
            const isExpiredAlert =
              notif.type === "warranty_expiry" && /expired/i.test(notif.title);
            const categoryBadge =
              notif.type === "warranty_expiry"
                ? isExpiredAlert
                  ? { label: "Expired Warranty", cls: "bg-rose-100 text-rose-800 border-rose-200" }
                  : { label: "Expiring Warranty", cls: "bg-amber-100 text-amber-900 border-amber-200" }
                : { label: "Claim Activity", cls: "bg-blue-100 text-blue-800 border-blue-200" };

            return (
              <div
                key={notif.id}
                onClick={() => void handleNotificationClick(notif)}
                className={`p-4 rounded-xl border border-[#D8D5CE] bg-white hover:border-[#1D4ED8]/60 transition-all cursor-pointer ${
                  !notif.read ? "bg-blue-50/20 font-medium" : ""
                } ${getPriorityStyle(notif.priority)}`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      {!notif.read && (
                        <span className="w-2 h-2 rounded-full bg-[#1D4ED8]"></span>
                      )}
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${categoryBadge.cls}`}>
                        {categoryBadge.label}
                      </span>
                      <span className="text-xs font-bold text-[#0B132B]">
                        {notif.title}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {new Date(notif.date).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {notif.message}
                    </p>
                  </div>

                  <div className="shrink-0 flex items-center gap-2 flex-wrap">
                    {linkedProduct && onInspectProduct && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!notif.read) void markNotificationAsReadAsync(notif.id);
                            onInspectProduct(linkedProduct.id, "specs");
                          }}
                          className="px-2.5 py-1 rounded border border-[#D8D5CE] bg-[#FAF9F6] hover:bg-white text-[11px] font-semibold text-[#0B132B] cursor-pointer"
                        >
                          View Product
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!notif.read) void markNotificationAsReadAsync(notif.id);
                            onInspectProduct(linkedProduct.id, "warranty");
                          }}
                          className="px-2.5 py-1 rounded border border-[#D8D5CE] bg-white hover:bg-[#FAF9F6] text-[11px] font-semibold text-[#1D4ED8] cursor-pointer"
                        >
                          View Warranty
                        </button>
                      </>
                    )}
                    <span className="text-xs text-[#1D4ED8] font-semibold flex items-center gap-0.5">
                      <span>Open</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
