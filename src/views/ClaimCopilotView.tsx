/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  FileText,
  Copy,
  Check,
  Download,
  Send,
  Save,
  CheckCircle2,
  Info,
  ShieldAlert,
  UserCheck,
  Package,
  Plus,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { runClaimCopilotApi, chatCopilotApi, formatExtractionError } from "../services/apiClient.ts";
import { saveClaimAsync, getUserProfile } from "../services/storageService.ts";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { SeparatedCoverageView } from "../components/SeparatedCoverageView.tsx";
import { EvidenceChecklistView } from "../components/EvidenceChecklistView.tsx";
import { SafeActionsView } from "../components/SafeActionsView.tsx";
import { FinalAssessmentCard } from "../components/FinalAssessmentCard.tsx";
import { PolicyCitationCard } from "../components/PolicyCitationCard.tsx";
import { ClaimReportPreviewModal } from "../components/ClaimReportPreviewModal.tsx";
import { evaluateClaimEvidenceConfidence } from "../utils/evidenceStatus.ts";
import { buildClaimReportData, type ClaimReportData } from "../utils/claimReportPdf.ts";
import { formatProductDisplayName } from "../utils/productFormat.ts";
import {
  classifySupportingDocuments,
  getLinkedDocumentsForProduct,
  isPolicyDocumentType,
  resolveEffectiveDocumentType,
} from "../utils/documentClassification.ts";
import { sanitizeClaimAnalysis } from "../utils/claimSanitizer.ts";
import {
  buildPolicyTermsExcerpt,
  hasExtractedWarrantyInfo,
  isWarrantyPolicyVerified,
  resolveEffectiveWarranty,
} from "../utils/warrantyExtraction.ts";
import type {
  ProductItem,
  WarrantyRecord,
  UploadedDocument,
  ServiceRecord,
  ClaimCopilotAnalysis,
  ClaimRecord,
  UserProfile,
} from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface ClaimCopilotViewProps {
  products: ProductItem[];
  warranties: WarrantyRecord[];
  documents?: UploadedDocument[];
  serviceHistory?: ServiceRecord[];
  selectedProduct?: ProductItem;
  isLoadingProducts?: boolean;
  productsLoadError?: string | null;
  onRefreshProducts?: () => Promise<unknown>;
  user: UserProfile;
  onNavigate: (view: NavView) => void;
  onClaimSaved?: (claim: ClaimRecord) => void;
}

