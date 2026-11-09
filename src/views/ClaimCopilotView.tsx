/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  FileText,
  Copy,
  Check,
  Download,
  Send,
  HelpCircle,
  Clock,
  ArrowRight,
  Save,
  CheckCircle2,
  Info,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { runClaimCopilotApi, chatCopilotApi } from "../services/apiClient.ts";
import { saveClaim, getUserProfile } from "../services/storageService.ts";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { SeparatedCoverageView } from "../components/SeparatedCoverageView.tsx";
import { EvidenceChecklistView } from "../components/EvidenceChecklistView.tsx";
import { SafeActionsView } from "../components/SafeActionsView.tsx";
import { FinalAssessmentCard } from "../components/FinalAssessmentCard.tsx";
import { PolicyCitationCard } from "../components/PolicyCitationCard.tsx";
import type {
  ProductItem,
  WarrantyRecord,
  ClaimCopilotAnalysis,
  ClaimRecord,
  UserProfile,
} from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface ClaimCopilotViewProps {
  products: ProductItem[];
  warranties: WarrantyRecord[];
  selectedProduct?: ProductItem;
  user: UserProfile;
  onNavigate: (view: NavView) => void;
  onClaimSaved?: (claim: ClaimRecord) => void;
}

export const ClaimCopilotView: React.FC<ClaimCopilotViewProps> = ({
  products,
  warranties,
  selectedProduct,
  user,
  onNavigate,
  onClaimSaved,
}) => {
  // Current active product
  const [activeProductId, setActiveProductId] = useState<string>(
    selectedProduct?.id || (products.length > 0 ? products[0].id : "")
  );

  const activeProduct = products.find((p) => p.id === activeProductId);
  const activeWarranty = warranties.find((w) => w.productId === activeProductId);

  // Form input state
  const [reportedProblem, setReportedProblem] = useState("");
  const [problemDate, setProblemDate] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [previousRepairs, setPreviousRepairs] = useState("");
  const [physicalDamage, setPhysicalDamage] = useState("");
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Results
  const [analysis, setAnalysis] = useState<ClaimCopilotAnalysis | null>(null);
  const [claimTitle, setClaimTitle] = useState("");
  const [editableDraft, setEditableDraft] = useState({
    subject: "",
    recipient: "",
    body: "",
    resolution: "",
  });

  // Copilot Multi-turn Chat
  const [chatMessages, setChatMessages] = useState<
    Array<{ role: "user" | "assistant"; content: string }>
  >([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatSending, setIsChatSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Common quick symptom tags
  const symptomPresets = [
    "Device will not turn on / No power",
    "Screen flickering or display lines",
    "Intermittent shutdown during use",
    "Motor stuttering or cutting off",
    "Excessive overheating or thermal throttle",
    "Battery drains in under 1 hour",
    "Charging port loose / intermittent connection",
    "Unusual buzzing, rattling, or whining noise",
  ];

  const toggleSymptom = (s: string) => {
    if (selectedSymptoms.includes(s)) {
      setSelectedSymptoms(selectedSymptoms.filter((item) => item !== s));
    } else {
      setSelectedSymptoms([...selectedSymptoms, s]);
    }
  };

  const handleRunCopilot = async () => {
    const latestProfile = getUserProfile();
    const hasConsent = Boolean(user.consentAiProcessing || latestProfile.consentAiProcessing);
    if (!hasConsent) {
      setError("AI processing is disabled. Enable it in Settings & Privacy before using Claim Copilot.");
      return;
    }
    if (!activeProduct) {
      setError("Please select a registered product first.");
      return;
    }
    if (!reportedProblem.trim()) {
      setError("Please describe the problem you are experiencing.");
      return;
    }

    setIsEvaluating(true);
    setError(null);
    setSavedSuccess(false);

    try {
      const result = await runClaimCopilotApi({
        product: activeProduct,
        warranty: activeWarranty,
        reportedProblem,
        problemDate,
        symptoms:
          selectedSymptoms.length > 0 ? selectedSymptoms : [reportedProblem],
        previousRepairs,
        physicalDamage,
      });

      setAnalysis(result);
      setClaimTitle(result.claim_draft.subject);
      setEditableDraft({
        subject: result.claim_draft.subject,
        recipient: result.claim_draft.recipient_type,
        body: result.claim_draft.body,
        resolution: result.claim_draft.requested_resolution,
      });

      // Initial chat greeting emphasizing evidence rigor
      setChatMessages([
        {
          role: "assistant",
          content: `I've analyzed your ${activeProduct.name} using the enhanced 5-point Claim Adjudication framework.
- **Standing**: ${result.claim_status.replace("_", " ").toUpperCase()} (${result.final_assessment?.confidence_score || 80}% confidence)
- **Policy Evidence**: All cited clauses cite uploaded document pages; unverified clauses are labeled AI interpretations.
- **Coverage Tiers**: Confirmed coverage, potential coverage, potential exclusions (which are never equated with automatic rejection), and unknown information are separated.
- **Safety**: Safe actions exclude opening appliances and forbid return shipping prior to RMA authorization.

Review the evidence and identified information gaps below. Warranty decisions remain with the provider.`,
        },
      ]);
    } catch (err: unknown) {
      console.error("Claim copilot error:", err);
      const msg = err instanceof Error ? err.message : "Failed to run Copilot";
      setError(msg);
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleSendChatMessage = async () => {
    const latestProfile = getUserProfile();
    const hasConsent = Boolean(user.consentAiProcessing || latestProfile.consentAiProcessing);
    if (!hasConsent) {
      setError("AI processing is disabled. Enable it in Settings & Privacy before using Claim Copilot.");
      return;
    }
    if (!chatInput.trim() || !activeProduct) return;

    const userMsg = chatInput.trim();
    setChatInput("");
    const newHistory = [...chatMessages, { role: "user" as const, content: userMsg }];
    setChatMessages(newHistory);
    setIsChatSending(true);

    try {
      const res = await chatCopilotApi(userMsg, {
        product: activeProduct,
        warranty: activeWarranty,
        currentAnalysis: analysis || undefined,
        history: newHistory,
      });

      setChatMessages([
        ...newHistory,
        { role: "assistant" as const, content: res.reply },
      ]);
    } catch (err) {
      console.error("Chat error:", err);
      setChatMessages([
        ...newHistory,
        {
          role: "assistant" as const,
          content:
            "I couldn't reach the analysis service just now. No new warranty or legal conclusion has been added. Please try again when the service is available.",
        },
      ]);
    } finally {
      setIsChatSending(false);
    }
  };

  const handleCopyDraft = () => {
    const textToCopy = `Subject: ${editableDraft.subject}\nTo: ${editableDraft.recipient}\n\n${editableDraft.body}\n\nRequested Resolution: ${editableDraft.resolution}`;
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadDraft = () => {
    const textToSave = `========================================================\nWARRANTYWISE AI - FORMAL CONSUMER CLAIM NOTICE\n========================================================\n\nSubject: ${editableDraft.subject}\nRecipient: ${editableDraft.recipient}\nDate Generated: ${new Date().toLocaleDateString()}\n\nProduct: ${activeProduct?.name} (${activeProduct?.brand} ${activeProduct?.model})\nSerial Number: ${activeProduct?.serialNumber}\nPurchase Date: ${activeProduct?.purchaseDate} (${activeProduct?.retailer})\n\n--------------------------------------------------------\nCLAIM BODY\n--------------------------------------------------------\n${editableDraft.body}\n\n--------------------------------------------------------\nREQUESTED RESOLUTION\n--------------------------------------------------------\n${editableDraft.resolution}\n\n--------------------------------------------------------\nEVIDENCE ATTACHMENT CHECKLIST\n--------------------------------------------------------\n${(analysis?.evidence_checklist || []).map((e) => `[${e.status.toUpperCase()}] ${e.item} - ${e.reason}`).join("\n")}\n\nGenerated with WarrantyWise AI Copilot.`;

    const blob = new Blob([textToSave], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Warranty_Claim_${activeProduct?.brand}_${activeProduct?.model}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToVault = () => {
    if (!activeProduct || !analysis) return;

    const newClaim: ClaimRecord = {
      id: `claim_${Date.now()}`,
      productId: activeProduct.id,
      userId: user.id,
      title: claimTitle || editableDraft.subject,
      reportedProblem,
      problemDate,
      symptoms: selectedSymptoms.length > 0 ? selectedSymptoms : [reportedProblem],
      previousRepairs,
      physicalDamage,
      status: analysis.claim_status,
      copilotAnalysis: analysis,
      claimDraft: {
        subject: editableDraft.subject,
        recipient_type: editableDraft.recipient,
        body: editableDraft.body,
        evidence_attachments_list: analysis.claim_draft.evidence_attachments_list,
        requested_resolution: editableDraft.resolution,
        legal_basis_summary: analysis.claim_draft.legal_basis_summary,
      },
      userApproved: true,
      submissionDate: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    saveClaim(newClaim);
    setSavedSuccess(true);
    if (onClaimSaved) {
      onClaimSaved(newClaim);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
          <Sparkles className="w-4 h-4" />
          <span>Module 2 Autonomous Claim Copilot</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
          Evidence-Based Claim Copilot
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-3xl leading-relaxed">
          Diagnostic reasoning engine adhering to strict consumer warranty guidelines: verified document clause citations, 4-tier coverage separation, policy-backed evidence checklists, safe practical next steps, and comprehensive final assessments.
        </p>
      </div>

      {/* 5 Core Principles Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" /> 1. Policy Evidence
          </div>
          <div className="text-[11px] text-slate-600">Exact page & quote citations from verified docs only.</div>
        </div>
        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700 flex items-center gap-1">
            <Info className="w-3.5 h-3.5" /> 2. 4-Tier Coverage
          </div>
          <div className="text-[11px] text-slate-600">Potential exclusions are never automatic rejections.</div>
        </div>
        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 flex items-center gap-1">
            <FileText className="w-3.5 h-3.5" /> 3. Evidence Rigor
          </div>
          <div className="text-[11px] text-slate-600">Items only marked required if mandated by policy.</div>
        </div>
        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5" /> 4. Safe Next Steps
          </div>
          <div className="text-[11px] text-slate-600">No unsafe opening; no return shipping before RMA.</div>
        </div>
        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1 col-span-2 sm:col-span-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-purple-700 flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5" /> 5. Final Assessment
          </div>
          <div className="text-[11px] text-slate-600">Confidence meter & mandatory human verification check.</div>
        </div>
      </div>

      {/* Product Selector Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="text-xs font-bold text-slate-700 whitespace-nowrap">
            Select Product:
          </label>
          <select
            value={activeProductId}
            onChange={(e) => {
              setActiveProductId(e.target.value);
              setAnalysis(null);
            }}
            className="px-3 py-1.5 text-xs font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-blue-600"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.brand} {p.name} ({p.model})
              </option>
            ))}
          </select>
        </div>

        {activeProduct && (
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span>S/N: <span className="font-mono text-slate-800">{activeProduct.serialNumber}</span></span>
            <span aria-hidden="true">·</span>
            <StatusBadge status={activeProduct.status} size="sm" />
          </div>
        )}
      </div>

      {/* Intake Diagnosis Form */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <span>1. What defect or symptom occurred?</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Describe the failure in plain language. Be specific about when and how it manifested.
          </p>
        </div>

        <div>
          <textarea
            rows={3}
            value={reportedProblem}
            onChange={(e) => setReportedProblem(e.target.value)}
            placeholder="e.g. Unit started pulsing three times and shutting off after 2 seconds. The display reports an airway blockage even though filter is completely dry and clean."
            className="w-full p-3.5 rounded-xl border border-slate-300 focus:outline-blue-600 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400"
          />
        </div>

        {/* Common Symptoms Presets */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-2">
            Quick Select Common Symptoms:
          </label>
          <div className="flex flex-wrap gap-2">
            {symptomPresets.map((symp) => {
              const isSelected = selectedSymptoms.includes(symp);
              return (
                <button
                  key={symp}
                  type="button"
                  onClick={() => toggleSymptom(symp)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                  }`}
                >
                  {symp}
                </button>
              );
            })}
          </div>
        </div>

        {/* Details Grid */}
        <div className="grid sm:grid-cols-3 gap-4 pt-2 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Date Problem Manifested
            </label>
            <input
              type="date"
              value={problemDate}
              onChange={(e) => setProblemDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Previous Repair History
            </label>
            <input
              type="text"
              value={previousRepairs}
              onChange={(e) => setPreviousRepairs(e.target.value)}
              placeholder="e.g. None or Factory servicing in May"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Any Physical Damage / Drop?
            </label>
            <select
              value={physicalDamage}
              onChange={(e) => setPhysicalDamage(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
            >
              <option value="None">None (Pristine / Normal wear)</option>
              <option value="Minor cosmetic scratches">Minor cosmetic scratches</option>
              <option value="Small casing hairline crack">Small casing hairline crack</option>
              <option value="Accidental drop reported">Accidental drop reported</option>
            </select>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="pt-2 flex justify-end">
          <button
            onClick={handleRunCopilot}
            disabled={isEvaluating}
            className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-md shadow-blue-500/20 flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
          >
            {isEvaluating ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent animate-spin rounded-full"></div>
                <span>Adjudicating with Gemini 3.8 Flash...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Evaluate Coverage & Run Claim Copilot</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Analysis Results View */}
      {analysis && (
        <div className="space-y-8">
          {/* SECTION 5: FINAL ASSESSMENT CARD (Shown at top for immediate clarity) */}
          {analysis.final_assessment && (
            <FinalAssessmentCard finalAssessment={analysis.final_assessment} />
          )}

          {/* SECTION 2: SEPARATED 4-TIER COVERAGE ASSESSMENT */}
          {analysis.coverage_assessment && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-blue-600">
                  Requirement 2
                </span>
                <h3 className="text-lg font-bold text-slate-950">
                  Separated Coverage Adjudication
                </h3>
              </div>
              <SeparatedCoverageView coverageAssessment={analysis.coverage_assessment} />
            </div>
          )}

          {/* SECTION 3: 4-TIER EVIDENCE CHECKLIST */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-600">
                Requirement 3
              </span>
              <h3 className="text-lg font-bold text-slate-950">
                Evidence Verification Checklist
              </h3>
            </div>
            <EvidenceChecklistView items={analysis.evidence_checklist} />
          </div>

          {/* SECTION 4: SAFE PRACTICAL NEXT ACTIONS */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-600">
                Requirement 4
              </span>
              <h3 className="text-lg font-bold text-slate-950">
                Safety & RMA Next Actions
              </h3>
            </div>
            <SafeActionsView actions={analysis.recommended_actions} />
          </div>

          {/* SECTION 1: VERIFIED POLICY CITATIONS INVENTORY */}
          {analysis.final_assessment?.supporting_clauses && analysis.final_assessment.supporting_clauses.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-600">
                    Requirement 1
                  </span>
                  <h3 className="text-base font-bold text-slate-950">
                    Policy Evidence Citations
                  </h3>
                </div>
                <span className="text-xs text-slate-500 font-mono">
                  {analysis.final_assessment.supporting_clauses.length} Citations Verified
                </span>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                {analysis.final_assessment.supporting_clauses.map((clause, idx) => (
                  <PolicyCitationCard key={idx} citation={clause} />
                ))}
              </div>
            </div>
          )}

          {/* Generated Formal Claim Draft (User Editable) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-200 gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <span>Formal Claim Letter Draft</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Evidence-grounded RMA request ready to send to manufacturer or retailer.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={handleCopyDraft}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Letter</span>
                    </>
                  )}
                </button>
                <button
                  onClick={handleDownloadDraft}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .txt</span>
                </button>
                <button
                  onClick={handleSaveToVault}
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save to Claim Vault</span>
                </button>
              </div>
            </div>

            {savedSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Claim saved to your claims vault! You can track resolution in Claims Vault.</span>
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Subject Line</label>
                <input
                  type="text"
                  value={editableDraft.subject}
                  onChange={(e) => setEditableDraft({ ...editableDraft, subject: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900 text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Recipient Department</label>
                <input
                  type="text"
                  value={editableDraft.recipient}
                  onChange={(e) => setEditableDraft({ ...editableDraft, recipient: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900 text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Claim Letter Content</label>
                <textarea
                  rows={8}
                  value={editableDraft.body}
                  onChange={(e) => setEditableDraft({ ...editableDraft, body: e.target.value })}
                  className="w-full p-3 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 leading-relaxed"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Requested Resolution</label>
                <input
                  type="text"
                  value={editableDraft.resolution}
                  onChange={(e) => setEditableDraft({ ...editableDraft, resolution: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Multi-turn Copilot Conversation Drawer */}
          <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Claim Copilot Live Dialogue</h4>
                  <div className="text-[11px] text-slate-400">Ask clarifying questions, negotiate terms, or refine evidence</div>
                </div>
              </div>
            </div>

            {/* Chat Messages Feed */}
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1 text-xs">
              {chatMessages.map((msg, i) => (
                <div
                  key={i}
                  className={`p-3 rounded-xl max-w-xl ${
                    msg.role === "user"
                      ? "ml-auto bg-blue-600 text-white"
                      : "mr-auto bg-slate-800 text-slate-200 border border-slate-700"
                  }`}
                >
                  <div className="text-[10px] font-bold text-slate-400 mb-1">
                    {msg.role === "user" ? "You" : "WarrantyWise Copilot"}
                  </div>
                  <div className="leading-relaxed whitespace-pre-wrap">{msg.content}</div>
                </div>
              ))}
            </div>

            {/* Input Bar */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSendChatMessage()}
                placeholder="e.g. Can the store reject this if I don't have the original packaging box?"
                className="flex-1 px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 focus:outline-blue-500 text-xs text-white placeholder:text-slate-500"
              />
              <button
                onClick={handleSendChatMessage}
                disabled={isChatSending}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
