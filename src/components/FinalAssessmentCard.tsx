/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  FileQuestion,
  UserCheck,
  TrendingUp,
  FileText,
} from "lucide-react";
import { StatusBadge } from "./StatusBadge.tsx";
import { PolicyCitationCard } from "./PolicyCitationCard.tsx";
import type { FinalAssessment } from "../types/warranty.ts";

interface FinalAssessmentCardProps {
  finalAssessment: FinalAssessment;
}

export const FinalAssessmentCard: React.FC<FinalAssessmentCardProps> = ({
  finalAssessment,
}) => {
  const {
    status,
    overall_reasoning,
    supporting_clauses = [],
    evidence_gaps = [],
    confidence_score = 75,
    uncertainty_factors = [],
    requires_human_verification,
    human_verification_reasons = [],
  } = finalAssessment;

  // Determine meter styling
  const confidenceColor =
    confidence_score >= 80
      ? "bg-emerald-500 text-emerald-700"
      : confidence_score >= 60
      ? "bg-blue-500 text-blue-700"
      : "bg-amber-500 text-amber-700";

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-xs space-y-6">
      {/* Header with Assessment Status & Confidence */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-200 gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
              Module 2 Adjudication Result
            </span>
          </div>
          <div className="flex items-center gap-3">
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-950">
              Final Claim Assessment
            </h3>
            <StatusBadge status={status} size="md" />
          </div>
        </div>

        {/* Confidence Meter */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 min-w-[200px]">
          <div className="flex items-center justify-between text-xs font-semibold mb-1">
            <span className="text-slate-600 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
              Evaluation Confidence
            </span>
            <span className="font-mono font-bold text-slate-900">{confidence_score}%</span>
          </div>
          <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${confidenceColor}`}
              style={{ width: `${Math.max(10, Math.min(100, confidence_score))}%` }}
            />
          </div>
          <div className="text-[10px] text-slate-400 mt-1">
            {confidence_score >= 80
              ? "High evidentiary alignment with policy"
              : confidence_score >= 60
              ? "Moderate alignment; clarifications suggested"
              : "Conditional assessment; evidentiary gaps present"}
          </div>
        </div>
      </div>

      {/* Human Verification Warning Banner if required */}
      {requires_human_verification && (
        <div className="p-4 rounded-xl bg-amber-50 border-2 border-amber-300 text-amber-950 space-y-2">
          <div className="flex items-center gap-2 font-bold text-amber-900">
            <UserCheck className="w-5 h-5 text-amber-600 shrink-0" />
            <span className="text-sm">Human Verification Required Before External Filing</span>
          </div>
          <p className="text-xs leading-relaxed text-amber-900/90">
            Because this claim involves ambiguous failure timing, potential exclusion triggers, or incomplete policy disclosures, an autonomous filing is not advised. The consumer must review and confirm factual accuracy.
          </p>
          {human_verification_reasons.length > 0 && (
            <ul className="list-disc pl-5 text-xs space-y-1 text-amber-900 font-medium">
              {human_verification_reasons.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Primary Reasoning */}
      <div className="space-y-2 text-xs sm:text-sm">
        <h4 className="font-bold text-slate-900">Assessment Reasoning</h4>
        <p className="text-slate-700 leading-relaxed bg-slate-50 p-4 rounded-xl border border-slate-200">
          {overall_reasoning}
        </p>
      </div>

      {/* Supporting Verified Policy Clauses */}
      {supporting_clauses.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Supporting Policy Clauses Cited</span>
            </h4>
            <span className="text-[11px] text-slate-500 font-medium">
              Extracted from verified uploads
            </span>
          </div>
          <div className="space-y-2.5">
            {supporting_clauses.map((clause, idx) => (
              <PolicyCitationCard key={idx} citation={clause} />
            ))}
          </div>
        </div>
      )}

      {/* Grid: Evidence Gaps vs Uncertainty Factors */}
      <div className="grid md:grid-cols-2 gap-4 pt-2">
        {/* Evidence Gaps */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
          <div className="font-bold text-slate-900 flex items-center gap-2">
            <FileQuestion className="w-4 h-4 text-blue-600" />
            <span>Identified Evidence Gaps</span>
          </div>
          <p className="text-[11px] text-slate-500">
            Information that would strengthen claim approval odds if obtained:
          </p>
          {evidence_gaps.length === 0 ? (
            <div className="text-emerald-700 font-medium text-[11px]">
              No evidence gaps. Full documentation available.
            </div>
          ) : (
            <ul className="space-y-1.5 mt-2">
              {evidence_gaps.map((gap, idx) => (
                <li key={idx} className="flex items-start gap-2 text-slate-700 text-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0 mt-1.5" />
                  <span>{gap}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Uncertainty Factors */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
          <div className="font-bold text-slate-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span>Uncertainty & Risk Factors</span>
          </div>
          <p className="text-[11px] text-slate-500">
            Variables that may influence the service center's determination:
          </p>
          {uncertainty_factors.length === 0 ? (
            <div className="text-emerald-700 font-medium text-[11px]">
              Low risk. Unambiguous defect within standard coverage duration.
            </div>
          ) : (
            <ul className="space-y-1.5 mt-2">
              {uncertainty_factors.map((factor, idx) => (
                <li key={idx} className="flex items-start gap-2 text-slate-700 text-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0 mt-1.5" />
                  <span>{factor}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