export const ClaimCopilotView: React.FC<ClaimCopilotViewProps> = ({
  products,
  warranties,
  documents = [],
  serviceHistory = [],
  selectedProduct,
  isLoadingProducts = false,
  productsLoadError = null,
  onRefreshProducts,
  user,
  onNavigate,
  onClaimSaved,
}) => {
  // Controlled active product ID
  const [activeProductId, setActiveProductId] = useState<string>(
    () => selectedProduct?.id || (products.length > 0 ? products[0].id : "")
  );
  const lastSyncedExternalIdRef = useRef<string | undefined>(selectedProduct?.id);

  // Form input state
  const [reportedProblem, setReportedProblem] = useState("");
  const [problemDate, setProblemDate] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [previousRepairs, setPreviousRepairs] = useState("");
  const [physicalDamage, setPhysicalDamage] = useState("None");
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
  const [userApprovedDraft, setUserApprovedDraft] = useState(false);
  const [isSavingClaim, setIsSavingClaim] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveClaimError, setSaveClaimError] = useState<string | null>(null);
  const [isRefreshingProducts, setIsRefreshingProducts] = useState(false);
  const [reportPreviewData, setReportPreviewData] = useState<ClaimReportData | null>(null);

  const resetAssessmentState = (clearInputs = false) => {
    setAnalysis(null);
    setChatMessages([]);
    setChatInput("");
    setError(null);
    setSavedSuccess(false);
    setSaveClaimError(null);
    setUserApprovedDraft(false);
    setClaimTitle("");
    setEditableDraft({ subject: "", recipient: "", body: "", resolution: "" });
    if (clearInputs) {
      setReportedProblem("");
      setSelectedSymptoms([]);
      setPreviousRepairs("");
      setPhysicalDamage("None");
    }
  };

  // Sync when selectedProduct prop updates from another view (ProductsView, AddProductView, etc.)
  useEffect(() => {
    const incomingId = selectedProduct?.id;
    if (incomingId && incomingId !== lastSyncedExternalIdRef.current) {
      if (products.some((p) => p.id === incomingId)) {
        lastSyncedExternalIdRef.current = incomingId;
        if (incomingId !== activeProductId) {
          setActiveProductId(incomingId);
          resetAssessmentState(true);
        }
      }
    } else if (!incomingId) {
      lastSyncedExternalIdRef.current = undefined;
    }
  }, [selectedProduct?.id, products, activeProductId]);

  // Sync when products arrive asynchronously from Firestore or when a selected product is deleted
  useEffect(() => {
    if (products.length === 0) {
      if (activeProductId !== "") {
        setActiveProductId("");
        resetAssessmentState();
      }
      return;
    }

    const activeStillExists = products.some((p) => p.id === activeProductId);
    if (!activeStillExists) {
      const nextId =
        selectedProduct?.id && products.some((p) => p.id === selectedProduct.id)
          ? selectedProduct.id
          : products[0].id;
      setActiveProductId(nextId);
      resetAssessmentState(true);
    }
  }, [products, activeProductId, selectedProduct?.id]);

  const activeProduct = products.find((p) => p.id === activeProductId);
  const initialDocs = getLinkedDocumentsForProduct(documents, activeProduct, undefined);
  const activeWarranty = resolveEffectiveWarranty(
    activeProduct,
    (activeProduct?.warrantyId
      ? warranties.find((w) => w.id === activeProduct.warrantyId)
      : undefined) || warranties.find((w) => w.productId === activeProductId),
    warranties,
    initialDocs
  );
  const activeDocumentsRaw = getLinkedDocumentsForProduct(documents, activeProduct, activeWarranty);
  const classifiedActiveDocs = classifySupportingDocuments(
    activeDocumentsRaw.map((d) => {
      const effectiveType = resolveEffectiveDocumentType(d, activeWarranty);
      const hasDocWarranty = Boolean(d.extractionResult && hasExtractedWarrantyInfo(d.extractionResult.warranty));
      let excerpt: string | undefined;
      if (d.extractionResult && isPolicyDocumentType(effectiveType)) {
        excerpt = buildPolicyTermsExcerpt(d.extractionResult);
      } else if (hasDocWarranty && d.extractionResult) {
        const w = d.extractionResult.warranty;
        excerpt = [
          w.provider ? `Provider: ${w.provider}` : "",
          Number(w.duration_months) > 0 ? `Duration: ${w.duration_months} months` : "",
          w.start_date ? `Start Date: ${w.start_date}` : "",
          w.end_date ? `Expiry Date: ${w.end_date}` : "",
          w.parts_coverage ? `Parts Coverage: ${w.parts_coverage}` : "",
          w.labour_coverage ? `Labour Coverage: ${w.labour_coverage}` : "",
        ]
          .filter(Boolean)
          .join(" | ");
      }
      return {
        id: d.id,
        fileName: d.fileName,
        documentType: effectiveType,
        extractionResult: d.extractionResult,
        extractedWarrantyExcerpt: excerpt,
      };
    }),
    undefined,
    activeWarranty
  );
  const activeServiceHistory = serviceHistory.filter((s) => s.productId === activeProductId);

  const handleSelectProductChange = (newProductId: string) => {
    setActiveProductId(newProductId);
    resetAssessmentState(true);
  };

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
    // Discard prior assessment so cached symptoms/results cannot leak after symptoms change
    if (analysis) {
      resetAssessmentState(false);
    }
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

    // Clear any previous analysis/chat/draft state before evaluating the active issue
    resetAssessmentState(false);
    setIsEvaluating(true);

    try {
      const cleanedProblem = reportedProblem.trim();
      const copilotPayload = {
        product: activeProduct,
        warranty: activeWarranty,
        reportedProblem: cleanedProblem,
        problemDate,
        symptoms: [...selectedSymptoms],
        previousRepairs,
        physicalDamage,
        supportingDocuments: classifiedActiveDocs.map((d) => `${d.fileName} (${d.documentType})`),
        supportingDocumentRecords: classifiedActiveDocs.map((d) => ({
          id: d.id,
          fileName: d.fileName,
          documentType: d.documentType,
          extractedWarrantyExcerpt: d.extractedWarrantyExcerpt,
        })),
        serviceHistory: activeServiceHistory,
      };
      const rawResult = await runClaimCopilotApi(copilotPayload);
      const result = sanitizeClaimAnalysis(rawResult, copilotPayload);

      setAnalysis(result);
      setClaimTitle(result.claim_draft.subject);
      setEditableDraft({
        subject: result.claim_draft.subject,
        recipient: result.claim_draft.recipient_type,
        body: result.claim_draft.body,
        resolution: result.claim_draft.requested_resolution,
      });

      const evidenceConfidence = evaluateClaimEvidenceConfidence(result.final_assessment);
      const displayProductName = formatProductDisplayName(activeProduct.brand, activeProduct.name);

      // Initial chat greeting emphasizing evidence rigor and product-specific safety
      setChatMessages([
        {
          role: "assistant",
          content: `I've analyzed your ${displayProductName} using the 5-point Claim Adjudication framework.
- **Standing**: ${result.claim_status.replace("_", " ").toUpperCase()} (${evidenceConfidence.label} — ${evidenceConfidence.explanation})
- **Policy Evidence**: Cited clauses come strictly from uploaded warranty policy text when supplied; purchase invoices, manual entries, and unverified facts remain cleanly separated.
- **Coverage Tiers**: Confirmed coverage, potential coverage, potential exclusions (never treated as automatic rejection), and unknown information are separated.
- **Safety**: Precautions are tailored to your product category and reported defect, advising provider-approved steps and written return instructions before dispatch.

Review and approve the editable letter before external use. Warranty decisions remain solely with the provider.`,
        },
      ]);
    } catch (err: unknown) {
      console.error("Claim copilot error:", err);
      setError(formatExtractionError(err));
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
    if (!userApprovedDraft) return;
    const textToCopy = `Subject: ${editableDraft.subject}\nTo: ${editableDraft.recipient}\n\n${editableDraft.body}\n\nRequested Resolution: ${editableDraft.resolution}`;
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadDraft = () => {
    if (!userApprovedDraft) return;
    const displayProductName = formatProductDisplayName(activeProduct?.brand, activeProduct?.name);
    const textToSave = `========================================================\nWARRANTYWISE AI - FORMAL CONSUMER CLAIM NOTICE\n========================================================\n\nSubject: ${editableDraft.subject}\nRecipient: ${editableDraft.recipient}\nDate Generated: ${new Date().toLocaleDateString()}\n\nProduct: ${displayProductName}${activeProduct?.model ? ` (${activeProduct.model})` : ""}\nSerial Number: ${activeProduct?.serialNumber || "Not provided"}\nPurchase Date: ${activeProduct?.purchaseDate || "Not provided"}${activeProduct?.retailer ? ` (${activeProduct.retailer})` : ""}\n\n--------------------------------------------------------\nCLAIM BODY\n--------------------------------------------------------\n${editableDraft.body}\n\n--------------------------------------------------------\nREQUESTED RESOLUTION\n--------------------------------------------------------\n${editableDraft.resolution}\n\n--------------------------------------------------------\nEVIDENCE ATTACHMENT CHECKLIST\n--------------------------------------------------------\n${(analysis?.evidence_checklist || []).map((e) => `[${e.status.toUpperCase()}] ${e.item} - ${e.reason}`).join("\n")}\n\nGenerated with WarrantyWise AI Copilot.`;

    const blob = new Blob([textToSave], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Warranty_Claim_${activeProduct?.brand || "Product"}_${activeProduct?.model || "Draft"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToVault = async () => {
    if (!activeProduct || !analysis || isSavingClaim) return;

    setIsSavingClaim(true);
    setSaveClaimError(null);
    setSavedSuccess(false);

    const newClaim: ClaimRecord = {
      id: `claim_${Date.now()}`,
      productId: activeProduct.id,
      warrantyId: activeWarranty?.id,
      userId: user.id,
      title: claimTitle || editableDraft.subject || `${formatProductDisplayName(activeProduct.brand, activeProduct.name)} Claim`,
      reportedProblem,
      problemDate,
      symptoms: selectedSymptoms,
      previousRepairs,
      physicalDamage,
      status: analysis.claim_status,
      productSnapshot: { ...activeProduct },
      ...(activeWarranty ? { warrantySnapshot: { ...activeWarranty } } : {}),
      copilotAnalysis: analysis,
      claimDraft: {
        subject: editableDraft.subject,
        recipient_type: editableDraft.recipient,
        body: editableDraft.body,
        evidence_attachments_list: analysis.claim_draft.evidence_attachments_list,
        requested_resolution: editableDraft.resolution,
        legal_basis_summary: analysis.claim_draft.legal_basis_summary,
      },
      userApproved: userApprovedDraft,
      submissionDate: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveClaimAsync(newClaim);
      setSavedSuccess(true);
      if (onClaimSaved) {
        onClaimSaved(newClaim);
      }
    } catch (err) {
      console.error("Failed to save claim draft:", err);
      setSaveClaimError(
        err instanceof Error ? err.message : "Failed to save claim to your account. Please retry."
      );
    } finally {
      setIsSavingClaim(false);
    }
  };

  const handleManualRefreshProducts = async () => {
    if (!onRefreshProducts || isRefreshingProducts) return;
    setIsRefreshingProducts(true);
    try {
      await onRefreshProducts();
    } catch {
      // handled in storageService state
    } finally {
      setIsRefreshingProducts(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="pb-4 border-b border-[#D8D5CE]">
        <div className="text-[11px] font-semibold uppercase tracking-widest text-[#0F766E] mb-1">
          Claim Preparation &amp; Evidence Adjudication
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0B132B] tracking-tight">
          Evidence-Based Claim Copilot
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
          Evaluate reported symptoms against your saved invoice and policy records, verify evidence requirements, and draft an editable claim letter.
        </p>
      </div>

      {!user.consentAiProcessing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <strong>AI Processing Consent Required:</strong> AI claim analysis is off by default. Review the AI Processing Disclosure and enable consent in Settings &amp; Privacy to run Copilot evaluations.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate("legal")}
              className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-950 font-semibold cursor-pointer"
            >
              AI Disclosure
            </button>
            <button
              type="button"
              onClick={() => onNavigate("settings")}
              className="px-3 py-1.5 rounded-lg bg-[#0B132B] hover:bg-[#162145] text-white font-semibold cursor-pointer"
            >
              Open Settings
            </button>
          </div>
        </div>
      )}

      {/* Adjudication Framework Principles */}
      <div className="bg-white rounded-xl border border-[#D8D5CE] grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#E4E2DD] text-xs">
        <div className="p-3.5 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#0F766E] flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" /> Policy Grounding
          </div>
          <div className="text-[11px] text-slate-600">Verbatim citations from uploaded policy text only.</div>
        </div>
        <div className="p-3.5 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#1D4ED8] flex items-center gap-1">
            <Info className="w-3.5 h-3.5" /> 4-Tier Coverage
          </div>
          <div className="text-[11px] text-slate-600">Potential exclusions never force automatic rejection.</div>
        </div>
        <div className="p-3.5 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B132B] flex items-center gap-1">
            <FileText className="w-3.5 h-3.5" /> Evidence Rigor
          </div>
          <div className="text-[11px] text-slate-600">Items marked required only when policy mandates it.</div>
        </div>
        <div className="p-3.5 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5" /> Safe Actions
          </div>
          <div className="text-[11px] text-slate-600">Category-specific guidance &amp; written return instructions.</div>
        </div>
        <div className="p-3.5 space-y-1 col-span-2 sm:col-span-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5" /> Human Sign-Off
          </div>
          <div className="text-[11px] text-slate-600">Mandatory draft review before external dispatch.</div>
        </div>
      </div>

      {/* Product Selector Bar */}
      <div className="bg-white rounded-xl border border-[#D8D5CE] p-4 sm:p-5 space-y-3">
        {isLoadingProducts && products.length === 0 ? (
          <div className="flex items-center gap-3 py-2 text-xs font-medium text-slate-600">
            <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
            <span>Loading your registered products from your account...</span>
          </div>
        ) : productsLoadError && products.length === 0 ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
            <div className="flex items-center gap-2.5 text-xs text-rose-800 font-medium">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{productsLoadError}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onRefreshProducts && (
                <button
                  type="button"
                  onClick={handleManualRefreshProducts}
                  disabled={isRefreshingProducts}
                  className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingProducts ? "animate-spin" : ""}`} />
                  <span>Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate("add-product")}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Product</span>
              </button>
            </div>
          </div>
        ) : products.length === 0 ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-1">
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
                <Package className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-slate-900">
                  No registered products yet. Add a product before starting a warranty claim.
                </p>
                <p className="text-xs text-slate-500">
                  Register your hardware manually or scan an invoice to associate warranty evidence with this claim.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("add-product")}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Add Product</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 w-full lg:w-auto">
              <label
                htmlFor="claim-product-select"
                className="text-xs font-bold text-slate-700 whitespace-nowrap shrink-0"
              >
                Select Product:
              </label>
              <select
                id="claim-product-select"
                aria-label="Select Product"
                value={activeProductId}
                onChange={(e) => handleSelectProductChange(e.target.value)}
                className="w-full sm:w-auto min-w-[280px] md:min-w-[380px] min-h-[42px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded-xl hover:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 cursor-pointer"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.brand ? ` — ${p.brand}` : ""}
                    {p.model ? ` (${p.model})` : ""}
                  </option>
                ))}
              </select>
            </div>

            {activeProduct && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                <span>
                  S/N: <span className="font-mono font-semibold text-slate-800">{activeProduct.serialNumber || "Not provided"}</span>
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <StatusBadge
                  status={activeProduct.status}
                  size="sm"
                  policyVerified={isWarrantyPolicyVerified(activeWarranty, activeDocumentsRaw)}
                />
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>
                  Warranty:{" "}
                  <span className="font-semibold text-slate-800">
                    {activeWarranty
                      ? `${activeWarranty.provider || "Recorded"}${
                          isWarrantyPolicyVerified(activeWarranty, activeDocumentsRaw)
                            ? ""
                            : activeWarranty.verificationStatus === "manual_unverified"
                            ? " (Manual — Policy Unverified)"
                            : " (Policy Unverified)"
                        }`
                      : "Pending / Not attached"}
                  </span>
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>
                  Docs: <span className="font-semibold text-slate-800">{classifiedActiveDocs.length}</span>
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Intake Diagnosis Form */}
      <div className="bg-white rounded-xl border border-[#D8D5CE] p-6 space-y-6">
        {activeProduct && (
          <div className="rounded-lg bg-[#FAF9F6] border border-[#E4E2DD] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
              <span className="font-bold text-[#0B132B]">
                {activeProduct.brand ? `${activeProduct.brand} ` : ""}{activeProduct.name}
              </span>
              {activeProduct.purchaseDate && (
                <span>
                  Purchased: <span className="font-mono font-semibold">{activeProduct.purchaseDate}</span>
                </span>
              )}
              {activeWarranty?.endDate && (
                <span>
                  Recorded Expiry: <span className="font-mono font-semibold">{activeWarranty.endDate}</span>
                </span>
              )}
            </div>
            <span className="text-[11px] font-medium text-slate-500">
              {classifiedActiveDocs.length} linked document{classifiedActiveDocs.length === 1 ? "" : "s"}
            </span>
          </div>
        )}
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
            disabled={isEvaluating || !activeProduct}
            className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-md shadow-blue-500/20 flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isEvaluating ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent animate-spin rounded-full"></div>
                <span>Adjudicating with Gemini Flash...</span>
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

          {/* Separated 4-Tier Coverage Assessment */}
          {analysis.coverage_assessment && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                  Coverage Review
                </span>
                <h3 className="text-lg font-bold text-[#0B132B]">
                  Separated Coverage Adjudication
                </h3>
              </div>
              <SeparatedCoverageView
                coverageAssessment={analysis.coverage_assessment}
                hasPolicyDocument={isWarrantyPolicyVerified(activeWarranty, activeDocumentsRaw)}
              />
            </div>
          )}

          {/* Evidence Checklist */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                Documentation
              </span>
              <h3 className="text-lg font-bold text-[#0B132B]">
                Evidence Verification Checklist
              </h3>
            </div>
            <EvidenceChecklistView items={analysis.evidence_checklist} />
          </div>

          {/* Safe Next Actions */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                Precautions
              </span>
              <h3 className="text-lg font-bold text-[#0B132B]">
                Safe Next Actions &amp; Dispatch Guidance
              </h3>
            </div>
            <SafeActionsView
              actions={analysis.recommended_actions}
              productCategory={activeProduct?.category}
              productName={activeProduct?.name}
              reportedProblem={reportedProblem}
              symptoms={selectedSymptoms}
              physicalDamage={physicalDamage}
            />
          </div>

          {/* Verified Policy Citations Inventory */}
          {analysis.final_assessment?.supporting_clauses && analysis.final_assessment.supporting_clauses.length > 0 && (
            <div className="bg-white rounded-xl border border-[#D8D5CE] p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E4E2DD]">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                    Source Excerpts
                  </span>
                  <h3 className="text-base font-bold text-[#0B132B]">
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
                  Review, edit, and approve this evidence-grounded letter before copying or sending to a manufacturer or retailer.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleCopyDraft}
                  disabled={!userApprovedDraft}
                  title={!userApprovedDraft ? "Approve this draft below before copying for external use" : "Copy claim letter"}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                  type="button"
                  onClick={handleDownloadDraft}
                  disabled={!userApprovedDraft}
                  title={!userApprovedDraft ? "Approve this draft below before exporting for external use" : "Download .txt letter"}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .txt</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!activeProduct || !analysis) return;
                    setReportPreviewData(
                      buildClaimReportData({
                        ownerUserId: user.id,
                        product: activeProduct,
                        warranty: activeWarranty,
                        documents: activeDocumentsRaw,
                        analysis,
                        claim: {
                          id: "Draft",
                          productId: activeProduct.id,
                          warrantyId: activeWarranty?.id,
                          userId: user.id,
                          title: claimTitle || editableDraft.subject,
                          reportedProblem,
                          problemDate,
                          symptoms: selectedSymptoms,
                          status: analysis.claim_status,
                          userApproved: userApprovedDraft,
                          createdAt: new Date().toISOString(),
                          updatedAt: new Date().toISOString(),
                        },
                        draftOverride: {
                          subject: editableDraft.subject,
                          recipient_type: editableDraft.recipient,
                          body: editableDraft.body,
                          requested_resolution: editableDraft.resolution,
                        },
                      })
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#0B132B] hover:bg-[#162145] text-white font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Export Claim Report PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveToVault}
                  disabled={isSavingClaim}
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSavingClaim ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{isSavingClaim ? "Saving..." : "Save to Claim Vault"}</span>
                </button>
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={userApprovedDraft}
                onChange={(e) => setUserApprovedDraft(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-blue-600 shrink-0 cursor-pointer"
              />
              <span>
                <strong className="font-semibold">User Approval Required:</strong> I have reviewed and verified all product details, reported symptoms, and document references in this editable draft before copying, downloading, or sending externally.
              </span>
            </label>

            {saveClaimError && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{saveClaimError}</span>
              </div>
            )}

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

      <ClaimReportPreviewModal
        report={reportPreviewData}
        onClose={() => setReportPreviewData(null)}
      />
    </div>
  );
};
