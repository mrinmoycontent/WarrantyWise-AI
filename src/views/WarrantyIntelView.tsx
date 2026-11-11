/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import {
  BookOpenText,
  ShieldCheck,
  Clock,
  AlertTriangle,
  Sparkles,
  Info,
  Calendar,
  CheckCircle2,
  XCircle,
  Bell,
  ArrowRight,
  Package,
  FileScan,
  Plus,
} from "lucide-react";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { formatProductDisplayName } from "../utils/productFormat.ts";
import { isWarrantyPolicyVerified } from "../utils/warrantyExtraction.ts";
import type { ProductItem, UploadedDocument, WarrantyRecord } from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface WarrantyIntelViewProps {
  products: ProductItem[];
  warranties: WarrantyRecord[];
  documents?: UploadedDocument[];
  onNavigate: (view: NavView) => void;
  onSelectProductForClaim: (product: ProductItem) => void;
}

export const WarrantyIntelView: React.FC<WarrantyIntelViewProps> = ({
  products,
  warranties,
  documents = [],
  onNavigate,
  onSelectProductForClaim,
}) => {
  const [selectedProductId, setSelectedProductId] = useState<string>(
    products.length > 0 ? products[0].id : ""
  );

  useEffect(() => {
    if (products.length === 0) {
      if (selectedProductId !== "") setSelectedProductId("");
      return;
    }
    if (!products.find((p) => p.id === selectedProductId)) {
      setSelectedProductId(products[0].id);
    }
  }, [products, selectedProductId]);

  const product = products.find((p) => p.id === selectedProductId);
  const warranty = warranties.find(
    (w) =>
      (product?.warrantyId && w.id === product.warrantyId) ||
      w.productId === selectedProductId
  );

  const calculateDaysRemaining = (endDateStr?: string) => {
    if (!endDateStr || !endDateStr.trim()) return null;
    const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(endDateStr.trim());
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    let endUtc: number;
    if (ymd) {
      endUtc = Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    } else {
      const parsed = new Date(endDateStr);
      if (Number.isNaN(parsed.getTime())) return null;
      endUtc = Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
    }
    return Math.round((endUtc - todayUtc) / (1000 * 60 * 60 * 24));
  };

  const daysRemaining = calculateDaysRemaining(warranty?.endDate);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
          <BookOpenText className="w-4 h-4" />
          <span>Policy Intelligence & Legal Clause Breakdown</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
          Warranty Intelligence Engine
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl leading-relaxed">
          Deep-dive analysis of manufacturer fine print. We translate legal policy clauses into clear consumer coverage, isolate hidden exclusions, and track critical expiration countdowns.
        </p>
      </div>

      {/* When inventory is empty: show standard empty state (Requirement 8) */}
      {products.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-14 text-center shadow-xs space-y-5 my-6">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 mx-auto">
            <Package className="w-8 h-8" />
          </div>

          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-xl font-bold text-slate-950">
              Your product inventory is empty.
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              Register your first product to start tracking warranties and managing service claims.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => onNavigate("extraction")}
              className="w-full sm:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <FileScan className="w-4 h-4" />
              <span>Scan Invoice / Receipt</span>
            </button>
            <button
              onClick={() => onNavigate("add-product")}
              className="w-full sm:w-auto px-6 py-3 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-xl border border-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Register Manually</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Product Switcher Bar */}
          <div className="flex items-center gap-2 p-1.5 bg-slate-200/70 rounded-xl overflow-x-auto">
            {products.map((p) => {
              const isSelected = p.id === selectedProductId;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedProductId(p.id)}
                  className={`px-3 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                    isSelected
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>{formatProductDisplayName(p.brand, p.name).slice(0, 28)}</span>
                </button>
              );
            })}
          </div>

          {product && warranty ? (
            <div className="space-y-6">
              {/* Expiration Countdown Banner */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div
                    className={`w-14 h-14 rounded-2xl flex flex-col items-center justify-center font-mono font-bold shrink-0 ${
                      daysRemaining !== null && daysRemaining > 45
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : daysRemaining !== null && daysRemaining > 0
                        ? "bg-amber-50 text-amber-800 border border-amber-200"
                        : "bg-slate-100 text-slate-600 border border-slate-200"
                    }`}
                  >
                    <span className="text-lg leading-none">
                      {daysRemaining !== null ? (daysRemaining > 0 ? daysRemaining : 0) : "?"}
                    </span>
                    <span className="text-[9px] uppercase tracking-wider mt-0.5">Days Left</span>
                  </div>

                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">{product.name}</h3>
                      <StatusBadge
                        status={product.status}
                        size="sm"
                        policyVerified={isWarrantyPolicyVerified(
                          warranty,
                          documents.filter((d) => d.productId === product.id)
                        )}
                      />
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                      <span>Provider: <strong>{warranty.provider}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span>Duration: <strong>{warranty.durationMonths} Months</strong></span>
                      {warranty.endDate ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Expires: <strong className="font-mono">{warranty.endDate}</strong></span>
                        </>
                      ) : (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-purple-700 font-semibold">Commencement Date Pending Verification</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => {
                    onSelectProductForClaim(product);
                    onNavigate("claim-copilot");
                  }}
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Diagnose Issue with Copilot</span>
                </button>
              </div>

              {/* 3 Pillars of Coverage Grid */}
              <div className="grid md:grid-cols-3 gap-6">
                {/* Parts Coverage */}
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Parts Covered</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed font-medium">
                    {warranty.partsCoverage || "Not specified in the saved warranty record."}
                  </p>
                </div>

                {/* Labor Coverage */}
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-700">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    <span>Labor & Service</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed font-medium">
                    {warranty.labourCoverage || "Not specified in the saved warranty record."}
                  </p>
                </div>

                {/* Special Policy */}
                <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-700">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    <span>Special Coverage Clauses</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed font-medium">
                    {warranty.specialCoverage || "No special coverage details were provided in the saved warranty information."}
                  </p>
                </div>
              </div>

              {/* Exclusions Deep Dive Catalog */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-rose-600" />
                    <h3 className="text-base font-bold text-slate-900">
                      Known Policy Exclusions & Pitfalls ({warranty.exclusions?.length || 0})
                    </h3>
                  </div>
                  {(warranty.exclusions?.length || 0) === 0 ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                      {warranty.hasPolicyDocument || warranty.policyTermsExcerpt
                        ? "NONE LISTED"
                        : "POLICY UNAVAILABLE"}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">
                      {warranty.verificationStatus === "manual_unverified"
                        ? "Entered manually (unverified by policy doc)"
                        : "Extracted from saved warranty terms"}
                    </span>
                  )}
                </div>

                {(warranty.exclusions || []).length === 0 ? (
                  <p className="text-xs text-slate-500 italic">
                    {warranty.hasPolicyDocument || warranty.policyTermsExcerpt
                      ? "No exclusions identified in the saved warranty policy document. No generic manufacturer exclusions have been invented."
                      : "Exclusions cannot be confirmed as absent because no official warranty policy document has been supplied. No generic exclusions were invented."}
                  </p>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {(warranty.exclusions || []).map((exclusion, index) => (
                      <div
                        key={index}
                        className="p-3.5 rounded-xl bg-rose-50/60 border border-rose-200/80 flex items-start gap-3"
                      >
                        <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <div className="text-xs font-bold text-rose-950">{exclusion}</div>
                          <div className="text-[11px] text-rose-700 mt-0.5">
                            Potential exclusion clause — not an automatic rejection under consumer rights law.
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Claim Procedure & Contacts */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
                <h3 className="text-base font-bold text-slate-900">Official Claim Procedure & Contacts</h3>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {warranty.claimProcedure || "Check the warranty provider’s official support channel for the applicable claim procedure."}
                </p>

                {warranty.serviceContacts && (
                  <div className="grid sm:grid-cols-3 gap-3 pt-2 text-xs">
                    {warranty.serviceContacts.phone && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <span className="text-slate-400 block text-[11px]">Helpline</span>
                        <span className="font-mono font-bold text-slate-800">
                          {warranty.serviceContacts.phone}
                        </span>
                      </div>
                    )}
                    {warranty.serviceContacts.email && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <span className="text-slate-400 block text-[11px]">Email Support</span>
                        <span className="font-semibold text-slate-800">
                          {warranty.serviceContacts.email}
                        </span>
                      </div>
                    )}
                    {warranty.serviceContacts.portalUrl && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <span className="text-slate-400 block text-[11px]">Online Service Portal</span>
                        <span className="text-blue-600 truncate block">
                          {warranty.serviceContacts.portalUrl}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs">
              <BookOpenText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-900">No warranty policy attached</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                Scan an invoice or warranty booklet to unlock AI-assisted policy intelligence.
              </p>
              <button
                onClick={() => onNavigate("extraction")}
                className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700 cursor-pointer"
              >
                Scan Document
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
