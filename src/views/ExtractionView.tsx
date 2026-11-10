/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from "react";
import {
  FileScan,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Camera,
  FileText,
  Save,
  ArrowRight,
  Eye,
  Info,
  ShieldAlert,
  Edit2,
  ExternalLink,
  ChevronDown,
  RotateCcw,
} from "lucide-react";
import { extractDocumentApi, formatExtractionError } from "../services/apiClient.ts";
import { validateDocumentUploadFile, normalizeDocumentMimeType } from "../utils/documentFiles.ts";
import {
  saveProduct,
  saveWarranty,
  saveDocument,
  saveProductAsync,
  saveWarrantyAsync,
  saveDocumentAsync,
  computeProductStatus,
  isDuplicateProduct,
  isDemoModeActive,
  getUserProfile,
} from "../services/storageService.ts";
import { uploadDocumentToStorage } from "../services/storageUploadService.ts";
import { CurrencySelect } from "../components/CurrencySelect.tsx";
import {
  CameraCaptureModal,
  shouldUseNativeMobileCapture,
} from "../components/CameraCaptureModal.tsx";
import {
  buildExtractionEvidenceSummary,
  evaluateFieldEvidence,
} from "../utils/evidenceStatus.ts";
import { formatCurrencyAmount } from "../utils/currencies.ts";
import type {
  DocumentExtractionResult,
  ProductItem,
  WarrantyRecord,
  UploadedDocument,
  UserProfile,
} from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface ExtractionViewProps {
  user: UserProfile;
  onNavigate: (view: NavView) => void;
  onProductCreated: (product: ProductItem) => void;
}

