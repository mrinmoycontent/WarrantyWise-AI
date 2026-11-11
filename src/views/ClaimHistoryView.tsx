/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  Clock,
  Sparkles,
  FileText,
  Copy,
  Check,
  Download,
  Trash2,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  X,
  FileQuestion,
  TrendingUp,
  RotateCcw,
} from "lucide-react";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { PolicyCitationCard } from "../components/PolicyCitationCard.tsx";
import { SeparatedCoverageView } from "../components/SeparatedCoverageView.tsx";
import { SafeActionsView } from "../components/SafeActionsView.tsx";
import { EvidenceChecklistView } from "../components/EvidenceChecklistView.tsx";
import { deleteClaimAsync, saveClaimAsync, clearClaimsAsync } from "../services/storageService.ts";
import { evaluateClaimEvidenceConfidence } from "../utils/evidenceStatus.ts";
import { normalizeSavedClaimRecord } from "../utils/claimSanitizer.ts";
import { isWarrantyPolicyVerified } from "../utils/warrantyExtraction.ts";
import type {
  ClaimRecord,
  ProductItem,
  UploadedDocument,
  WarrantyRecord,
} from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface ClaimHistoryViewProps {
  claims: ClaimRecord[];
  products: ProductItem[];
  warranties?: WarrantyRecord[];
  documents?: UploadedDocument[];
  onNavigate: (view: NavView) => void;
  onSelectProductForClaim: (product: ProductItem) => void;
}

