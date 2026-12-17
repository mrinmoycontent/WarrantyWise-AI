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
  Search,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  X,
  FileQuestion,
  TrendingUp,
  RotateCcw,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { PolicyCitationCard } from "../components/PolicyCitationCard.tsx";
import { SeparatedCoverageView } from "../components/SeparatedCoverageView.tsx";
import { SafeActionsView } from "../components/SafeActionsView.tsx";
import { EvidenceChecklistView } from "../components/EvidenceChecklistView.tsx";
import { ClaimReportPreviewModal } from "../components/ClaimReportPreviewModal.tsx";
import {
  clearAllClaimsAsync,
  deleteClaimAsync,
  updateClaimStatusAsync,
  getActiveUserId,
} from "../services/storageService.ts";
import { evaluateClaimEvidenceConfidence } from "../utils/evidenceStatus.ts";
import { normalizeSavedClaimRecord } from "../utils/claimSanitizer.ts";
import { buildClaimReportData, type ClaimReportData } from "../utils/claimReportPdf.ts";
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
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [selectedClaimFallback, setSelectedClaimFallback] = useState<ClaimRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [activeModalTab, setActiveModalTab] = useState<"letter" | "coverage" | "evidence" | "actions" | "citations">("letter");
  const [copied, setCopied] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimSuccess, setClaimSuccess] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const [updatingStatusTarget, setUpdatingStatusTarget] = useState<ClaimRecord["status"] | null>(null);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const [isClearingClaims, setIsClearingClaims] = useState(false);
  const [confirmDeleteClaim, setConfirmDeleteClaim] = useState<ClaimRecord | null>(null);
  const [deletingClaimId, setDeletingClaimId] = useState<string | null>(null);
  const [reportPreviewData, setReportPreviewData] = useState<ClaimReportData | null>(null);

  const getNormalizedRecord = (claim: ClaimRecord) => {
    return normalizeSavedClaimRecord(claim, { products, warranties, documents });
  };

  const openClaimModal = (claim: ClaimRecord) => {
    setSelectedClaimId(claim.id);
    setSelectedClaimFallback(claim);
    setActiveModalTab("letter");
    setStatusSuccess(null);
    setClaimError(null);
  };

  const closeClaimModal = () => {
    setSelectedClaimId(null);
    setSelectedClaimFallback(null);
    setStatusSuccess(null);
    setUpdatingStatusTarget(null);
  };

  const filteredClaims = claims.filter((c) => {
    const matchesStatus = statusFilter === "all" || c.status === statusFilter;
    if (!matchesStatus) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const normalized = getNormalizedRecord(c);
    const haystack = [
      c.title,
      c.reportedProblem,
      normalized.product.name,
      normalized.product.brand,
      normalized.product.model,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  const handleRequestDeleteClaim = (claim: ClaimRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setClaimError(null);
    setClaimSuccess(null);
    setConfirmDeleteClaim(claim);
  };

  const handleConfirmDeleteSingleClaim = async () => {
    if (!confirmDeleteClaim || deletingClaimId) return;
    const targetId = confirmDeleteClaim.id;
    setDeletingClaimId(targetId);
    setClaimError(null);
    setClaimSuccess(null);
    try {
      await deleteClaimAsync(targetId);
      if (selectedClaimId === targetId) closeClaimModal();
      setConfirmDeleteClaim(null);
      setClaimSuccess("Deleted the selected claim record from your vault.");
    } catch (err) {
      setConfirmDeleteClaim(null);
      setClaimError(err instanceof Error ? err.message : "Could not delete claim record.");
    } finally {
      setDeletingClaimId(null);
    }
  };

  const handleConfirmClearClaims = async () => {
    if (isClearingClaims || claims.length === 0) return;
    const targetCount = claims.length;
    setIsClearingClaims(true);
    setClaimError(null);
    setClaimSuccess(null);
    try {
      const deletedCount = await clearAllClaimsAsync();
      closeClaimModal();
      setConfirmDeleteClaim(null);
      setIsClearConfirmOpen(false);
      const countUsed = deletedCount ?? targetCount;
      setClaimSuccess(
        `Cleared ${countUsed} claim record${countUsed === 1 ? "" : "s"}. Products, warranties, and documents remain intact.`
      );
    } catch (err) {
      setIsClearConfirmOpen(false);
      setClaimError(
        err instanceof Error ? err.message : "Could not clear claims. Your claim records remain unchanged."
      );
    } finally {
      setIsClearingClaims(false);
    }
  };

  const handleUpdateStatus = async (claim: ClaimRecord, newStatus: ClaimRecord["status"]) => {
    if (updatingStatusTarget) return;
    setUpdatingStatusTarget(newStatus);
    setClaimError(null);
    setStatusSuccess(null);
    setClaimSuccess(null);
    try {
      const updated = await updateClaimStatusAsync(claim.id, newStatus);
      setSelectedClaimId(updated.id);
      setSelectedClaimFallback(updated);
      const label =
        newStatus === "submitted"
          ? "Submitted"
          : newStatus === "approved"
          ? "Approved"
          : "Repaired / Resolved";
      setStatusSuccess(`Claim status updated to "${label}".`);
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : "Could not update claim status.");
    } finally {
      setUpdatingStatusTarget(null);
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

  const activeSelectedClaim = selectedClaimId
    ? claims.find((c) => c.id === selectedClaimId) || selectedClaimFallback
    : null;
  const normalizedSelected = activeSelectedClaim ? getNormalizedRecord(activeSelectedClaim) : null;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between pb-4 border-b border-[#D8D5CE] gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-[#0F766E] mb-1">
            <Clock className="w-3.5 h-3.5" />
            <span>Claims Vault &amp; Dispute Log</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0B132B] tracking-tight">
            Claims Vault &amp; Dispute History
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Records of active evaluations, generated claim letters, and resolution outcomes with supporting citations.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setClaimError(null);
              setClaimSuccess(null);
              setIsClearConfirmOpen(true);
            }}
            disabled={claims.length === 0 || isClearingClaims}
            className="px-3.5 py-2 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isClearingClaims ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Trash2 className="w-4 h-4" />
            )}
            <span>
              {isClearingClaims
                ? "Clearing..."
                : `Clear Claims${claims.length > 0 ? ` (${claims.length})` : ""}`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate("claim-copilot")}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>New Claim Copilot</span>
          </button>
        </div>
      </div>

      {/* Error & Success Banners */}
      {claimError && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{claimError}</span>
        </div>
      )}

      {claimSuccess && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{claimSuccess}</span>
        </div>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search claims by product, title, or issue..."
            aria-label="Search claim history"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-white border border-[#D8D5CE] text-[#0B132B] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
          />
        </div>

        <div className="flex items-center justify-between gap-2 p-1 bg-[#EAE8E3] rounded-lg overflow-x-auto">
          <div className="flex items-center gap-1">
            {["all", "potentially_covered", "potentially_excluded", "expired", "submitted", "approved", "resolved"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === st
                    ? "bg-white text-[#0B132B] shadow-2xs"
                    : "text-slate-600 hover:text-[#0B132B]"
                }`}
              >
                {st === "all"
                  ? "All Claims"
                  : st === "potentially_covered"
                  ? "Potentially Covered"
                  : st === "potentially_excluded"
                  ? "Potentially Excluded"
                  : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>
          {(statusFilter !== "all" || searchQuery.trim()) && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter("all");
                setSearchQuery("");
              }}
              className="px-2.5 py-1 text-xs text-[#1D4ED8] hover:underline font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              title="Reset search and filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Claims List */}
      {filteredClaims.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#D8D5CE] p-12 text-center">
          <Clock className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          {claims.length > 0 ? (
            <>
              <h3 className="text-base font-bold text-[#0B132B]">No claims match your search or filter</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                Clear your search query or select All Claims to view all {claims.length} saved claim record{claims.length === 1 ? "" : "s"}.
              </p>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("all");
                  setSearchQuery("");
                }}
                className="mt-4 px-4 py-2 bg-[#0B132B] text-white rounded-lg text-xs font-semibold hover:bg-[#162145] cursor-pointer"
              >
                Reset Search &amp; Filters
              </button>
            </>
          ) : (
            <>
              <h3 className="text-base font-bold text-[#0B132B]">No claims filed yet</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                When hardware develops a defect, use Claim Copilot to organize evidence and draft an editable claim letter.
              </p>
              <button
                type="button"
                onClick={() => onNavigate("claim-copilot")}
                className="mt-4 px-4 py-2 bg-[#1D4ED8] text-white rounded-lg text-xs font-semibold hover:bg-[#1E40AF] cursor-pointer"
              >
                Open Claim Copilot
              </button>
            </>
          )}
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
                data-claim-id={claim.id}
                onClick={() => openClaimModal(claim)}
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
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openClaimModal(claim);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 cursor-pointer"
                  >
                    View Letter & Reasoning
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleRequestDeleteClaim(claim, e)}
                    disabled={deletingClaimId === claim.id}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-50"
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
      {activeSelectedClaim && normalizedSelected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Claim Letter and Assessment Details"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-3 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge
                    status={activeSelectedClaim.status}
                    size="sm"
                    policyVerified={isWarrantyPolicyVerified(
                      normalizedSelected.warranty,
                      normalizedSelected.linkedDocs
                    )}
                  />
                  <span className="text-xs text-slate-400 font-mono">ID: {activeSelectedClaim.id.slice(0, 16)}</span>
                  {normalizedSelected.analysis?.final_assessment && (() => {
                    const modalEvidence = evaluateClaimEvidenceConfidence(normalizedSelected.analysis.final_assessment);
                    return (
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${modalEvidence.badgeClass}`}>
                        {modalEvidence.label}
                      </span>
                    );
                  })()}
                </div>
                <h2 className="text-lg font-bold text-slate-900 mt-2">
                  {activeSelectedClaim.title}
                </h2>
                <div className="text-xs text-slate-500">
                  Target Product:{" "}
                  {normalizedSelected.hasResolvedProduct
                    ? normalizedSelected.product.name
                    : "Removed product (historical record)"}{" "}
                  · Manifested: {activeSelectedClaim.problemDate}
                </div>
              </div>
              <button
                type="button"
                onClick={closeClaimModal}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close claim details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {claimError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{claimError}</span>
              </div>
            )}

            {statusSuccess && (
              <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{statusSuccess}</span>
              </div>
            )}

            {/* Status Switcher Buttons */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-slate-700">Update Resolution Standing:</span>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleUpdateStatus(activeSelectedClaim, "submitted")}
                  disabled={updatingStatusTarget !== null}
                  className={`px-2.5 py-1 rounded font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 ${
                    activeSelectedClaim.status === "submitted"
                      ? "bg-slate-900 text-white border border-slate-900"
                      : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {updatingStatusTarget === "submitted" && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>
                    {updatingStatusTarget === "submitted"
                      ? "Saving..."
                      : activeSelectedClaim.status === "submitted"
                      ? "Submitted ✓"
                      : "Mark Submitted"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleUpdateStatus(activeSelectedClaim, "approved")}
                  disabled={updatingStatusTarget !== null}
                  className={`px-2.5 py-1 rounded font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 ${
                    activeSelectedClaim.status === "approved"
                      ? "bg-emerald-800 text-white ring-2 ring-emerald-300"
                      : "bg-emerald-600 text-white hover:bg-emerald-700"
                  }`}
                >
                  {updatingStatusTarget === "approved" && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>
                    {updatingStatusTarget === "approved"
                      ? "Saving..."
                      : activeSelectedClaim.status === "approved"
                      ? "Approved ✓"
                      : "Mark Approved"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleUpdateStatus(activeSelectedClaim, "resolved")}
                  disabled={updatingStatusTarget !== null}
                  className={`px-2.5 py-1 rounded font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 ${
                    activeSelectedClaim.status === "resolved"
                      ? "bg-blue-800 text-white ring-2 ring-blue-300"
                      : "bg-blue-600 text-white hover:bg-blue-700"
                  }`}
                >
                  {updatingStatusTarget === "resolved" && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>
                    {updatingStatusTarget === "resolved"
                      ? "Saving..."
                      : activeSelectedClaim.status === "resolved"
                      ? "Repaired / Resolved ✓"
                      : "Mark Repaired / Resolved"}
                  </span>
                </button>
              </div>
            </div>

            {/* Modal Navigation Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl overflow-x-auto text-xs">
              <button
                type="button"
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
                type="button"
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
                type="button"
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
                type="button"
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
                type="button"
                onClick={() => setActiveModalTab("citations")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeModalTab === "citations"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Policy Citations ({normalizedSelected.analysis.final_assessment?.supporting_clauses?.length || 0})
              </button>
            </div>

            {/* Tab 1: Claim Letter */}
            {activeModalTab === "letter" && (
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
                    <div className="flex items-center gap-3 flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleCopy(normalizedSelected.claimDraft.body)}
                        className="text-xs text-blue-600 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied ? "Copied" : "Copy Letter"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(activeSelectedClaim)}
                        className="text-xs text-slate-600 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download .txt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setReportPreviewData(
                            buildClaimReportData({
                              ownerUserId: getActiveUserId(),
                              claim: activeSelectedClaim,
                              product: normalizedSelected.product,
                              warranty: normalizedSelected.warranty,
                              documents: normalizedSelected.linkedDocs,
                              analysis: normalizedSelected.analysis,
                              draftOverride: normalizedSelected.claimDraft,
                            })
                          )
                        }
                        className="px-2.5 py-1 rounded-md bg-[#0B132B] hover:bg-[#162145] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Preview &amp; Export PDF</span>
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
                {normalizedSelected.analysis.coverage_assessment ? (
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
                {normalizedSelected.analysis.evidence_checklist ? (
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
                {normalizedSelected.analysis.recommended_actions ? (
                  <SafeActionsView
                    actions={normalizedSelected.analysis.recommended_actions}
                    productCategory={normalizedSelected.product.category}
                    productName={normalizedSelected.product.name}
                    reportedProblem={activeSelectedClaim.reportedProblem}
                    symptoms={activeSelectedClaim.symptoms}
                    physicalDamage={activeSelectedClaim.physicalDamage}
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
                {normalizedSelected.analysis.final_assessment?.supporting_clauses &&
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
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() =>
                  setReportPreviewData(
                    buildClaimReportData({
                      ownerUserId: getActiveUserId(),
                      claim: activeSelectedClaim,
                      product: normalizedSelected.product,
                      warranty: normalizedSelected.warranty,
                      documents: normalizedSelected.linkedDocs,
                      analysis: normalizedSelected.analysis,
                      draftOverride: normalizedSelected.claimDraft,
                    })
                  )
                }
                className="px-3.5 py-2 bg-[#0B132B] hover:bg-[#162145] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Export Claim Report PDF</span>
              </button>
              <button
                type="button"
                onClick={closeClaimModal}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Close Vault Record
              </button>
            </div>
          </div>
        </div>
      )}

      <ClaimReportPreviewModal
        report={reportPreviewData}
        onClose={() => setReportPreviewData(null)}
      />

      {/* Clear Claims Confirmation Modal */}
      {isClearConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Clear Claims"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-100 text-rose-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Clear All Claims ({claims.length})?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  This will permanently delete all{" "}
                  <strong>{claims.length}</strong> claim record
                  {claims.length === 1 ? "" : "s"} from your claims vault. Your
                  registered products, warranties, invoices, and uploaded
                  documents will not be deleted.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsClearConfirmOpen(false)}
                disabled={isClearingClaims}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmClearClaims()}
                disabled={isClearingClaims}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {isClearingClaims && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isClearingClaims
                    ? "Clearing..."
                    : `Clear ${claims.length} Claim${claims.length === 1 ? "" : "s"}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single Claim Delete Confirmation Modal */}
      {confirmDeleteClaim && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Claim"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-100 text-rose-700 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Delete Claim Record?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Are you sure you want to delete{" "}
                  <strong>{confirmDeleteClaim.title}</strong>? Your linked
                  product, warranty, and invoices will stay intact.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteClaim(null)}
                disabled={deletingClaimId !== null}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteSingleClaim()}
                disabled={deletingClaimId !== null}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {deletingClaimId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{deletingClaimId ? "Deleting..." : "Delete Claim"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
