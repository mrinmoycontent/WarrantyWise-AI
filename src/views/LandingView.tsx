/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  ShieldCheck,
  FileScan,
  Sparkles,
  ArrowRight,
  Clock,
  CheckCircle,
  FileText,
  AlertTriangle,
  Lock,
  ChevronRight,
} from "lucide-react";
import type { NavView } from "../components/Sidebar.tsx";

interface LandingViewProps {
  onNavigate: (view: NavView) => void;
}

export const LandingView: React.FC<LandingViewProps> = ({ onNavigate }) => {
  return (
    <div className="min-h-full bg-slate-50 text-slate-900 pb-20">
      {/* Hero Section */}
      <section className="relative overflow-hidden bg-white border-b border-slate-200 pt-10 pb-16 lg:py-20 px-6 lg:px-12">
        <div className="max-w-5xl mx-auto">
          {/* Subtle kicker */}
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-blue-50 border border-blue-200/80 text-blue-700 text-xs font-semibold mb-6">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Autonomous Consumer Protection Platform</span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-slate-950 leading-[1.1] max-w-3xl text-balance">
            Turn messy invoices into protected consumer rights.
          </h1>

          <p className="mt-5 text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed">
            Upload any invoice, warranty card, or service receipt. Gemini multimodal vision extracts coverage clauses and serials, tracks expiration windows, and drafts bulletproof warranty claims when hardware breaks.
          </p>

          {/* Action CTAs */}
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              onClick={() => onNavigate("dashboard")}
              className="px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-md shadow-blue-500/20 flex items-center gap-2 transition-all cursor-pointer"
            >
              <span>Open My Warranty Vault</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => onNavigate("extraction")}
              className="px-6 py-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-sm border border-slate-300/80 flex items-center gap-2 transition-all cursor-pointer"
            >
              <FileScan className="w-4 h-4 text-blue-600" />
              <span>Scan a Document Now</span>
            </button>
          </div>

          {/* Key metrics strip */}
          <div className="mt-14 pt-8 border-t border-slate-100 grid grid-cols-2 md:grid-cols-4 gap-6">
            <div>
              <div className="text-2xl lg:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
                100%
              </div>
              <div className="text-xs text-slate-500 mt-1">Evidence-based analysis</div>
            </div>
            <div>
              <div className="text-2xl lg:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
                &lt; 3.5s
              </div>
              <div className="text-xs text-slate-500 mt-1">Multimodal extraction speed</div>
            </div>
            <div>
              <div className="text-2xl lg:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
                $0
              </div>
              <div className="text-xs text-slate-500 mt-1">Consumer fee to file</div>
            </div>
            <div>
              <div className="text-2xl lg:text-3xl font-extrabold font-mono tabular-nums text-slate-900">
                Zero
              </div>
              <div className="text-xs text-slate-500 mt-1">Hallucinated legal claims</div>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Core Engines Grid */}
      <section className="max-w-5xl mx-auto px-6 py-16">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Engineered for consumer rights and warranty accountability
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Manufacturers count on consumers misplacing receipts and misunderstanding legal exclusions. WarrantyWise AI levels the playing field.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {/* Card 1 */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col justify-between">
            <div>
              <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mb-4">
                <FileScan className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                Multimodal Document Extraction
              </h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Processes photos, receipts, PDFs, and warranty cards using Gemini 3.8 Flash. Faithfully extracts model numbers, purchase dates, warranty clauses, and exclusions with field-level confidence ratings and verbatim quote citations.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-blue-600">Module 1 Engine</span>
              <button
                onClick={() => onNavigate("extraction")}
                className="text-xs font-semibold text-slate-700 hover:text-blue-600 flex items-center gap-1 cursor-pointer"
              >
                <span>Try Scanner</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Card 2 */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col justify-between">
            <div>
              <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center mb-4">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                Autonomous Claim Copilot
              </h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Evaluates defect symptoms against actual clauses and exclusions. Checks for liquid or impact risks, formulates evidence checklists, and crafts formal, assertive warranty RMA letters ready to send to manufacturers.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-indigo-600">Module 2 Engine</span>
              <button
                onClick={() => onNavigate("claim-copilot")}
                className="text-xs font-semibold text-slate-700 hover:text-indigo-600 flex items-center gap-1 cursor-pointer"
              >
                <span>Try Copilot</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Card 3 */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col justify-between">
            <div>
              <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mb-4">
                <Clock className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                Expiry Sentinel & Vault
              </h3>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                Organizes products by active, expiring, and expired warranty terms. Provides proactive in-app reminders 30–45 days before expiration so you can resolve lingering hardware quirks before coverage lapses.
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-emerald-600">Coverage Tracking</span>
              <button
                onClick={() => onNavigate("dashboard")}
                className="text-xs font-semibold text-slate-700 hover:text-emerald-600 flex items-center gap-1 cursor-pointer"
              >
                <span>View Vault</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* How it Works / Workflow */}
      <section className="bg-white border-y border-slate-200 py-16 px-6 lg:px-12">
        <div className="max-w-5xl mx-auto">
          <div className="max-w-xl mb-12">
            <span className="text-xs font-semibold text-blue-600 uppercase tracking-wider">
              Step-by-step workflow
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
              From crumpled receipt to approved warranty repair
            </h2>
          </div>

          <div className="grid md:grid-cols-4 gap-6">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-bold text-blue-600 font-mono mb-2">01. SNAP & UPLOAD</div>
              <h4 className="text-sm font-semibold text-slate-900">Upload Receipt</h4>
              <p className="mt-1 text-xs text-slate-600">
                Snap a photo or drop a PDF. Gemini extracts store, model, serial, and terms.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-bold text-blue-600 font-mono mb-2">02. VERIFY & SAVE</div>
              <h4 className="text-sm font-semibold text-slate-900">User Confirmation</h4>
              <p className="mt-1 text-xs text-slate-600">
                Review low-confidence fields, edit values, and save to your encrypted vault.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-bold text-blue-600 font-mono mb-2">03. REPORT ISSUE</div>
              <h4 className="text-sm font-semibold text-slate-900">Copilot Diagnosis</h4>
              <p className="mt-1 text-xs text-slate-600">
                Describe the defect. AI analyzes clauses, flags exclusion risks, and checks evidence.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="text-xs font-bold text-blue-600 font-mono mb-2">04. SEND & RESOLVE</div>
              <h4 className="text-sm font-semibold text-slate-900">Formal Claim Letter</h4>
              <p className="mt-1 text-xs text-slate-600">
                Draft an editable claim request using details and clauses supported by your uploaded evidence.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Privacy Notice */}
      <section className="max-w-5xl mx-auto px-6 py-12">
        <div className="p-6 rounded-2xl bg-slate-900 text-white flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 text-blue-400">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Private, Secure & User-Owned</h3>
              <p className="mt-1 text-xs text-slate-300 max-w-xl leading-relaxed">
                Your purchase documents and serial numbers stay under your direct control. All Gemini API calls run securely through backend proxy routes without exposing keys or retaining third-party AI training cookies.
              </p>
            </div>
          </div>
          <button
            onClick={() => onNavigate("settings")}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Review Privacy Controls
          </button>
        </div>
      </section>
    </div>
  );
};