export const ClaimHistoryView: React.FC<ClaimHistoryViewProps> = ({
  claims,
  products,
  warranties = [],
  documents = [],
  onNavigate,
  onSelectProductForClaim,
}) => {
  const [selectedClaim, setSelectedClaim] = useState<ClaimRecord | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [activeModalTab, setActiveModalTab] = useState<"letter" | "coverage" | "evidence" | "actions" | "citations">("letter");
  const [copied, setCopied] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [clearSuccessMessage, setClearSuccessMessage] = useState<string | null>(null);

  const handleClearClaims = async () => {
    const totalCount = claims.length;
    if (totalCount === 0) return;
    const confirmMessage = `Are you sure you want to clear all ${totalCount} claim record${totalCount > 1 ? "s" : ""} from your Claims Vault? Products, warranties, and documents will NOT be affected.`;
    if (!window.confirm(confirmMessage)) return;

    setIsClearing(true);
    setClaimError(null);
    setClearSuccessMessage(null);
    try {
      const deletedCount = await clearClaimsAsync();
      setSelectedClaim(null);
      setClearSuccessMessage(`Successfully cleared ${deletedCount} claim record${deletedCount > 1 ? "s" : ""} from your vault.`);
      setTimeout(() => setClearSuccessMessage(null), 4000);
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : "Failed to clear claims. Please retry.");
    } finally {
      setIsClearing(false);
    }
  };

  const getNormalizedRecord = (claim: ClaimRecord) => {
    return normalizeSavedClaimRecord(claim, { products, warranties, documents });
  };

  const filteredClaims = claims.filter((c) => {
    if (statusFilter === "all") return true;
    return c.status === statusFilter;
  });

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Delete this claim record from your vault?")) return;
    setClaimError(null);
    try {
      await deleteClaimAsync(id);
      if (selectedClaim?.id === id) setSelectedClaim(null);
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : "Could not delete claim record.");
    }
  };

  const handleUpdateStatus = async (claim: ClaimRecord, newStatus: ClaimRecord["status"]) => {
    setClaimError(null);
    const updated = { ...claim, status: newStatus, updatedAt: new Date().toISOString() };
    try {
      await saveClaimAsync(updated);
      setSelectedClaim(updated);
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : "Could not update claim status.");
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = (claim: ClaimRecord) => {
    const normalized = getNormalizedRecord(claim);
    const textToSave = `========================================================\nWARRANTYWISE AI - CLAIM VAULT RECORD\n========================================================\n\nTitle: ${claim.title}\nStatus: ${claim.status}\nDate Reported: ${claim.problemDate}\n\nREASONING SUMMARY:\n${normalized.analysis.summary || "N/A"}\n\n--------------------------------------------------------\nDRAFTED DEMAND LETTER\n--------------------------------------------------------\n${normalized.claimDraft.body || "N/A"}\n\nRequested Resolution: ${normalized.claimDraft.requested_resolution || "N/A"}`;
    const blob = new Blob([textToSave], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Claim_Vault_${claim.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeSelectedClaim = selectedClaim
    ? claims.find((c) => c.id === selectedClaim.id) || selectedClaim
    : null;
  const normalizedSelected = activeSelectedClaim ? getNormalizedRecord(activeSelectedClaim) : null;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-200 gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
            <Clock className="w-4 h-4" />
            <span>Claims Vault & Resolution Tracker</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
            Claims Vault & Dispute History
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Records of active evaluations, generated formal demand letters, and resolution outcomes with full policy citations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {claims.length > 0 && (
            <button
              onClick={handleClearClaims}
              disabled={isClearing}
              className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              title="Clear all claims from Claims Vault"
            >
              <Trash2 className="w-4 h-4 text-rose-600" />
              <span>{isClearing ? "Clearing..." : "Clear Claims"}</span>
            </button>
          )}

          <button
            onClick={() => onNavigate("claim-copilot")}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>New Claim Copilot</span>
          </button>
        </div>
      </div>

      {/* Status Banners */}
      {clearSuccessMessage && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{clearSuccessMessage}</span>
        </div>
      )}

      {claimError && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{claimError}</span>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center justify-between gap-2 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
        <div className="flex items-center gap-1">
          {["all", "potentially_covered", "potentially_excluded", "expired", "approved", "resolved"].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                statusFilter === st
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {st === "all" ? "All Claims" : st.replace("_", " ").toUpperCase()}
            </button>
          ))}
        </div>
        {statusFilter !== "all" && (
          <button
            onClick={() => setStatusFilter("all")}
            className="px-2.5 py-1 text-xs text-blue-700 hover:text-blue-900 font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            title="Reset to All Claims"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filter</span>
          </button>
        )}
      </div>

      {/* Claims List */}
      {filteredClaims.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs">
          <Clock className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-900">No claims filed yet</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            When hardware acts up or stops working, the Claim Copilot diagnoses coverage and drafts an authoritative claim letter.
          </p>
          <button
            onClick={() => onNavigate("claim-copilot")}
            className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700 cursor-pointer"
          >
            Diagnose Issue Now
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredClaims.map((claim) => {
            const normalized = getNormalizedRecord(claim);
            const prod = normalized.product;
            const evidenceInfo = evaluateClaimEvidenceConfidence(normalized.analysis.final_assessment);
            return (
              <div
                key={claim.id}
                onClick={() => {
                  setSelectedClaim(claim);
                  setActiveModalTab("letter");
                }}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs hover:border-blue-300 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-3 mb-1.5 flex-wrap">
                    <StatusBadge
                      status={claim.status}
                      size="sm"
                      policyVerified={isWarrantyPolicyVerified(
                        normalized.warranty,
                        normalized.linkedDocs
                      )}
                    />
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {normalized.hasResolvedProduct
                        ? prod.name
                        : "Removed product (historical record)"}
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono">
                      Reported: {claim.problemDate}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${evidenceInfo.badgeClass}`}>
                      {evidenceInfo.label}
                    </span>
                  </div>

                  <h3 className="font-semibold text-sm text-slate-800 line-clamp-1">
                    {claim.title}
                  </h3>
                  <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                    {claim.reportedProblem}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedClaim(claim);
                      setActiveModalTab("letter");
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 cursor-pointer"
                  >
                    View Letter & Reasoning
                  </button>
                  <button
                    onClick={(e) => handleDelete(claim.id, e)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Delete claim"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Claim Modal View */}
      {selectedClaim && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-3 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge
                    status={selectedClaim.status}
                    size="sm"
                    policyVerified={isWarrantyPolicyVerified(
                      normalizedSelected?.warranty,
                      normalizedSelected?.linkedDocs
                    )}
                  />
                  <span className="text-xs text-slate-400 font-mono">ID: {selectedClaim.id.slice(0, 16)}</span>
                  {normalizedSelected?.analysis?.final_assessment && (() => {
                    const modalEvidence = evaluateClaimEvidenceConfidence(normalizedSelected.analysis.final_assessment);
                    return (
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${modalEvidence.badgeClass}`}>
                        {modalEvidence.label}
                      </span>
                    );
                  })()}
                </div>
                <h2 className="text-lg font-bold text-slate-900 mt-2">
                  {selectedClaim.title}
                </h2>
                <div className="text-xs text-slate-500">
                  Target Product:{" "}
                  {normalizedSelected?.hasResolvedProduct
                    ? normalizedSelected.product.name
                    : "Removed product (historical record)"}{" "}
                  · Manifested: {selectedClaim.problemDate}
                </div>
              </div>
              <button
                onClick={() => setSelectedClaim(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Status Switcher Buttons */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-slate-700">Update Resolution Standing:</span>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => handleUpdateStatus(selectedClaim, "submitted")}
                  className="px-2.5 py-1 bg-white border border-slate-300 rounded font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Mark Submitted
                </button>
                <button
                  onClick={() => handleUpdateStatus(selectedClaim, "approved")}
                  className="px-2.5 py-1 bg-emerald-600 text-white rounded font-semibold hover:bg-emerald-700 cursor-pointer"
                >
                  Mark Approved
                </button>
                <button
                  onClick={() => handleUpdateStatus(selectedClaim, "resolved")}
                  className="px-2.5 py-1 bg-blue-600 text-white rounded font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  Mark Repaired / Resolved
                </button>
              </div>
            </div>

            {/* Modal Navigation Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl overflow-x-auto text-xs">
              <button
                onClick={() => setActiveModalTab("letter")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeModalTab === "letter"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Claim Letter & Notice
              </button>
              <button
                onClick={() => setActiveModalTab("coverage")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeModalTab === "coverage"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                4-Tier Coverage Assessment
              </button>
              <button
                onClick={() => setActiveModalTab("evidence")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeModalTab === "evidence"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Evidence Checklist
              </button>
              <button
                onClick={() => setActiveModalTab("actions")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeModalTab === "actions"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Safe Next Actions
              </button>
              <button
                onClick={() => setActiveModalTab("citations")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeModalTab === "citations"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Policy Citations ({normalizedSelected?.analysis.final_assessment?.supporting_clauses?.length || 0})
              </button>
            </div>

            {/* Tab 1: Claim Letter */}
            {activeModalTab === "letter" && normalizedSelected && (
              <div className="space-y-4">
                {/* Copilot Reasoning Summary */}
                {normalizedSelected.analysis.summary && (
                  <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 text-xs space-y-2">
                    <div className="font-bold text-blue-900 text-sm flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-blue-600" />
                      <span>Copilot Reasoning Assessment</span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">
                      {normalizedSelected.analysis.summary}
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-xs text-slate-900">
                      Formal Letter Content (Recipient: {normalizedSelected.claimDraft.recipient_type})
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleCopy(normalizedSelected.claimDraft.body)}
                        className="text-xs text-blue-600 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied ? "Copied" : "Copy Letter"}</span>
                      </button>
                      <button
                        onClick={() => handleDownload(selectedClaim)}
                        className="text-xs text-slate-600 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download .txt</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-900 text-slate-200 font-mono text-xs whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                    {normalizedSelected.claimDraft.body}
                  </div>

                  <div className="text-xs text-slate-600 p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <strong>Requested Resolution:</strong> {normalizedSelected.claimDraft.requested_resolution}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: 4-Tier Coverage Assessment */}
            {activeModalTab === "coverage" && (
              <div className="space-y-4">
                {normalizedSelected?.analysis.coverage_assessment ? (
                  <SeparatedCoverageView
                    coverageAssessment={normalizedSelected.analysis.coverage_assessment}
                    hasPolicyDocument={isWarrantyPolicyVerified(
                      normalizedSelected.warranty,
                      normalizedSelected.linkedDocs
                    )}
                  />
                ) : (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No separated coverage assessment stored for this record.
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Evidence Checklist */}
            {activeModalTab === "evidence" && (
              <div className="space-y-4">
                {normalizedSelected?.analysis.evidence_checklist ? (
                  <EvidenceChecklistView items={normalizedSelected.analysis.evidence_checklist} />
                ) : (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No evidence checklist stored for this record.
                  </div>
                )}
              </div>
            )}

            {/* Tab 4: Safe Next Actions */}
            {activeModalTab === "actions" && (
              <div className="space-y-4">
                {normalizedSelected?.analysis.recommended_actions ? (
                  <SafeActionsView
                    actions={normalizedSelected.analysis.recommended_actions}
                    productCategory={normalizedSelected.product.category}
                    productName={normalizedSelected.product.name}
                    reportedProblem={selectedClaim.reportedProblem}
                    symptoms={selectedClaim.symptoms}
                    physicalDamage={selectedClaim.physicalDamage}
                  />
                ) : (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No safe actions stored for this record.
                  </div>
                )}
              </div>
            )}

            {/* Tab 5: Policy Citations */}
            {activeModalTab === "citations" && (
              <div className="space-y-3">
                <div className="text-xs text-slate-500">
                  Every citation below was verified against uploaded warranty documentation:
                </div>
                {normalizedSelected?.analysis.final_assessment?.supporting_clauses &&
                normalizedSelected.analysis.final_assessment.supporting_clauses.length > 0 ? (
                  <div className="space-y-2.5">
                    {normalizedSelected.analysis.final_assessment.supporting_clauses.map((c, i) => (
                      <PolicyCitationCard key={i} citation={c} />
                    ))}
                  </div>
                ) : (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No direct supporting clause citations recorded for this claim.
                  </div>
                )}
              </div>
            )}

            {/* Modal Footer */}
            <div className="flex justify-end pt-3 border-t border-slate-200">
              <button
                onClick={() => setSelectedClaim(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Close Vault Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
