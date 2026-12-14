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
  saveProductAsync,
  saveWarrantyAsync,
  saveDocumentAsync,
  saveProductWithWarrantyAsync,
  computeProductStatus,
  getProducts,
  getWarranties,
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
import {
  EMPTY_WARRANTY_DRAFT,
  type ExtractedWarrantyDraft,
  hasExtractedWarrantyInfo,
  hasEditableWarrantyDetails,
  mapExtractedWarrantyToDraft,
  buildWarrantyRecordFromExtraction,
  buildProductProvenance,
  findMatchingExistingProduct,
  mergeScanIntoExistingProductAndWarranty,
  deriveWarrantyExpiryDate,
} from "../utils/warrantyExtraction.ts";
import {
  getDocumentRoleLabel,
  isPolicyDocumentType,
  isProofOfPurchaseType,
} from "../utils/documentClassification.ts";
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
  const [processingStage, setProcessingStage] = useState<0 | 1 | 2 | 3>(0);
  const [isDragging, setIsDragging] = useState(false);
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

  const [editableWarranty, setEditableWarranty] = useState<ExtractedWarrantyDraft>({
    ...EMPTY_WARRANTY_DRAFT,
    exclusions: [],
    conditions: [],
    required_documents: [],
  });

  // Tracks stable IDs and step progress so retrying after a partial save never duplicates records.
  const saveProgressRef = useRef<{
    productId: string;
    warrantyId: string;
    docId: string;
    storagePath: string;
    productSaved: boolean;
    warrantySaved: boolean;
    docSaved: boolean;
  } | null>(null);
  const [partialWarrantyError, setPartialWarrantyError] = useState<string | null>(null);
  const [mergeIntoExisting, setMergeIntoExisting] = useState(true);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const resetPendingSaveProgress = () => {
    saveProgressRef.current = null;
    setPartialWarrantyError(null);
  };

  const handleFileSelection = (selectedFile: File) => {
    setError(null);
    setExtraction(null);
    setSavedSuccess(false);
    setMergeIntoExisting(true);
    resetPendingSaveProgress();
    // A new document starts with a clean extraction form. Never carry warranty
    // details from the previously scanned product into this document.
    setEditableProduct({
      name: "", brand: "", model: "", serial_number: "", category: "",
      price: 0, currency: "INR", purchase_date: "", retailer: "", invoice_number: "",
    });
    setEditableWarranty({
      ...EMPTY_WARRANTY_DRAFT,
      exclusions: [],
      conditions: [],
      required_documents: [],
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
    setIsDragging(false);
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
    setProcessingStage(1);
    setError(null);
    setSavedSuccess(false);
    resetPendingSaveProgress();

    try {
      setProcessingStage(1);
      setProcessingStep("Validating file format, size, and encoding...");
      await new Promise((r) => setTimeout(r, 250));

      setProcessingStage(2);
      setProcessingStep("Uploading over authenticated backend for Gemini document analysis...");
      const result = await extractDocumentApi(
        dataToProcess,
        activeMimeType,
        activeFileName
      );

      setProcessingStage(3);
      setProcessingStep("Matching extracted fields against visible document evidence...");
      await new Promise((r) => setTimeout(r, 250));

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

      // Map explicitly extracted warranty info across both warranty documents and
      // invoices that visibly print warranty details (blank when absent).
      setEditableWarranty(mapExtractedWarrantyToDraft(result));
    } catch (err: unknown) {
      console.error("Extraction error:", err);
      setError(formatExtractionError(err));
    } finally {
      setIsProcessing(false);
      setProcessingStep("");
      setProcessingStage(0);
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
    setPartialWarrantyError(null);

    const activeDocName = fileName || "Invoice.jpg";
    const matchedExisting = mergeIntoExisting
      ? findMatchingExistingProduct(getProducts(), {
          serialNumber: editableProduct.serial_number,
          brand: editableProduct.brand,
          model: editableProduct.model,
          invoiceNumber: editableProduct.invoice_number,
          name: editableProduct.name,
          purchaseDate: editableProduct.purchase_date,
          retailer: editableProduct.retailer,
        })
      : undefined;
    const matchedExistingWarranty = matchedExisting
      ? getWarranties().find(
          (w) =>
            (matchedExisting.warrantyId && w.id === matchedExisting.warrantyId) ||
            w.productId === matchedExisting.id
        )
      : undefined;

    if (!saveProgressRef.current) {
      const ts = Date.now();
      saveProgressRef.current = {
        productId: matchedExisting?.id || `prod_${ts}`,
        warrantyId: matchedExistingWarranty?.id || matchedExisting?.warrantyId || `warr_${ts}`,
        docId: `doc_${ts}`,
        storagePath: "",
        productSaved: Boolean(matchedExisting),
        warrantySaved: false,
        docSaved: false,
      };
    }

    const progress = saveProgressRef.current;

    try {
      if (file && !isDemoModeActive() && (!user.id || user.id === "usr_guest")) {
        throw new Error("Sign in with Google before saving an uploaded document to your private account.");
      }

      const effectiveUserId = user.id || "usr_guest";
      const hasWarrantyDetails = hasEditableWarrantyDetails(editableWarranty);

      // 1. Upload source document once if needed
      if (file && effectiveUserId && !isDemoModeActive() && !progress.storagePath) {
        const uploadRes = await uploadDocumentToStorage(effectiveUserId, file, progress.docId);
        progress.storagePath = uploadRes.storagePath;
      }

      const incomingDocType = extraction?.document_type || "invoice";
      const incomingPrice = Number(editableProduct.price) || 0;
      const incomingCurrency = editableProduct.currency || "INR";
      const productProv = buildProductProvenance({
        finalValues: {
          name: editableProduct.name.trim(),
          brand: editableProduct.brand.trim(),
          model: editableProduct.model.trim(),
          serialNumber: editableProduct.serial_number.trim() || "PENDING-VERIFICATION",
          category: editableProduct.category,
          purchaseDate: editableProduct.purchase_date,
          retailer: editableProduct.retailer,
          purchasePrice: incomingPrice,
          currency: incomingCurrency,
          invoiceNumber: editableProduct.invoice_number,
        },
        extraction,
        documentId: progress.docId,
        documentName: activeDocName,
        documentType: incomingDocType,
      });

      const incomingProduct: ProductItem = {
        id: progress.productId,
        userId: effectiveUserId,
        name: editableProduct.name.trim(),
        brand: editableProduct.brand.trim(),
        model: editableProduct.model.trim(),
        serialNumber: editableProduct.serial_number.trim() || "PENDING-VERIFICATION",
        category: editableProduct.category,
        purchaseDate: editableProduct.purchase_date,
        retailer: editableProduct.retailer,
        purchasePrice: incomingPrice,
        currency: incomingCurrency,
        invoiceNumber: editableProduct.invoice_number,
        createdAt: matchedExisting?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: "unknown",
        documentIds: [progress.docId],
        entrySource: productProv.entrySource,
        fieldProvenance: productProv.fieldProvenance,
      };

      const incomingWarranty: WarrantyRecord | null = hasWarrantyDetails
        ? buildWarrantyRecordFromExtraction({
            warrantyId: progress.warrantyId,
            productId: progress.productId,
            userId: effectiveUserId,
            draft: editableWarranty,
            extraction,
            documentId: progress.docId,
            documentFileName: activeDocName,
            documentType: incomingDocType,
          })
        : null;

      const newDocument: UploadedDocument = {
        id: progress.docId,
        userId: effectiveUserId,
        productId: progress.productId,
        fileName: activeDocName,
        fileSize: file?.size || 250000,
        mimeType: normalizeDocumentMimeType(file?.type, fileName, filePreview) || "image/jpeg",
        fileDataUrl: isDemoModeActive() ? (filePreview || "") : "",
        documentType: incomingDocType,
        uploadedAt: new Date().toISOString(),
        verifiedByUser: true,
        ...(progress.storagePath ? { storagePath: progress.storagePath } : {}),
        ...(extraction ? { extractionResult: extraction } : {}),
      };

      let targetProduct = incomingProduct;
      let targetWarranty = incomingWarranty;
      if (matchedExisting) {
        const merged = mergeScanIntoExistingProductAndWarranty({
          existingProduct: matchedExisting,
          existingWarranty: matchedExistingWarranty,
          incomingProduct,
          incomingWarranty,
          incomingDocument: newDocument,
        });
        targetProduct = merged.mergedProduct;
        targetWarranty = merged.mergedWarranty;
      }

      // 2. Persist base product first if brand new (without claiming warranty link until warranty saves)
      if (!progress.productSaved) {
        const initialProduct = computeProductStatus(
          { ...targetProduct, warrantyId: undefined },
          []
        );
        await saveProductAsync(initialProduct);
        progress.productSaved = true;
      }

      // 3. Persist warranty record (preserving canonical ID and never duplicating) + link product status
      let finalProduct = computeProductStatus(targetProduct, targetWarranty ? [targetWarranty] : []);
      if (targetWarranty) {
        try {
          if (!progress.warrantySaved) {
            await saveWarrantyAsync(targetWarranty);
            progress.warrantySaved = true;
          }
          const linked = await saveProductWithWarrantyAsync(targetProduct, targetWarranty);
          finalProduct = linked.product;
        } catch (warrErr) {
          console.error("Warranty link error after product save:", warrErr);
          const msg =
            warrErr instanceof Error ? warrErr.message : "Failed to save linked warranty record.";
          setPartialWarrantyError(
            `The product was saved, but its warranty could not be linked (${msg}). Click Retry Linking Warranty to attach the warranty without duplicating your product.`
          );
          setIsSaving(false);
          return;
        }
      } else if (matchedExisting) {
        await saveProductAsync(finalProduct);
      }

      // 4. Persist uploaded document metadata (deduplicated inside saveDocumentAsync)
      if (!progress.docSaved) {
        await saveDocumentAsync(newDocument);
        progress.docSaved = true;
      }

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
  const matchingExistingProduct = findMatchingExistingProduct(getProducts(), {
    serialNumber: editableProduct.serial_number,
    brand: editableProduct.brand,
    model: editableProduct.model,
    invoiceNumber: editableProduct.invoice_number,
    name: editableProduct.name,
    purchaseDate: editableProduct.purchase_date,
    retailer: editableProduct.retailer,
  });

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
      <div className="pb-4 border-b border-[#D8D5CE]">
        <div className="text-[11px] font-semibold uppercase tracking-widest text-[#0F766E] mb-1">
          Document Scanning &amp; Verification
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#0B132B] tracking-tight">
          Document Extraction Engine
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-2xl leading-relaxed">
          Upload an invoice for purchase details or a separate warranty document for coverage terms. Missing fields remain blank until verified.
        </p>
      </div>

      {!user.consentAiProcessing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <strong>AI Document Scanning Disabled:</strong> Enable opt-in AI processing in Settings &amp; Privacy to run automated extraction, or enter your product details manually.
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

      <div className="rounded-xl border border-[#E4E2DD] bg-[#FAF9F6] p-4 text-xs text-slate-700">
        <strong>Evidence Separation:</strong> Upload the original invoice for purchase details. Upload a separate warranty card or booklet for coverage terms and exclusions. An invoice alone does not confirm full warranty exclusions.
      </div>

      {/* Upload & Dropzone Area */}
      {!extraction && (
        <div
          onDragEnter={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl bg-white p-8 sm:p-12 text-center transition-colors ${
            isDragging
              ? "border-[#1D4ED8] bg-blue-50/40"
              : "border-[#D8D5CE] hover:border-[#1D4ED8]"
          }`}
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

          <div className="w-14 h-14 rounded-xl bg-[#FAF9F6] text-[#1D4ED8] mx-auto flex items-center justify-center mb-4 border border-[#E4E2DD]">
            <UploadCloud className="w-7 h-7 stroke-[1.8]" />
          </div>

          <h3 className="text-base sm:text-lg font-bold text-[#0B132B]">
            {fileName ? fileName : "Drop an Invoice or Warranty Document Here"}
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-lg mx-auto">
            {file
              ? `Selected file size: ${
                  file.size >= 1024 * 1024
                    ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
                    : `${Math.max(1, Math.round(file.size / 1024))} KB`
                } (${file.type || "Document"})`
              : "Accepted formats: PDF, JPG, JPEG, PNG, WEBP · Maximum file size: 10 MB. You can also scan directly using your device camera."}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs transition-colors cursor-pointer"
            >
              Select File from Device
            </button>
            <button
              type="button"
              onClick={handleUseCameraClick}
              className="px-4 py-2.5 rounded-lg bg-[#FAF9F6] hover:bg-slate-100 text-[#0B132B] font-semibold text-xs border border-[#D8D5CE] transition-colors flex items-center gap-2 cursor-pointer"
            >
              <Camera className="w-4 h-4 text-[#0F766E]" />
              <span>Use Camera</span>
            </button>
          </div>

          {filePreview && (
            <div className="mt-8 pt-6 border-t border-[#E4E2DD] flex flex-col items-center">
              <div className="text-xs font-semibold text-[#0B132B] mb-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#0F766E]" />
                <span>Document Ready for Multimodal Analysis</span>
              </div>
              <button
                type="button"
                onClick={() => runExtraction()}
                disabled={isProcessing}
                className="px-5 py-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0D9488] text-white font-semibold text-xs sm:text-sm transition-colors cursor-pointer flex items-center gap-2 disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                <span>{isProcessing ? "Extracting..." : "Extract with Gemini AI"}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Processing State with Progress Bar */}
      {isProcessing && (
        <div className="bg-white rounded-xl border border-[#D8D5CE] p-6 sm:p-8 text-center space-y-4">
          <div className="w-10 h-10 rounded-full border-4 border-[#1D4ED8] border-t-transparent animate-spin mx-auto"></div>
          <div>
            <h3 className="text-base font-bold text-[#0B132B]">Document Extraction in Progress</h3>
            <p className="text-xs text-[#1D4ED8] font-mono mt-1">{processingStep}</p>
          </div>
          <div className="max-w-md mx-auto space-y-2">
            <div className="h-1.5 w-full rounded-full bg-[#E4E2DD] overflow-hidden">
              <div
                className="h-full bg-[#1D4ED8] transition-all duration-300"
                style={{ width: `${processingStage === 1 ? 25 : processingStage === 2 ? 68 : 95}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] font-medium text-slate-500">
              <span className={processingStage >= 1 ? "text-[#0B132B] font-semibold" : ""}>1. Validate</span>
              <span className={processingStage >= 2 ? "text-[#0B132B] font-semibold" : ""}>2. AI Extract</span>
              <span className={processingStage >= 3 ? "text-[#0B132B] font-semibold" : ""}>3. Evidence Check</span>
            </div>
          </div>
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

      {/* Partial Save / Warranty Link Retry Banner */}
      {partialWarrantyError && (
        <div role="alert" className="p-4 rounded-xl bg-amber-50 border-2 border-amber-300 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-bold text-amber-950">Product Saved — Warranty Linking Failed</div>
              <p className="leading-relaxed text-amber-900">{partialWarrantyError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveVerifiedProduct}
            disabled={isSaving}
            className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold shrink-0 cursor-pointer"
          >
            {isSaving ? "Retrying Link..." : "Retry Linking Warranty"}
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
                {saveProgressRef.current?.warrantySaved
                  ? "Product and linked warranty record saved successfully."
                  : "Product record saved successfully."}
              </h3>
              <p className="text-xs text-emerald-700 mt-0.5">
                {saveProgressRef.current?.warrantySaved
                  ? "Your product, linked warranty terms, and uploaded document metadata have been persisted."
                  : "Your product details and uploaded document metadata have been saved. No warranty information was present in this document."}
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
                resetPendingSaveProgress();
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
                {getDocumentRoleLabel(extraction.document_type)}
              </span>
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                {extraction.extraction_status.toUpperCase()}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setExtraction(null);
                  resetPendingSaveProgress();
                }}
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
                <span>
                  {isSaving
                    ? "Persisting to Cloud..."
                    : partialWarrantyError
                    ? "Retry Linking Warranty"
                    : "Confirm & Save to Registry"}
                </span>
              </button>
            </div>
          </div>

          {/* Extracted Text vs AI Interpretation Clarification */}
          <div className="rounded-xl border border-[#D8D5CE] bg-[#FAF9F6] px-4 py-3 text-xs text-slate-700">
            <strong className="text-[#0B132B]">Extracted Fields vs. AI Evidence Check:</strong> Input fields below populate strictly from visible text in your uploaded file; <em>Extraction Evidence Status</em> indicates AI confidence that the document text supports each field. Review and edit any value before saving.
          </div>

          {(extraction.document_type === "invoice" || extraction.document_type === "receipt") && (
            hasExtractedWarrantyInfo(extraction.warranty) ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950">
                <strong>Warranty details found in invoice.</strong> Explicitly printed warranty fields were extracted below and will be linked automatically when saved. Any unprinted coverage clauses or exclusions remain blank unless you add them.
              </div>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <strong>No warranty information found in this invoice.</strong> Only purchase and product details will be saved unless you manually add warranty terms below or upload a warranty card later.
              </div>
            )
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

          {/* Matching Product / Repeat Scan Prevention Banner */}
          {matchingExistingProduct && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 text-xs text-amber-950 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Matching Product Already in Vault: </span>
                  <span>
                    {matchingExistingProduct.name}
                    {matchingExistingProduct.serialNumber ? ` (S/N: ${matchingExistingProduct.serialNumber})` : ""}
                    {" "}matches this scan. Merging preserves existing verified details and prevents duplicate warranty records.
                  </span>
                </div>
              </div>
              <label className="flex items-center gap-2 pl-6 font-semibold text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mergeIntoExisting}
                  onChange={(e) => setMergeIntoExisting(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>Update existing product and merge non-empty verified details (Prevents duplicates)</span>
              </label>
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
                <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Warranty Clauses & Coverage Details</h3>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {isPolicyDocumentType(extraction.document_type)
                        ? `Source: Official Warranty Document (${fileName || "Uploaded Policy"})`
                        : isProofOfPurchaseType(extraction.document_type)
                        ? hasExtractedWarrantyInfo(extraction.warranty)
                          ? `Source: Proof of Purchase (${fileName || "Invoice"}) — Not a full policy handbook; unprinted clauses remain blank`
                          : "Source: Proof of Purchase — No warranty terms printed on this invoice"
                        : `Source: ${getDocumentRoleLabel(extraction.document_type)}`}
                    </div>
                  </div>
                  {!hasEditableWarrantyDetails(editableWarranty) && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                      NO WARRANTY INFO EXTRACTED
                    </span>
                  )}
                </div>

                {!hasEditableWarrantyDetails(editableWarranty) && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                    {isProofOfPurchaseType(extraction.document_type)
                      ? "No warranty information found in this invoice. Leave blank to save only the product, or enter warranty details below (tracked as manual unverified entry until a policy document is attached)."
                      : "No warranty terms were extracted from this document. Leave blank to save the record, or add warranty details below."}
                  </div>
                )}

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Provider</label>
                    <input
                      type="text"
                      value={editableWarranty.provider}
                      onChange={(e) => setEditableWarranty({ ...editableWarranty, provider: e.target.value })}
                      placeholder="Leave blank if not printed"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Type</label>
                    <select
                      value={editableWarranty.type}
                      onChange={(e) =>
                        setEditableWarranty({
                          ...editableWarranty,
                          type: e.target.value as ExtractedWarrantyDraft["type"],
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white focus:outline-blue-600 text-slate-900"
                    >
                      <option value="manufacturer">Manufacturer</option>
                      <option value="extended">Extended Warranty</option>
                      <option value="retailer">Retailer</option>
                      <option value="commercial">Commercial</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Duration (Months)</label>
                    <input
                      type="number"
                      min={0}
                      value={editableWarranty.duration_months || ""}
                      placeholder="0"
                      onChange={(e) => {
                        const nextDuration =
                          e.target.value === "" ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0);
                        const derivedEnd =
                          !editableWarranty.end_date && editableWarranty.start_date && nextDuration > 0
                            ? deriveWarrantyExpiryDate(editableWarranty.start_date, nextDuration)
                            : editableWarranty.end_date;
                        setEditableWarranty({
                          ...editableWarranty,
                          duration_months: nextDuration,
                          end_date: derivedEnd,
                        });
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 font-mono text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Start Date</label>
                    <input
                      type="date"
                      value={editableWarranty.start_date}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        const derivedEnd =
                          !editableWarranty.end_date && nextStart && editableWarranty.duration_months > 0
                            ? deriveWarrantyExpiryDate(nextStart, editableWarranty.duration_months)
                            : editableWarranty.end_date;
                        setEditableWarranty({
                          ...editableWarranty,
                          start_date: nextStart,
                          end_date: derivedEnd,
                        });
                      }}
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
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Parts Coverage</label>
                      <input
                        type="text"
                        value={editableWarranty.parts_coverage}
                        onChange={(e) => setEditableWarranty({ ...editableWarranty, parts_coverage: e.target.value })}
                        placeholder="Leave blank if not printed"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Labour Coverage</label>
                      <input
                        type="text"
                        value={editableWarranty.labour_coverage}
                        onChange={(e) => setEditableWarranty({ ...editableWarranty, labour_coverage: e.target.value })}
                        placeholder="Leave blank if not printed"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-blue-600 text-slate-900"
                      />
                    </div>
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
                    <textarea
                      rows={2}
                      value={editableWarranty.exclusions.join("\n")}
                      onChange={(e) =>
                        setEditableWarranty({
                          ...editableWarranty,
                          exclusions: e.target.value
                            .split(/\n/)
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="No exclusions identified in the uploaded document."
                      className="w-full p-2.5 rounded-lg bg-slate-50 border border-slate-200 focus:outline-blue-600 text-slate-800 placeholder:italic placeholder:text-slate-400"
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Conditions ({editableWarranty.conditions.length})
                      </label>
                      <textarea
                        rows={2}
                        value={editableWarranty.conditions.join("\n")}
                        onChange={(e) =>
                          setEditableWarranty({
                            ...editableWarranty,
                            conditions: e.target.value
                              .split(/\n/)
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="One printed condition per line (if stated)"
                        className="w-full p-2.5 rounded-lg border border-slate-200 focus:outline-blue-600 text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Claim Procedure</label>
                      <textarea
                        rows={2}
                        value={editableWarranty.claim_procedure}
                        onChange={(e) => setEditableWarranty({ ...editableWarranty, claim_procedure: e.target.value })}
                        placeholder="Printed claim instructions (if stated)"
                        className="w-full p-2.5 rounded-lg border border-slate-200 focus:outline-blue-600 text-slate-800"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Required Documents ({editableWarranty.required_documents.length})
                    </label>
                    <input
                      type="text"
                      value={editableWarranty.required_documents.join(", ")}
                      onChange={(e) =>
                        setEditableWarranty({
                          ...editableWarranty,
                          required_documents: e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="e.g. Original tax invoice, Warranty card (comma separated)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-blue-600 text-slate-800"
                    />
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
                  <span>
                    {isSaving
                      ? "Persisting to Cloud Vault..."
                      : partialWarrantyError
                      ? "Retry Linking Warranty"
                      : "Confirm & Save Product"}
                  </span>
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