export const ExtractionView: React.FC<ExtractionViewProps> = ({
  user,
  onNavigate,
  onProductCreated,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [extraction, setExtraction] = useState<DocumentExtractionResult | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);

  // Editable form state after extraction
  const [editableProduct, setEditableProduct] = useState({
    name: "",
    brand: "",
    model: "",
    serial_number: "",
    category: "",
    price: 0,
    currency: "INR",
    purchase_date: "",
    retailer: "",
    invoice_number: "",
  });

  const [editableWarranty, setEditableWarranty] = useState({
    provider: "",
    type: "manufacturer" as "manufacturer" | "extended" | "retailer" | "commercial",
    duration_months: 0,
    start_date: "",
    end_date: "",
    parts_coverage: "",
    labour_coverage: "",
    exclusions: [] as string[],
    conditions: [] as string[],
    claim_procedure: "",
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelection = (selectedFile: File) => {
    setError(null);
    setExtraction(null);
    setSavedSuccess(false);
    // A new document starts with a clean extraction form. Never carry warranty
    // details from the previously scanned product into this document.
    setEditableProduct({
      name: "", brand: "", model: "", serial_number: "", category: "",
      price: 0, currency: "INR", purchase_date: "", retailer: "", invoice_number: "",
    });
    setEditableWarranty({
      provider: "", type: "manufacturer", duration_months: 0, start_date: "", end_date: "",
      parts_coverage: "", labour_coverage: "", exclusions: [], conditions: [], claim_procedure: "",
    });

    const validation = validateDocumentUploadFile(selectedFile);
    if (!validation.valid) {
      setFile(null);
      setFileName("");
      setFilePreview(null);
      setError(validation.error || "Unsupported file. Choose PDF, JPG, JPEG, PNG, or WEBP under 10 MB.");
      return;
    }

    setFile(selectedFile);
    setFileName(selectedFile.name);
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      setFilePreview(result);
    };
    reader.onerror = () => setError("Could not read this file. Please choose it again.");
    reader.readAsDataURL(selectedFile);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelection(e.dataTransfer.files[0]);
    }
  };

  const runExtraction = async (base64Content?: string, name?: string) => {
    const latestProfile = getUserProfile();
    const hasConsent = Boolean(user.consentAiProcessing || latestProfile.consentAiProcessing);
    if (!hasConsent) {
      setError("AI processing is disabled. Enable it in Settings & Privacy before scanning a document.");
      return;
    }
    const dataToProcess = base64Content || filePreview;
    const activeFileName = name || fileName || "document.jpg";

    if (!dataToProcess) {
      setError("Please select or drop a document image or PDF first.");
      return;
    }

    const activeMimeType = normalizeDocumentMimeType(file?.type, activeFileName, dataToProcess);
    if (!activeMimeType) {
      setError("Unsupported document format. Accepted formats: PDF, JPG, JPEG, PNG, and WEBP.");
      return;
    }

    setIsProcessing(true);
    setError(null);
    setSavedSuccess(false);

    try {
      setProcessingStep("Reading document and analyzing visual layout...");
      await new Promise((r) => setTimeout(r, 400));

      setProcessingStep("Invoking Gemini Flash multimodal document parser...");
      const result = await extractDocumentApi(
        dataToProcess,
        activeMimeType,
        activeFileName
      );

      setProcessingStep("Validating field evidence status and document quotes...");
      await new Promise((r) => setTimeout(r, 400));

      setExtraction(result);

      // Populate editable fields
      const detectedCurrency = result.purchase?.currency ? result.purchase.currency.toUpperCase().trim() : "INR";
      setEditableProduct({
        name: result.product.name || "",
        brand: result.product.brand || "",
        model: result.product.model || "",
        serial_number: result.product.serial_number || "",
        category: result.product.category || "",
        price: result.purchase.price ?? 0,
        currency: detectedCurrency,
        purchase_date: result.purchase.purchase_date || "",
        retailer: result.purchase.retailer_name || "",
        invoice_number: result.purchase.invoice_number || "",
      });

      // A purchase invoice is not a warranty policy. Do not turn purchase date
      // into warranty start date or add a default 12-month coverage period.
      const isPolicyDocument = ["warranty_card", "warranty_booklet", "extended_contract"].includes(result.document_type);
      let computedEndDate = isPolicyDocument ? (result.warranty.end_date || "") : "";
      if (
        isPolicyDocument && !computedEndDate && result.warranty.start_date &&
        Number(result.warranty.duration_months) > 0
      ) {
        try {
          const d = new Date(result.warranty.start_date);
          d.setMonth(d.getMonth() + Number(result.warranty.duration_months));
          computedEndDate = d.toISOString().split("T")[0];
        } catch {
          computedEndDate = "";
        }
      }

      setEditableWarranty(isPolicyDocument ? {
        provider: result.warranty.provider || "",
        type: (result.warranty.type as "manufacturer" | "extended" | "retailer" | "commercial") || "manufacturer",
        duration_months: Number(result.warranty.duration_months) || 0,
        start_date: result.warranty.start_date || "",
        end_date: computedEndDate,
        parts_coverage: result.warranty.parts_coverage || "",
        labour_coverage: result.warranty.labour_coverage || "",
        exclusions: result.warranty.exclusions || [],
        conditions: result.warranty.conditions || [],
        claim_procedure: result.warranty.claim_procedure || "",
      } : {
        provider: "", type: "manufacturer", duration_months: 0, start_date: "", end_date: "",
        parts_coverage: "", labour_coverage: "", exclusions: [], conditions: [], claim_procedure: "",
      });
    } catch (err: unknown) {
      console.error("Extraction error:", err);
      setError(formatExtractionError(err));
    } finally {
      setIsProcessing(false);
      setProcessingStep("");
    }
  };



  const handleSaveVerifiedProduct = async () => {
    if (isSaving) return;
    if (!editableProduct.name.trim()) {
      setError("Product name is required.");
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      if (file && !isDemoModeActive() && (!user.id || user.id === "usr_guest")) {
        throw new Error("Sign in with Google before saving an uploaded document to your private account.");
      }
      const productId = `prod_${Date.now()}`;
      const warrantyId = `warr_${Date.now()}`;
      const docId = `doc_${Date.now()}`;
      const effectiveUserId = user.id || "usr_guest";
      const hasWarrantyDetails = Boolean(
        editableWarranty.provider.trim() ||
        editableWarranty.duration_months > 0 ||
        editableWarranty.start_date ||
        editableWarranty.end_date ||
        editableWarranty.parts_coverage.trim() ||
        editableWarranty.labour_coverage.trim() ||
        editableWarranty.exclusions.length ||
        editableWarranty.conditions.length ||
        editableWarranty.claim_procedure.trim()
      );

      let storagePath = "";
      if (file && effectiveUserId && !isDemoModeActive()) {
        const uploadRes = await uploadDocumentToStorage(effectiveUserId, file, docId);
        storagePath = uploadRes.storagePath;
      }

      const newProduct: ProductItem = {
        id: productId,
        userId: effectiveUserId,
        name: editableProduct.name.trim(),
        brand: editableProduct.brand.trim(),
        model: editableProduct.model.trim(),
        serialNumber: editableProduct.serial_number.trim() || "PENDING-VERIFICATION",
        category: editableProduct.category,
        purchaseDate: editableProduct.purchase_date,
        retailer: editableProduct.retailer,
        purchasePrice: Number(editableProduct.price) || 0,
        currency: editableProduct.currency || "INR",
        invoiceNumber: editableProduct.invoice_number,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: "active", // dynamically computed below
        ...(hasWarrantyDetails ? { warrantyId } : {}),
        documentIds: [docId],
      };

      const serviceContacts = extraction?.warranty?.service_contacts
        ? {
            ...(extraction.warranty.service_contacts.phone ? { phone: extraction.warranty.service_contacts.phone } : {}),
            ...(extraction.warranty.service_contacts.email ? { email: extraction.warranty.service_contacts.email } : {}),
            ...(extraction.warranty.service_contacts.portal_url ? { portalUrl: extraction.warranty.service_contacts.portal_url } : {}),
            ...(extraction.warranty.service_contacts.physical_address ? { address: extraction.warranty.service_contacts.physical_address } : {}),
          }
        : {};

      const newWarranty: WarrantyRecord | null = hasWarrantyDetails ? {
        id: warrantyId,
        productId: productId,
        userId: effectiveUserId,
        provider: editableWarranty.provider.trim(),
        warrantyType: editableWarranty.type,
        durationMonths: Number(editableWarranty.duration_months) || 0,
        startDate: editableWarranty.start_date || "",
        endDate: editableWarranty.end_date || "",
        partsCoverage: editableWarranty.parts_coverage,
        labourCoverage: editableWarranty.labour_coverage,
        exclusions: editableWarranty.exclusions,
        conditions: editableWarranty.conditions,
        claimProcedure: editableWarranty.claim_procedure,
        requiredDocuments: extraction?.warranty.required_documents || [],
        serviceContacts,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } : null;

      const finalProduct = computeProductStatus(newProduct, newWarranty ? [newWarranty] : []);

      const newDocument: UploadedDocument = {
        id: docId,
        userId: effectiveUserId,
        productId: productId,
        fileName: fileName || "Invoice.jpg",
        fileSize: file?.size || 250000,
        mimeType: normalizeDocumentMimeType(file?.type, fileName, filePreview) || "image/jpeg",
        fileDataUrl: isDemoModeActive() ? (filePreview || "") : "",
        documentType: extraction?.document_type || "invoice",
        uploadedAt: new Date().toISOString(),
        verifiedByUser: true,
        ...(storagePath ? { storagePath } : {}),
        ...(extraction ? { extractionResult: extraction } : {}),
      };

      await saveProductAsync(finalProduct);
      if (newWarranty) await saveWarrantyAsync(newWarranty);
      await saveDocumentAsync(newDocument);

      setIsSaving(false);
      setSavedSuccess(true);
      onProductCreated(finalProduct);
    } catch (saveErr) {
      console.error("Save verified product error:", saveErr);
      setIsSaving(false);
      setError(saveErr instanceof Error ? saveErr.message : "Failed to save product to vault.");
    }
  };

  const getFieldEvidenceStatus = (field: string, value: unknown) => {
    if (!extraction) return null;
    return evaluateFieldEvidence(field, field, value, extraction);
  };

  const evidenceSummary = extraction ? buildExtractionEvidenceSummary(extraction) : [];
  const duplicateCheck =
    editableProduct.serial_number.trim().length >= 4
      ? isDuplicateProduct(editableProduct.serial_number, editableProduct.brand)
      : { isDuplicate: false };

  const handleUseCameraClick = () => {
    setError(null);
    if (shouldUseNativeMobileCapture()) {
      cameraInputRef.current?.click();
    } else {
      setIsCameraModalOpen(true);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
          <FileScan className="w-4 h-4" />
          <span>Module 1 Multimodal Vision Engine</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
          Document Extraction Engine
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl leading-relaxed">
          Upload an invoice for purchase details or a separate warranty document for coverage terms. Missing information remains blank until verified.
        </p>
      </div>

      <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-xs text-blue-900">
        <strong>Important:</strong> Upload the original invoice for purchase details. Upload a separate warranty card or booklet for coverage terms and exclusions. An invoice alone does not establish warranty duration or exclusions.
      </div>

      {/* Upload & Dropzone Area */}
      {!extraction && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-2xl bg-white p-8 sm:p-12 text-center transition-colors shadow-xs"
        >
          <input
            type="file"
            ref={fileInputRef}
            onChange={(e) => {
              if (e.target.files?.[0]) handleFileSelection(e.target.files[0]);
              e.target.value = "";
            }}
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
          />
          <input
            type="file"
            ref={cameraInputRef}
            onChange={(e) => {
              if (e.target.files?.[0]) handleFileSelection(e.target.files[0]);
              e.target.value = "";
            }}
            accept="image/*"
            capture="environment"
            className="hidden"
          />

          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center mb-4 border border-blue-100">
            <UploadCloud className="w-8 h-8 stroke-[1.8]" />
          </div>

          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            {fileName ? fileName : "Upload Invoice or Warranty Document"}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Drag and drop PDF, JPG, JPEG, PNG, or WEBP. Use your desktop webcam or mobile rear camera to scan paper receipts directly.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-sm transition-colors cursor-pointer"
            >
              Select File from Device
            </button>
            <button
              type="button"
              onClick={handleUseCameraClick}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs border border-slate-200 transition-colors flex items-center gap-2 cursor-pointer"
            >
              <Camera className="w-4 h-4 text-slate-600" />
              <span>Use Camera</span>
            </button>
          </div>

          {filePreview && (
            <div className="mt-8 pt-6 border-t border-slate-100 flex flex-col items-center">
              <div className="text-xs font-semibold text-slate-700 mb-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Document Ready for Multimodal Analysis</span>
              </div>
              <button
                onClick={() => runExtraction()}
                disabled={isProcessing}
                className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md shadow-emerald-600/20 transition-all cursor-pointer flex items-center gap-2 disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                <span>Extract with Gemini AI</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Processing State */}
      {isProcessing && (
        <div className="bg-white rounded-2xl border border-blue-200 p-8 text-center shadow-sm space-y-4">
          <div className="w-12 h-12 rounded-full border-4 border-blue-600 border-t-transparent animate-spin mx-auto"></div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Multimodal Gemini Extraction in Progress</h3>
            <p className="text-xs text-blue-600 font-mono mt-1">{processingStep}</p>
          </div>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Reading the supplied document and checking extracted fields against visible evidence...
          </p>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div role="alert" className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            <span className="font-medium leading-relaxed">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("add-product")}
            className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-800 font-semibold hover:bg-rose-100 shrink-0 cursor-pointer"
          >
            Enter Details Manually
          </button>
        </div>
      )}

      {/* Saved Success Banner */}
      {savedSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-emerald-900 shadow-sm space-y-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
            <div>
              <h3 className="text-base font-bold text-emerald-950">
                Product record saved successfully.
              </h3>
              <p className="text-xs text-emerald-700 mt-0.5">
                Your product details and uploaded document metadata have been saved. Warranty coverage is recorded only when supported by an uploaded warranty document or details you explicitly entered.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={() => onNavigate("products")}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
            >
              View in Products Registry
            </button>
            <button
              onClick={() => onNavigate("claim-copilot")}
              className="px-4 py-2 bg-white text-emerald-800 border border-emerald-300 rounded-lg text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
            >
              Test Claim Copilot
            </button>
            <button
              onClick={() => {
                setExtraction(null);
                setFilePreview(null);
                setFile(null);
                setSavedSuccess(false);
              }}
              className="px-4 py-2 text-slate-600 hover:text-slate-900 text-xs font-medium cursor-pointer"
            >
              Scan Another Document
            </button>
          </div>
        </div>
      )}

      {/* Extraction Results & Verification Form */}
      {extraction && !savedSuccess && (
        <div className="space-y-6">
          {/* Header Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-white rounded-xl border border-slate-200 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Extracted Document:
              </span>
              <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                {extraction.document_type.toUpperCase()}
              </span>
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                {extraction.extraction_status.toUpperCase()}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setExtraction(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 font-medium cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Re-scan</span>
              </button>
              <button
                onClick={handleSaveVerifiedProduct}
                disabled={isSaving}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-xs rounded-lg shadow-sm flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? "Persisting to Cloud..." : "Confirm & Save to Registry"}</span>
              </button>
            </div>
          </div>

          {(extraction.document_type === "invoice" || extraction.document_type === "receipt") && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <strong>Purchase document detected.</strong> This document can establish purchase details. Warranty duration, coverage and exclusions are left blank unless they are explicitly printed and supported by the document. Upload the actual warranty card or booklet to extract policy terms.
            </div>
          )}

          {/* Verification Warnings & Low Confidence Notice */}
          {extraction.verification_required && extraction.verification_required.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900 space-y-2">
              <div className="font-bold flex items-center gap-2 text-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>Human Verification Advised for {extraction.verification_required.length} Field(s)</span>
              </div>
              <ul className="list-disc pl-5 space-y-1">
                {extraction.verification_required.map((v, i) => (
                  <li key={i}>
                    <span className="font-semibold">{v.field}:</span> {v.reason}{" "}
                    <span className="text-amber-700 font-medium">({v.suggested_action})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Duplicate Serial Warning */}
          {duplicateCheck.isDuplicate && duplicateCheck.existingProduct && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 text-xs text-amber-950 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Potential Duplicate Product Detected: </span>
                <span>
                  Serial number <span className="font-mono font-semibold">{editableProduct.serial_number}</span> already exists in your vault ({duplicateCheck.existingProduct.name}). Verify before saving to avoid duplicate records.
                </span>
              </div>
            </div>
          )}

          {/* Two-Column Form & Evidence Inspector */}
          <div className="grid lg:grid-cols-3 gap-6">
            {/* Left Column: Editable Product & Warranty Data (2 Cols) */}
            <div className="lg:col-span-2 space-y-6">
              {/* Card 1: Product Identification */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Edit2 className="w-4 h-4 text-blue-600" />
                    <span>Product Identification</span>
                  </h3>
                  <span className="text-[11px] text-slate-400">Click any field to edit</span>
                </div>

                <div className="grid sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Product Name
                      {(() => {
                        const st = getFieldEvidenceStatus("product_name", editableProduct.name)?.status;
                        return st === "LOW EVIDENCE" || st === "MEDIUM EVIDENCE" ? (
                          <span className="ml-2 text-amber-700 font-bold">({st})</span>
                        ) : null;
                      })()}
                    </label>
                    <input
                      type="text"
                      value={editableProduct.name}
                      onChange={(e) => setEditableProduct({ ...editableProduct, name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-medium text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Brand</label>
                    <input
                      type="text"
                      value={editableProduct.brand}
                      onChange={(e) => setEditableProduct({ ...editableProduct, brand: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-medium text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Model Number</label>
                    <input
                      type="text"
                      value={editableProduct.model}
                      onChange={(e) => setEditableProduct({ ...editableProduct, model: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Serial Number
                      {(() => {
                        const st = getFieldEvidenceStatus("serial_number", editableProduct.serial_number)?.status;
                        return st === "LOW EVIDENCE" || st === "NOT FOUND" ? (
                          <span className="ml-2 text-amber-700 font-bold">({st})</span>
                        ) : null;
                      })()}
                    </label>
                    <input
                      type="text"
                      value={editableProduct.serial_number}
                      onChange={(e) =>
                        setEditableProduct({ ...editableProduct, serial_number: e.target.value })
                      }
                      placeholder="e.g. SN-98124901"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Category</label>
                    <input
                      type="text"
                      value={editableProduct.category}
                      onChange={(e) => setEditableProduct({ ...editableProduct, category: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Price</label>
                      <input
                        type="number"
                        step="0.01"
                        value={editableProduct.price}
                        onChange={(e) =>
                          setEditableProduct({ ...editableProduct, price: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <CurrencySelect
                        value={editableProduct.currency}
                        onChange={(curr) => setEditableProduct({ ...editableProduct, currency: curr })}
                        label="Currency (ISO 4217)"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 2: Purchase & Retailer Info */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div className="pb-2 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900">Purchase & Retailer Information</h3>
                </div>

                <div className="grid sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Retailer / Seller</label>
                    <input
                      type="text"
                      value={editableProduct.retailer}
                      onChange={(e) => setEditableProduct({ ...editableProduct, retailer: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Purchase Date</label>
                    <input
                      type="date"
                      value={editableProduct.purchase_date}
                      onChange={(e) => setEditableProduct({ ...editableProduct, purchase_date: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Invoice / Order #</label>
                    <input
                      type="text"
                      value={editableProduct.invoice_number}
                      onChange={(e) => setEditableProduct({ ...editableProduct, invoice_number: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* Card 3: Warranty Terms & Clauses */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div className="pb-2 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900">Warranty Clauses & Protection Envelope</h3>
                </div>

                <div className="grid sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Provider</label>
                    <input
                      type="text"
                      value={editableWarranty.provider}
                      onChange={(e) => setEditableWarranty({ ...editableWarranty, provider: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Duration (Months)</label>
                    <input
                      type="number"
                      value={editableWarranty.duration_months}
                      onChange={(e) =>
                        setEditableWarranty({
                          ...editableWarranty,
                          duration_months: e.target.value === "" ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0),
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Expiry Date</label>
                    <input
                      type="date"
                      value={editableWarranty.end_date}
                      onChange={(e) => setEditableWarranty({ ...editableWarranty, end_date: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
                    />
                  </div>
                </div>

                <div className="space-y-3 pt-2 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Parts & Labor Coverage</label>
                    <input
                      type="text"
                      value={editableWarranty.parts_coverage}
                      onChange={(e) => setEditableWarranty({ ...editableWarranty, parts_coverage: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-semibold text-slate-700">
                        Identified Exclusions ({editableWarranty.exclusions.length})
                      </label>
                      {editableWarranty.exclusions.length === 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                          NOT FOUND
                        </span>
                      )}
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                      {editableWarranty.exclusions.length === 0 ? (
                        <p className="text-slate-500 italic">
                          No exclusions identified in the uploaded document.
                        </p>
                      ) : (
                        editableWarranty.exclusions.map((ex, idx) => (
                          <div key={idx} className="flex items-center gap-2 text-slate-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"></span>
                            <span>{ex}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Evidence Citations & Extraction Evidence Status */}
            <div className="space-y-6">
              {/* Extraction Evidence Status */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Extraction Evidence Status
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Reflects document evidence support per field, not claim approval probability.
                  </p>
                </div>
                <div className="space-y-2.5">
                  {evidenceSummary.map((entry) => (
                    <div
                      key={entry.field}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">{entry.label}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${entry.badgeClass}`}
                        >
                          {entry.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">{entry.reason}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Verbatim Evidence Citations */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-3 flex items-center justify-between">
                  <span>Document Evidence Quotes</span>
                  <span className="text-[11px] text-blue-600">{extraction.evidence.length} Cited</span>
                </h4>

                <div className="space-y-3">
                  {extraction.evidence.length === 0 ? (
                    <div className="text-xs text-slate-400">No explicit quotes captured.</div>
                  ) : (
                    extraction.evidence.map((ev, idx) => (
                      <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                        <div className="font-semibold text-slate-800 capitalize flex items-center justify-between mb-1">
                          <span>{ev.field.replace(/_/g, " ")}</span>
                          <span className="text-[10px] text-slate-400 font-mono">Page {ev.page_number}</span>
                        </div>
                        <blockquote className="italic text-slate-600 font-serif border-l-2 border-blue-400 pl-2 text-[11px]">
                          "{ev.source_quote}"
                        </blockquote>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Confirmation CTA Card */}
              <div className="p-5 rounded-xl bg-slate-900 text-white shadow-xs space-y-3">
                <div className="font-bold text-sm">Save to Encrypted Vault</div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Saving binds this document to your product record and activates expiration notifications.
                </p>
                <button
                  onClick={handleSaveVerifiedProduct}
                  disabled={isSaving}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold text-xs rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? "Persisting to Cloud Vault..." : "Confirm & Save Product"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <CameraCaptureModal
        isOpen={isCameraModalOpen}
        title="Scan Document with Camera"
        subtitle="Capture a sharp image of your purchase invoice, receipt, or warranty card."
        onClose={() => setIsCameraModalOpen(false)}
        onCapture={handleFileSelection}
        onChooseFileInstead={() => fileInputRef.current?.click()}
      />
    </div>
  );
};
