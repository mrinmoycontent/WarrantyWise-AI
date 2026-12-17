/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  FileScan,
  Plus,
  ChevronRight,
  Package,
  Clock,
  ShieldCheck,
  FileText,
} from "lucide-react";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { formatCurrencyAmount } from "../utils/currencies.ts";
import { calculateDaysUntilExpiry } from "../utils/warrantyExpiryAlerts.ts";
import { isWarrantyPolicyVerified } from "../utils/warrantyExtraction.ts";
import type { NavView } from "../components/Sidebar.tsx";
import type {
  ProductItem,
  WarrantyRecord,
  UploadedDocument,
  ClaimRecord,
  NotificationRecord,
  UserProfile,
} from "../types/warranty.ts";

interface DashboardViewProps {
  products: ProductItem[];
  warranties: WarrantyRecord[];
  documents?: UploadedDocument[];
  claims: ClaimRecord[];
  notifications: NotificationRecord[];
  user: UserProfile;
  onNavigate: (view: NavView) => void;
  onSelectProduct: (product: ProductItem) => void;
  onInspectProduct?: (productId: string, tab?: "specs" | "warranty") => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  products,
  warranties,
  documents = [],
  claims,
  notifications = [],
  user,
  onNavigate,
  onSelectProduct,
  onInspectProduct,
}) => {
  const activeWarranties = products.filter((p) => p.status === "active").length;
  const expiringSoon = products.filter((p) => p.status === "expiring_soon").length;
  const expiredCount = products.filter((p) => p.status === "expired").length;
  const activeClaims = claims.filter(
    (c) => c.status !== "approved" && c.status !== "rejected" && c.status !== "resolved"
  ).length;
  const urgentProducts = products.filter((p) => p.status === "expiring_soon");
  const expiryNotifications = notifications.filter(
    (n) => n.type === "warranty_expiry" && n.productId && products.some((p) => p.id === n.productId)
  );

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Workspace Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#D8D5CE] pb-5">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#0F766E]">
            Portfolio Summary
          </div>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-[#0B132B] tracking-tight">
            Warranty Protection Workspace
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Live overview of registered hardware, recorded warranty timelines, and open claim drafts.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => onNavigate("extraction")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
          >
            <FileScan className="w-3.5 h-3.5" />
            <span>Scan Document</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate("add-product")}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B132B] bg-white border border-[#D8D5CE] hover:bg-[#FAF9F6] rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Product</span>
          </button>
        </div>
      </header>

      {/* Hairline Portfolio Strip (Unified ledger bar displaying all 5 core portfolio metrics) */}
      <div className="bg-white rounded-xl border border-[#D8D5CE] grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#E4E2DD]">
        <button
          type="button"
          onClick={() => onNavigate("products")}
          className="p-4 sm:p-5 text-left hover:bg-[#FAF9F6] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span>Registered Products</span>
            <Package className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0B132B]">
            {products.length}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Tracked in your vault</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("products")}
          className="p-4 sm:p-5 text-left hover:bg-[#FAF9F6] transition-colors cursor-pointer border-l lg:border-l-0 border-[#E4E2DD]"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#0F766E]">
            <span>Active Warranties</span>
            <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0B132B]">
            {activeWarranties}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Within recorded dates</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("warranty-intelligence")}
          className="p-4 sm:p-5 text-left hover:bg-[#FAF9F6] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-amber-800">
            <span>Expiring Soon</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0B132B]">
            {expiringSoon}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Within {user.expiryAlertThresholdDays || 30}-day window
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("products")}
          className="p-4 sm:p-5 text-left hover:bg-[#FAF9F6] transition-colors cursor-pointer border-l lg:border-l-0 border-[#E4E2DD]"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-rose-700">
            <span>Expired Warranties</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0B132B]">
            {expiredCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Past recorded end date</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("claim-history")}
          className="col-span-2 lg:col-span-1 p-4 sm:p-5 text-left hover:bg-[#FAF9F6] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#1D4ED8]">
            <span>Pending Claims</span>
            <FileText className="w-4 h-4 text-[#1D4ED8]" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#0B132B]">
            {activeClaims}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">{claims.length} total saved records</div>
        </button>
      </div>

      {/* Upcoming Expiration Notice */}
      {expiringSoon > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-950">
          <div className="flex items-start sm:items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-900">
                {expiringSoon} Warranty Period{expiringSoon === 1 ? "" : "s"} Approaching Expiry
              </div>
              <div className="text-xs text-amber-900/90 mt-0.5">
                {urgentProducts.map((p) => p.name).join(", ")} — expiring within {user.expiryAlertThresholdDays || 30} days.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("warranty-intelligence")}
            className="px-3 py-1.5 text-xs font-semibold bg-white text-[#0B132B] hover:bg-amber-100 rounded-lg border border-amber-300 transition-colors shrink-0 cursor-pointer"
          >
            Inspect Terms
          </button>
        </div>
      )}

      {/* Main Two-Column Ledger + Claims Queue */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Left: Hardware Coverage Table */}
        <section className="lg:col-span-2 bg-white rounded-xl border border-[#D8D5CE] overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#E4E2DD] flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0B132B]">Hardware &amp; Warranty Ledger</h2>
            {products.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate("products")}
                className="text-xs font-semibold text-[#1D4ED8] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>Manage All ({products.length})</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {products.length === 0 ? (
            <div className="p-8 sm:p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-[#FAF9F6] border border-[#E4E2DD] flex items-center justify-center text-[#0F766E] mx-auto">
                <Package className="w-6 h-6" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="text-base font-bold text-[#0B132B]">
                  Your product inventory is empty.
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Scan an invoice or warranty card, or register hardware manually to track expiry dates and prepare claims.
                </p>
              </div>
              <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate("extraction")}
                  className="w-full sm:w-auto px-4 py-2.5 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FileScan className="w-4 h-4" />
                  <span>Scan Invoice / Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate("add-product")}
                  className="w-full sm:w-auto px-4 py-2.5 bg-white hover:bg-[#FAF9F6] text-[#0B132B] font-semibold text-xs rounded-lg border border-[#D8D5CE] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Register Manually</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#E4E2DD]">
              {products.slice(0, 6).map((product) => {
                const warranty = warranties.find(
                  (w) =>
                    (product.warrantyId && w.id === product.warrantyId) ||
                    w.productId === product.id
                );
                const policyVerified = isWarrantyPolicyVerified(
                  warranty,
                  documents.filter((d) => d.productId === product.id)
                );

                return (
                  <div
                    key={product.id}
                    className="px-5 py-3.5 hover:bg-[#FAF9F6] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#0B132B] truncate">
                        {product.name}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                        <span>{product.brand} {product.model}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-600">{product.serialNumber || "No serial"}</span>
                        {product.purchasePrice > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-slate-700">
                              {formatCurrencyAmount(product.purchasePrice, product.currency)}
                            </span>
                          </>
                        )}
                        {warranty?.endDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Ends <span className="font-mono text-slate-700">{warranty.endDate}</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                      <StatusBadge
                        status={product.status}
                        size="sm"
                        policyVerified={policyVerified}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProduct(product);
                          onNavigate("claim-copilot");
                        }}
                        className="px-2.5 py-1 text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        Prepare Claim →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Recent Claims & Quick Actions */}
        <aside className="space-y-5">
          <div className="bg-white rounded-xl border border-[#D8D5CE] p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E4E2DD]">
              <h3 className="text-sm font-bold text-[#0B132B]">Recent Claims</h3>
              <button
                type="button"
                onClick={() => onNavigate("claim-history")}
                className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
              >
                View All
              </button>
            </div>

            <div className="space-y-2.5">
              {claims.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-500">
                  No claims recorded yet.
                </div>
              ) : (
                claims.slice(0, 3).map((claim) => {
                  const prod = products.find((p) => p.id === claim.productId);
                  return (
                    <div
                      key={claim.id}
                      onClick={() => {
                        if (prod) {
                          onSelectProduct(prod);
                          onNavigate("claim-copilot");
                        } else {
                          onNavigate("claim-history");
                        }
                      }}
                      className="p-3 rounded-lg border border-[#E4E2DD] hover:border-[#0B132B]/40 hover:bg-[#FAF9F6] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs mb-1">
                        <span className="font-semibold text-[#0B132B] truncate">
                          {prod?.name || "Archived product"}
                        </span>
                        <StatusBadge status={claim.status} size="sm" />
                      </div>
                      <div className="text-xs text-slate-600 line-clamp-2">
                        {claim.reportedProblem}
                      </div>
                      <div className="mt-1.5 text-[11px] text-slate-500 flex items-center justify-between">
                        <span className="font-mono">{claim.problemDate}</span>
                        <span className="text-[#1D4ED8] font-semibold inline-flex items-center gap-0.5">
                          Open <ArrowRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate("claim-copilot")}
              className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#0B132B] hover:bg-[#162145] rounded-lg transition-colors cursor-pointer"
            >
              Open Claim Copilot
            </button>
          </div>

          {/* Upcoming & Expired Warranty Alerts Panel */}
          <div className="bg-white rounded-xl border border-[#D8D5CE] p-5 space-y-3.5">
            <div className="flex items-center justify-between pb-3 border-b border-[#E4E2DD]">
              <h3 className="text-sm font-bold text-[#0B132B] flex items-center gap-1.5">
                <Bell className="w-4 h-4 text-[#0F766E]" />
                <span>Warranty Expiry Alerts</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate("notifications")}
                className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
              >
                All Alerts ({expiryNotifications.length})
              </button>
            </div>

            {expiryNotifications.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-500">
                No upcoming (30 / 15 / 7 day) or expired warranty alerts right now.
              </div>
            ) : (
              <div className="space-y-2.5">
                {expiryNotifications.slice(0, 4).map((alert) => {
                  const targetProd = products.find((p) => p.id === alert.productId);
                  const targetWarr = targetProd
                    ? warranties.find(
                        (w) => (targetProd.warrantyId && w.id === targetProd.warrantyId) || w.productId === targetProd.id
                      )
                    : undefined;
                  const daysLeft = targetWarr?.endDate
                    ? calculateDaysUntilExpiry(targetWarr.endDate)
                    : null;
                  const isExpired = daysLeft !== null && daysLeft < 0;

                  return (
                    <div
                      key={alert.id}
                      className={`p-3 rounded-lg border text-xs space-y-2 ${
                        isExpired
                          ? "bg-rose-50/50 border-rose-200"
                          : daysLeft !== null && daysLeft <= 7
                          ? "bg-amber-50/70 border-amber-300"
                          : "bg-[#FAF9F6] border-[#E4E2DD]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-[#0B132B] leading-snug">
                          {alert.title}
                        </div>
                        {!alert.read && (
                          <span className="shrink-0 w-2 h-2 rounded-full bg-[#1D4ED8] mt-1" title="Unread alert" />
                        )}
                      </div>
                      <div className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">
                        {alert.message}
                      </div>
                      {targetProd && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (onInspectProduct) {
                                onInspectProduct(targetProd.id, "specs");
                              } else {
                                onNavigate("products");
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-white border border-[#D8D5CE] hover:bg-slate-50 text-[11px] font-semibold text-[#0B132B] cursor-pointer"
                          >
                            View Product
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (onInspectProduct) {
                                onInspectProduct(targetProd.id, "warranty");
                              } else {
                                onNavigate("warranty-intelligence");
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-white border border-[#D8D5CE] hover:bg-slate-50 text-[11px] font-semibold text-[#1D4ED8] cursor-pointer"
                          >
                            View Warranty
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
