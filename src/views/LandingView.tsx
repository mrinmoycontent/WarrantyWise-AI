/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  FileScan,
  ArrowRight,
  Clock,
  Lock,
  ChevronRight,
  Scale,
  CheckSquare,
} from "lucide-react";
import type { NavView } from "../components/Sidebar.tsx";

interface LandingViewProps {
  onNavigate: (view: NavView) => void;
}

export const LandingView: React.FC<LandingViewProps> = ({ onNavigate }) => {
  return (
    <div className="min-h-full bg-[#F7F7F5] text-[#0B132B] pb-16">
      {/* Structured Editorial Hero */}
      <section className="bg-white border-b border-[#D8D5CE] pt-10 pb-14 lg:py-16 px-6 lg:px-12">
        <div className="max-w-5xl mx-auto">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#0F766E] mb-3">
            Consumer Hardware Registry &amp; Claim Documentation Workspace
          </div>

          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#0B132B] leading-[1.12] max-w-3xl text-balance">
            Organize purchase proof, track warranty timelines, and prepare evidence-grounded claim letters.
          </h1>

          <p className="mt-4 text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed">
            WarrantyWise AI separates proof of purchase from manufacturer warranty terms, extracts documented identifiers with source citations, and helps consumers draft structured warranty claims without fabricating coverage rules.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate("dashboard")}
              className="px-5 py-3 rounded-lg bg-[#0B132B] hover:bg-[#162145] text-white font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer"
            >
              <span>Open Workspace</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate("extraction")}
              className="px-5 py-3 rounded-lg bg-[#FAF9F6] hover:bg-slate-100 text-[#0B132B] font-semibold text-sm border border-[#D8D5CE] flex items-center gap-2 transition-colors cursor-pointer"
            >
              <FileScan className="w-4 h-4 text-[#0F766E]" />
              <span>Scan Document</span>
            </button>
          </div>

          {/* Grounded Architectural Highlights (No Unverified Quantitative Claims) */}
          <div className="mt-12 pt-7 border-t border-[#E4E2DD] grid sm:grid-cols-3 gap-6 text-xs">
            <div>
              <div className="font-bold text-[#0B132B] text-sm">Document Provenance Separation</div>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Keeps purchase invoices strictly separate from official manufacturer policy booklets and manual entries.
              </p>
            </div>
            <div>
              <div className="font-bold text-[#0B132B] text-sm">Opt-In Server-Side AI Proxy</div>
              <p className="text-slate-600 mt-1 leading-relaxed">
                AI processing is disabled by default and executes via authenticated backend endpoints with prompt PII masking.
              </p>
            </div>
            <div>
              <div className="font-bold text-[#0B132B] text-sm">Human-Verified Claim Drafts</div>
              <p className="text-slate-600 mt-1 leading-relaxed">
                Separates confirmed clauses, conditional coverage, exclusions, and missing information before letter export.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Core Workflows Table-Style Breakdown */}
      <section className="max-w-5xl mx-auto px-6 py-12">
        <div className="mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0B132B]">
              Built for verifiable consumer documentation
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Each workspace addresses one stage of post-purchase warranty management.
            </p>
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-5">
          <div className="bg-white rounded-xl border border-[#D8D5CE] p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0F766E] mb-2">
                <FileScan className="w-4 h-4" />
                <span>Document Scanner</span>
              </div>
              <h3 className="text-base font-bold text-[#0B132B]">
                Structured Invoice &amp; Policy Extraction
              </h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Supports PDF, JPG, PNG, and WEBP uploads or camera capture. Flags each extracted field as High, Medium, Low Evidence, or Not Found with editable confirmation before saving.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("extraction")}
              className="mt-5 pt-3 border-t border-[#E4E2DD] w-full text-xs font-semibold text-[#1D4ED8] hover:underline flex items-center justify-between cursor-pointer"
            >
              <span>Open Document Scanner</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="bg-white rounded-xl border border-[#D8D5CE] p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1D4ED8] mb-2">
                <CheckSquare className="w-4 h-4" />
                <span>Claim Copilot</span>
              </div>
              <h3 className="text-base font-bold text-[#0B132B]">
                4-Tier Adjudication &amp; Claim Drafting
              </h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Cross-checks reported hardware symptoms against saved documents, prepares an evidence checklist, avoids inventing manufacturer exclusions, and outputs an editable claim notice.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("claim-copilot")}
              className="mt-5 pt-3 border-t border-[#E4E2DD] w-full text-xs font-semibold text-[#1D4ED8] hover:underline flex items-center justify-between cursor-pointer"
            >
              <span>Open Claim Copilot</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="bg-white rounded-xl border border-[#D8D5CE] p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                <Clock className="w-4 h-4" />
                <span>Warranty Ledger</span>
              </div>
              <h3 className="text-base font-bold text-[#0B132B]">
                Expiry Tracking &amp; Service Log
              </h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Computes expiry dates using calendar-clamped anniversary rules, highlights upcoming expirations within your configurable window, and records technician repairs alongside claims.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("products")}
              className="mt-5 pt-3 border-t border-[#E4E2DD] w-full text-xs font-semibold text-[#1D4ED8] hover:underline flex items-center justify-between cursor-pointer"
            >
              <span>Open My Products</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Governance Footer Bar */}
      <section className="max-w-5xl mx-auto px-6">
        <div className="p-6 rounded-xl bg-[#0B132B] text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div className="flex items-start gap-3.5">
            <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0 text-[#2DD4BF]">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">User-Owned Vault &amp; Transparent Privacy Controls</h3>
              <p className="mt-1 text-xs text-slate-300 max-w-xl leading-relaxed">
                Records are isolated per authenticated UID via Firestore &amp; Storage security rules, and users can export data, remove individual files, withdraw AI consent, or delete their account.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate("legal")}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Privacy &amp; Legal</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0F766E] hover:bg-[#0D9488] text-white cursor-pointer"
            >
              <span>Settings &amp; Consent</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
