/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  FileText,
  CheckCircle2,
  AlertCircle,
  Clock,
  MinusCircle,
  HelpCircle,
  Info,
} from "lucide-react";
import type { EvidenceChecklistItem, EvidenceStatus } from "../types/warranty.ts";

interface EvidenceChecklistViewProps {
  items: EvidenceChecklistItem[];
  onUploadEvidence?: (item: EvidenceChecklistItem) => void;
}

export const EvidenceChecklistView: React.FC<EvidenceChecklistViewProps> = ({
  items,
}) => {
  const [filter, setFilter] = useState<"all" | EvidenceStatus>("all");

  const statusConfigs: Record<
    EvidenceStatus,
    { label: string; bg: string; text: string; border: string; icon: React.ReactNode; desc: string }
  > = {
    provided: {
      label: "Provided",
      bg: "bg-emerald-50",
      text: "text-emerald-800",
      border: "border-emerald-200",
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />,
      desc: "Document or file already uploaded and verified",
    },
    missing_and_required: {
      label: "Missing & Required",
      bg: "bg-rose-50",
      text: "text-rose-800",
      border: "border-rose-200",
      icon: <AlertCircle className="w-3.5 h-3.5 text-rose-600" />,
      desc: "Strictly required by verified policy terms or provider claims procedure",
    },
    recommended: {
      label: "Recommended",
      bg: "bg-blue-50",
      text: "text-blue-800",
      border: "border-blue-200",
      icon: <Clock className="w-3.5 h-3.5 text-blue-600" />,
      desc: "Helpful evidence to accelerate review, but not strictly mandatory",
    },
    not_applicable: {
      label: "Not Applicable",
      bg: "bg-slate-50",
      text: "text-slate-600",
      border: "border-slate-200",
      icon: <MinusCircle className="w-3.5 h-3.5 text-slate-400" />,
      desc: "Not needed for this failure mode or product category",
    },
  };

  const filteredItems = items.filter((item) => {
    if (filter === "all") return true;
    return item.status === filter;
  });

  const countByStatus = {
    provided: items.filter((i) => i.status === "provided").length,
    missing_and_required: items.filter((i) => i.status === "missing_and_required").length,
    recommended: items.filter((i) => i.status === "recommended").length,
    not_applicable: items.filter((i) => i.status === "not_applicable").length,
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-200 gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-600" />
            <span>4-Tier Evidence Verification Checklist</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Classified strictly in accordance with verified policy requirements. Items are only marked "Required" when grounded in uploaded warranty rules.
          </p>
        </div>

        {/* Status badges breakdown */}
        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
            {countByStatus.provided} Provided
          </span>
          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold">
            {countByStatus.missing_and_required} Required
          </span>
          <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
            {countByStatus.recommended} Recommended
          </span>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
            {countByStatus.not_applicable} N/A
          </span>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto text-xs">
        <button
          onClick={() => setFilter("all")}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
            filter === "all"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          All Items ({items.length})
        </button>

        {(["provided", "missing_and_required", "recommended", "not_applicable"] as EvidenceStatus[]).map((st) => (
          <button
            key={st}
            onClick={() => setFilter(st)}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              filter === st
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {statusConfigs[st].icon}
            <span>
              {statusConfigs[st].label} ({countByStatus[st]})
            </span>
          </button>
        ))}
      </div>

      {/* Policy Rigor Disclosure */}
      <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600 flex items-start gap-2">
        <Info className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
        <span className="text-[11px] leading-relaxed">
          <strong>Policy Grounding Rule:</strong> Evidence is only classified as <em>"Missing and required"</em> when the uploaded policy terms or manufacturer instructions explicitly mandate it for claims processing. Optional items are labeled as <em>"Recommended"</em>.
        </span>
      </div>

      {/* Item List */}
      <div className="space-y-2.5">
        {filteredItems.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-400 italic">
            No evidence items in this category.
          </div>
        ) : (
          filteredItems.map((item, idx) => {
            const config = statusConfigs[item.status] || statusConfigs.recommended;
            return (
              <div
                key={idx}
                className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${config.bg} ${config.border}`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900 text-xs sm:text-sm">
                      {item.item}
                    </span>
                    {item.required_by_policy && (
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-200/70 text-rose-900">
                        Mandated by Policy Terms
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {item.reason}
                  </p>
                  {item.policy_citation && (
                    <div className="text-[11px] text-slate-500 font-mono italic">
                      Basis: "{item.policy_citation}"
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${config.text} bg-white shadow-xs border ${config.border}`}
                  >
                    {config.icon}
                    <span>{config.label}</span>
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
