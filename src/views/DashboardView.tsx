/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  Package,
  ShieldCheck,
  Clock,
  Sparkles,
  AlertTriangle,
  ArrowRight,
  FileScan,
  Plus,
  ChevronRight,
  FileText,
  HelpCircle,
  ShieldAlert,
} from "lucide-react";
import { StatCard } from "../components/StatCard.tsx";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { formatCurrencyAmount } from "../utils/currencies.ts";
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
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  products,
  warranties,
  documents = [],
  claims,
  notifications,
  user,
  onNavigate,
  onSelectProduct,
}) => {
  // All dashboard stats strictly derived from the authenticated user's actual records
  const activeWarranties = products.filter((p) => p.status === "active").length;
  const expiringSoon = products.filter((p) => p.status === "expiring_soon").length;
  const expiredWarranties = products.filter((p) => p.status === "expired").length;
  const pendingVerification = products.filter((p) => p.status === "pending_verification").length;
  const activeClaims = claims.filter(
    (c) => c.status !== "approved" && c.status !== "rejected" && c.status !== "resolved"
  ).length;

  // Urgent items expiring within threshold
  const urgentProducts = products.filter((p) => p.status === "expiring_soon");

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-8">
      {/* Welcome Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
            Warranty Protection Workspace
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Real-time warranty validity, active claim assessments, and document evidence.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate("extraction")}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            <FileScan className="w-4 h-4" />
            <span>Scan Invoice</span>
          </button>
          <button
            onClick={() => onNavigate("add-product")}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Manual</span>
          </button>
        </div>
      </div>

      {/* Urgent Alert Banner (if any product is expiring soon) */}
      {expiringSoon > 0 && (
        <div className="bg-amber-50/90 border border-amber-200/80 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-900 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-100 flex items-center justify-center shrink-0 text-amber-700">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-800">
                Action Required: {expiringSoon} Warranty Expiring Soon
              </div>
              <div className="text-xs text-amber-700 mt-0.5">
                {urgentProducts.map((p) => p.name).join(", ")} will lapse within {user.expiryAlertThresholdDays || 30} days. Inspect for hardware defects now.
              </div>
            </div>
          </div>
          <button
            onClick={() => onNavigate("warranty-intelligence")}
            className="px-3 py-1.5 text-xs font-semibold bg-white text-amber-900 hover:bg-amber-100 rounded-lg border border-amber-300 transition-colors shrink-0 cursor-pointer"
          >
            Review Expiring Policies
          </button>
        </div>
      )}

      {/* Stat Cards Row - Dynamic from user's saved records */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <StatCard
          label="Registered Products"
          value={products.length}
          subtext="In your personal vault"
          icon={Package}
          variant="default"
          onClick={() => onNavigate("products")}
        />
        <StatCard
          label="Active Warranties"
          value={activeWarranties}
          subtext="Within recorded warranty dates"
          icon={ShieldCheck}
          variant="success"
          onClick={() => onNavigate("products")}
        />
        <StatCard
          label="Expiring Soon"
          value={expiringSoon}
          subtext={`Within next ${user.expiryAlertThresholdDays || 30} days`}
          icon={Clock}
          variant="warning"
          onClick={() => onNavigate("warranty-intelligence")}
        />
        <StatCard
          label="Open Claims"
          value={activeClaims}
          subtext="Under Copilot evaluation"
          icon={Sparkles}
          variant="info"
          onClick={() => onNavigate("claim-history")}
        />
      </div>

      {/* Main Grid: Products and Recent Claims */}
      <div className="grid lg:grid-cols-3 gap-8">
        {/* Left Column: Products Vault (2 Cols) */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Package className="w-4 h-4 text-blue-600" />
              <span>Registered Products & Status</span>
            </h2>
            {products.length > 0 && (
              <button
                onClick={() => onNavigate("products")}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
              >
                <span>View All ({products.length})</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* EMPTY STATE (Requirement 8) */}
          {products.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 text-center shadow-xs space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 mx-auto">
                <Package className="w-7 h-7" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h3 className="text-lg font-bold text-slate-950">
                  Your product inventory is empty.
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Register your first product to start tracking warranties and managing service claims.
                </p>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  onClick={() => onNavigate("extraction")}
                  className="w-full sm:w-auto px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <FileScan className="w-4 h-4" />
                  <span>Scan Invoice / Receipt</span>
                </button>
                <button
                  onClick={() => onNavigate("add-product")}
                  className="w-full sm:w-auto px-5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-xl border border-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Register Manually</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 shadow-xs">
              {products.slice(0, 5).map((product) => {
                const warranty = warranties.find(
                  (w) =>
                    (product.warrantyId && w.id === product.warrantyId) ||
                    w.productId === product.id
                );
                return (
                  <div
                    key={product.id}
                    className="p-4 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 text-slate-700 font-bold text-xs font-mono">
                        {product.brand.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 truncate">
                          {product.name}
                        </div>
                        <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                          <span>{product.brand}</span>
                          <span aria-hidden="true">·</span>
                          <span>{product.model}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{product.retailer}</span>
                          {product.purchasePrice > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-slate-700">{formatCurrencyAmount(product.purchasePrice, product.currency)}</span>
                            </>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                          <span>Serial: <span className="font-mono text-slate-600">{product.serialNumber}</span></span>
                          {warranty?.endDate ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Valid to: <span className="font-mono text-slate-600">{warranty.endDate}</span></span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-purple-600 font-medium">Commencement terms pending</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                      <StatusBadge
                        status={product.status}
                        size="sm"
                        policyVerified={isWarrantyPolicyVerified(
                          warranty,
                          documents.filter((d) => d.productId === product.id)
                        )}
                      />
                      <button
                        onClick={() => {
                          onSelectProduct(product);
                          onNavigate("claim-copilot");
                        }}
                        className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 transition-colors cursor-pointer"
                      >
                        Diagnose Issue
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Claims Pipeline & Quick Activity */}
        <div className="space-y-6">
          {/* Active Claims Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <span>Active Claims Copilot</span>
              </h3>
              <button
                onClick={() => onNavigate("claim-history")}
                className="text-xs font-medium text-slate-500 hover:text-blue-600 cursor-pointer"
              >
                Vault
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {claims.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400">
                  No active claims. Your hardware is protected.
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
                      className="p-3 rounded-lg border border-slate-200/90 hover:border-blue-300 hover:bg-blue-50/30 transition-all cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-bold text-slate-800 truncate max-w-[150px]">
                          {prod?.name || "Removed product (historical)"}
                        </span>
                        <StatusBadge status={claim.status} size="sm" />
                      </div>
                      <div className="text-xs text-slate-600 line-clamp-2">
                        {claim.reportedProblem}
                      </div>
                      <div className="mt-2 text-[11px] text-slate-400 flex items-center justify-between">
                        <span>Reported: {claim.problemDate}</span>
                        <span className="text-blue-600 font-semibold flex items-center gap-0.5">
                          Inspect <ArrowRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <button
              onClick={() => onNavigate("claim-copilot")}
              className="mt-4 w-full py-2 px-3 text-xs font-semibold text-center text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
            >
              Start New Claim Copilot
            </button>
          </div>

          {/* Quick Engine Launchers */}
          <div className="bg-slate-900 text-white rounded-xl p-5 shadow-xs">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              WarrantyWise Engines
            </h4>
            <div className="mt-3 space-y-2">
              <button
                onClick={() => onNavigate("extraction")}
                className="w-full flex items-center justify-between p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <FileScan className="w-4 h-4 text-blue-400" />
                  <span className="text-xs font-semibold">Gemini Invoice Parser</span>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              </button>

              <button
                onClick={() => onNavigate("warranty-intelligence")}
                className="w-full flex items-center justify-between p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-semibold">Coverage & Exclusion Intel</span>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
