/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Info,
  ChevronRight,
  ShieldAlert,
  ArrowRight,
} from "lucide-react";
import { PolicyCitationCard } from "./PolicyCitationCard.tsx";
import type { SeparatedCoverageAssessment } from "../types/warranty.ts";

interface SeparatedCoverageViewProps {
  coverageAssessment: SeparatedCoverageAssessment;
  hasPolicyDocument?: boolean;
}

export const SeparatedCoverageView: React.FC<SeparatedCoverageViewProps> = ({
  coverageAssessment,
  hasPolicyDocument,
}) => {
  const [activeTab, setActiveTab] = useState<
    "all" | "confirmed" | "potential" | "exclusions" | "unknown"
  >("all");

  const {
    confirmed_coverage = [],
    potential_coverage = [],
    potential_exclusions = [],
    unknown_information = [],
  } = coverageAssessment || {};

  const policyUnavailable =
    hasPolicyDocument === false ||
    (hasPolicyDocument === undefined &&
      unknown_information.some((u) =>
        /\b((official )?warranty policy|policy (terms|text|document|wording)\s+(has\s+)?not\s+(been\s+)?supplied|policy unavailable|entered manually)\b/i.test(
          `${u.item} ${u.impact_on_coverage}`
        )
      ));

  const totalConfirmed = confirmed_coverage.length;
  const totalPotential = potential_coverage.length;
  const totalExclusions = potential_exclusions.length;
  const totalUnknown = unknown_information.length;

  return (
    <div className="space-y-4">
      {/* Principle Banner */}
      <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <strong className="font-bold text-blue-950">4-Tier Evidence Review:</strong> Coverage is separated into confirmed, potential, potential exclusions, and unknown information. A potential exclusion is not treated as an automatic rejection; its relevance must be checked against the actual warranty wording and the facts of the case.
        </div>
      </div>

      {/* Category Navigation Tabs */}
      <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl overflow-x-auto text-xs">
        <button
          onClick={() => setActiveTab("all")}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === "all"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          All Categories ({totalConfirmed + totalPotential + totalExclusions + totalUnknown})
        </button>

        <button
          onClick={() => setActiveTab("confirmed")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === "confirmed"
              ? "bg-emerald-600 text-white shadow-xs"
              : "text-emerald-800 hover:bg-emerald-50"
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Confirmed Coverage ({totalConfirmed})</span>
        </button>

        <button
          onClick={() => setActiveTab("potential")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === "potential"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-blue-800 hover:bg-blue-50"
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Potential Coverage ({totalPotential})</span>
        </button>

        <button
          onClick={() => setActiveTab("exclusions")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === "exclusions"
              ? "bg-amber-600 text-white shadow-xs"
              : "text-amber-800 hover:bg-amber-50"
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Potential Exclusions ({totalExclusions})</span>
        </button>

        <button
          onClick={() => setActiveTab("unknown")}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === "unknown"
              ? "bg-slate-700 text-white shadow-xs"
              : "text-slate-700 hover:bg-slate-200"
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5" />
          <span>Unknown Info ({totalUnknown})</span>
        </button>
      </div>

      {/* Content Sections */}
      <div className="space-y-6">
        {/* Tier 1: Confirmed Coverage */}
        {(activeTab === "all" || activeTab === "confirmed") && (
          <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-emerald-100">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Tier 1: Confirmed Coverage
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Defects definitively covered by uploaded policy terms or statutory warranty.
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                {confirmed_coverage.length} Verified
              </span>
            </div>

            {confirmed_coverage.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                No confirmed coverage items evaluated yet.
              </p>
            ) : (
              <div className="space-y-3">
                {confirmed_coverage.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl bg-emerald-50/40 border border-emerald-200/70 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-slate-900 text-sm">
                          {item.aspect}
                        </div>
                        <div className="text-slate-600 mt-1 leading-relaxed">
                          {item.reasoning}
                        </div>
                      </div>
                    </div>

                    {item.supporting_clause && (
                      <div className="pt-2 border-t border-emerald-200/50">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 mb-1">
                          Verified Policy Source
                        </div>
                        <PolicyCitationCard citation={item.supporting_clause} compact />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tier 2: Potential Coverage */}
        {(activeTab === "all" || activeTab === "potential") && (
          <div className="rounded-2xl border border-blue-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-blue-100">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Tier 2: Potential Coverage
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Aspects covered conditionally upon fulfilling specified prerequisites.
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800">
                {potential_coverage.length} Conditional
              </span>
            </div>

            {potential_coverage.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                No potential coverage items identified.
              </p>
            ) : (
              <div className="space-y-3">
                {potential_coverage.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl bg-blue-50/40 border border-blue-200/70 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-slate-900 text-sm">
                          {item.aspect}
                        </div>
                        <div className="text-slate-600 mt-1 leading-relaxed">
                          {item.reasoning}
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-blue-200 flex items-start gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded shrink-0">
                        Condition Needed
                      </span>
                      <span className="text-slate-700 text-xs">
                        {item.conditions_needed}
                      </span>
                    </div>

                    {item.supporting_clause && (
                      <div className="pt-2 border-t border-blue-200/50">
                        <PolicyCitationCard citation={item.supporting_clause} compact />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tier 3: Potential Exclusions (NEVER EQUATED WITH AUTOMATIC REJECTION) */}
        {(activeTab === "all" || activeTab === "exclusions") && (
          <div className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between pb-3 border-b border-amber-100 gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <span>Tier 3: Potential Exclusions</span>
                    <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                      Not Automatic Rejection
                    </span>
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Exclusion clauses to anticipate, counter, or provide clarifying evidence for.
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900">
                {potential_exclusions.length === 0
                  ? "0 Potential Exclusions Identified"
                  : `${potential_exclusions.length} Items To Clarify`}
              </span>
            </div>

            <div className="p-3 bg-amber-50/90 rounded-xl border-l-4 border-amber-500 text-xs text-amber-950 space-y-1">
              <div className="font-bold flex items-center gap-1.5 text-amber-900">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Review before drawing a conclusion</span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-900/90">
                This is an evidence checklist, not a legal determination. Confirm the exact clause, the product condition and the cause of the fault with the warranty provider before deciding whether an exclusion applies.
              </p>
            </div>

            {potential_exclusions.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                {policyUnavailable
                  ? "Exclusions cannot be confirmed as absent because no official warranty policy document has been supplied."
                  : "No applicable exclusion clauses were matched in the supplied warranty document."}
              </p>
            ) : (
              <div className="space-y-3">
                {potential_exclusions.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl bg-amber-50/30 border border-amber-200/80 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-slate-900 text-sm">
                        {item.exclusion_text}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                          item.risk_level === "low"
                            ? "bg-emerald-100 text-emerald-800"
                            : item.risk_level === "medium"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {item.risk_level} Risk
                      </span>
                    </div>

                    {/* Why not an automatic rejection */}
                    <div className="p-2.5 rounded-lg bg-white border border-amber-200/80 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                        Why this is NOT an automatic rejection:
                      </div>
                      <p className="text-slate-700 text-xs leading-relaxed">
                        {item.why_not_automatic_rejection}
                      </p>
                    </div>

                    {/* How to mitigate or clarify */}
                    <div className="flex items-start gap-2 text-slate-700 bg-amber-100/40 p-2.5 rounded-lg">
                      <ArrowRight className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <strong>Clarification & Countermeasure:</strong> {item.mitigation_or_clarification}
                      </div>
                    </div>

                    {item.cited_clause && (
                      <div className="pt-2 border-t border-amber-200/50">
                        <PolicyCitationCard citation={item.cited_clause} compact />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tier 4: Unknown Information */}
        {(activeTab === "all" || activeTab === "unknown") && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                  <HelpCircle className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Tier 4: Unknown Information & Factual Gaps
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Items where facts are pending and could clarify warranty status.
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">
                {unknown_information.length} Items
              </span>
            </div>

            {unknown_information.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                No unknown information gaps detected. All primary details provided.
              </p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                {unknown_information.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
                  >
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>{item.item}</span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      <strong>Coverage Impact:</strong> {item.impact_on_coverage}
                    </div>
                    <div className="text-[11px] text-blue-700 bg-blue-50/80 p-2 rounded border border-blue-100">
                      <strong>Suggested Clarification:</strong> {item.suggested_clarification}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
