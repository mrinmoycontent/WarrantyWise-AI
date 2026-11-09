/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { ShieldCheck, HelpCircle, FileText, BookOpen } from "lucide-react";
import type { PolicyClauseCitation } from "../types/warranty.ts";

interface PolicyCitationCardProps {
  citation: PolicyClauseCitation;
  compact?: boolean;
}

export const PolicyCitationCard: React.FC<PolicyCitationCardProps> = ({
  citation,
  compact = false,
}) => {
  const isVerified = citation.is_verified_clause && citation.source_type === "uploaded_document";

  return (
    <div
      className={`rounded-xl border transition-all ${
        isVerified
          ? "bg-emerald-50/70 border-emerald-200/80 text-emerald-950"
          : "bg-slate-50 border-slate-200 text-slate-800"
      } ${compact ? "p-3 text-xs" : "p-4 text-xs sm:text-sm"}`}
    >
      {/* Header: Verified vs AI Interpretation */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          {isVerified ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              Verified Policy Clause
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300">
              <HelpCircle className="w-3.5 h-3.5 text-amber-700" />
              AI Interpretation (No Direct Clause Uploaded)
            </span>
          )}
        </div>

        {/* Source and Page */}
        <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
          <FileText className="w-3 h-3 text-slate-400" />
          <span className="font-semibold text-slate-700 truncate max-w-[200px]" title={citation.document_name}>
            {citation.document_name}
          </span>
          {citation.page_number && (
            <span className="px-1.5 py-0.2 bg-white rounded border border-slate-200 text-slate-600">
              Page {citation.page_number}
            </span>
          )}
        </div>
      </div>

      {/* Supporting Text Quote */}
      <blockquote className="my-2 pl-3 border-l-2 border-emerald-500 font-serif italic text-xs sm:text-sm text-slate-800 bg-white/70 py-1.5 pr-2 rounded-r">
        "{citation.exact_supporting_text}"
      </blockquote>

      {/* Relevance note */}
      {citation.relevance && (
        <div className="text-[11px] text-slate-600 mt-2 flex items-start gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
          <span>
            <strong>Relevance to Claim:</strong> {citation.relevance}
          </span>
        </div>
      )}
    </div>
  );
};
