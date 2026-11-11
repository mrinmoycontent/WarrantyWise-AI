/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from "react";
import {
  Plus,
  Save,
  FileScan,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  Info,
  Calendar,
  Sparkles,
  Camera,
  UploadCloud,
  FileText,
  X,
  ChevronDown,
  ChevronUp,
  Shield,
  ShieldCheck,
  Tag,
  Loader2,
  Paperclip,
  Eye,
  Check,
} from "lucide-react";
import {
  saveProductAsync,
  saveDocumentAsync,
  saveProductWithWarrantyAsync,
  computeProductStatus,
  getProducts,
  getWarranties,
  isDemoModeActive,
  getUserProfile,
} from "../services/storageService.ts";
import { uploadDocumentToStorage } from "../services/storageUploadService.ts";
import { extractDocumentApi, formatExtractionError } from "../services/apiClient.ts";
import { validateDocumentUploadFile, normalizeDocumentMimeType } from "../utils/documentFiles.ts";
import { CurrencySelect } from "../components/CurrencySelect.tsx";
import {
  CameraCaptureModal,
  shouldUseNativeMobileCapture,
} from "../components/CameraCaptureModal.tsx";
import { buildExtractionEvidenceSummary } from "../utils/evidenceStatus.ts";
import {
  hasExtractedWarrantyInfo,
  hasEditableWarrantyDetails,
  mapExtractedWarrantyToDraft,
  buildProductProvenance,
  buildWarrantyRecordFromExtraction,
  findMatchingExistingProduct,
  mergeScanIntoExistingProductAndWarranty,
  deriveWarrantyExpiryDate,
} from "../utils/warrantyExtraction.ts";
import {
  getDocumentRoleLabel,
  isPolicyDocumentType,
  isProofOfPurchaseType,
} from "../utils/documentClassification.ts";
import {
  formatCurrencyAmount,
  detectCurrencyFromText,
  SUPPORTED_CURRENCIES,
} from "../utils/currencies.ts";
import type {
  ProductItem,
  WarrantyRecord,
  UserProfile,
  WarrantyStatus,
  ExtendedWarrantyDetails,
  UploadedDocument,
  DocumentExtractionResult,
  DocumentType,
} from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface AddProductViewProps {
  user: UserProfile;
  onNavigate: (view: NavView) => void;
  onProductCreated: (product: ProductItem) => void;
}

interface StagedDocument {
  id: string;
  name: string;
  size: number;
  type: string;
  dataUrl: string;
  category: DocumentType;
  file?: File;
}

export const AddProductView: React.FC<AddProductViewProps> = ({
  user,
  onNavigate,
  onProductCreated,
}) => {
  // Scanner panel toggle
  const [showScanner, setShowScanner] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanStep, setScanStep] = useState("");
  const [scanError, setScanError] = useState<string | null>(null);
  const [extractionResult, setExtractionResult] = useState<DocumentExtractionResult | null>(null);
  const [extractedEvidenceOpen, setExtractedEvidenceOpen] = useState(false);

  // Form Fields: Product Info
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [category, setCategory] = useState("Consumer Electronics");

  // Purchase Info
  const [purchaseDate, setPurchaseDate] = useState("");
  const [retailer, setRetailer] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [purchasePrice, setPurchasePrice] = useState<number | string>("");
  // Default to INR for India as specified in requirements
  const [currency, setCurrency] = useState("INR");

  // Warranty Info
  const [provider, setProvider] = useState("");
  const [warrantyType, setWarrantyType] = useState<
    "manufacturer" | "extended" | "seller" | "protection_plan"
  >("manufacturer");
  const [durationMonths, setDurationMonths] = useState<number>(0);
  const [commencementBasis, setCommencementBasis] = useState<
    "purchase_date" | "delivery_date" | "registration_date" | "custom" | "pending_verification"
  >("pending_verification");
  const [startDate, setStartDate] = useState("");
  const [hasExplicitEndDate, setHasExplicitEndDate] = useState(false);
  const [endDate, setEndDate] = useState("");
  const [partsCoverage, setPartsCoverage] = useState("");
  const [labourCoverage, setLabourCoverage] = useState("");
  const [exclusionsText, setExclusionsText] = useState("");
  const [conditionsText, setConditionsText] = useState("");
  const [claimProcedure, setClaimProcedure] = useState("");
  const [extractedRequiredDocs, setExtractedRequiredDocs] = useState<string[]>([]);

  // Extended Warranty Collapsible
  const [hasExtendedWarranty, setHasExtendedWarranty] = useState(false);
  const [extendedProvider, setExtendedProvider] = useState("");
  const [extendedPolicyNumber, setExtendedPolicyNumber] = useState("");
  const [extendedDurationMonths, setExtendedDurationMonths] = useState<number>(0);
  const [extendedStartDate, setExtendedStartDate] = useState("");
  const [extendedEndDate, setExtendedEndDate] = useState("");
  const [extendedCoverageDetails, setExtendedCoverageDetails] = useState("");

  // Multi-Document Staging
  const [stagedDocuments, setStagedDocuments] = useState<StagedDocument[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Validation & Duplicate Warning
  const [formError, setFormError] = useState<string | null>(null);
  const [partialWarrantyError, setPartialWarrantyError] = useState<string | null>(null);
  const [partialSavedProduct, setPartialSavedProduct] = useState<ProductItem | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [matchingExistingProduct, setMatchingExistingProduct] = useState<ProductItem | null>(null);
  const [mergeIntoExisting, setMergeIntoExisting] = useState(true);

  // Canonical IDs & progress across partial-failure retries to avoid duplicate products/warranties
  const saveProgressRef = useRef<{
    productId: string;
    warrantyId: string;
    uploadedDocs: Record<string, { docId: string; storagePath?: string }>;
    productSaved: boolean;
    warrantySaved: boolean;
    savedDocIds: string[];
  } | null>(null);

  // Refs for uploads
  const scannerFileInputRef = useRef<HTMLInputElement>(null);
  const scannerCameraInputRef = useRef<HTMLInputElement>(null);
  const docFileInputRef = useRef<HTMLInputElement>(null);
  const docCameraInputRef = useRef<HTMLInputElement>(null);
  const [cameraTarget, setCameraTarget] = useState<"scanner" | "doc" | null>(null);

  const openCameraFor = (target: "scanner" | "doc") => {
    if (target === "scanner") setScanError(null);
    else setFormError(null);

    if (shouldUseNativeMobileCapture()) {
      if (target === "scanner") scannerCameraInputRef.current?.click();
      else docCameraInputRef.current?.click();
    } else {
      setCameraTarget(target);
    }
  };

  // Recalculate end date from start date + duration months using calendar-clamped inclusive convention
  const recalculateEndDate = (start: string, months: number) => {
    if (!start) return;
    const derived = deriveWarrantyExpiryDate(start, months);
    if (derived) {
      setEndDate(derived);
    }
  };

  // When commencement basis changes
  const handleCommencementChange = (basis: typeof commencementBasis) => {
    setCommencementBasis(basis);
    if (basis === "purchase_date") {
      setStartDate(purchaseDate);
      recalculateEndDate(purchaseDate, durationMonths);
      setHasExplicitEndDate(true);
    } else if (basis === "pending_verification") {
      // Pending verification must not erase previously recorded dates
      setHasExplicitEndDate(false);
    }
  };

  // Check matching existing product by serial, invoice, or multi-attribute matching
  useEffect(() => {
    const match = findMatchingExistingProduct(getProducts(), {
      serialNumber,
      brand,
      model,
      invoiceNumber,
      name,
      purchaseDate,
      retailer,
    });
    if (match) {
      setMatchingExistingProduct(match);
      setDuplicateWarning(
        `Matching product "${match.name}"${match.serialNumber ? ` (S/N: ${match.serialNumber})` : ""} is already in your vault.`
      );
    } else {
      setMatchingExistingProduct(null);
      setDuplicateWarning(null);
    }
  }, [serialNumber, brand, model, invoiceNumber, name, purchaseDate, retailer]);

  // File validator helper
  const validateFile = (file: File): string | null => {
    const result = validateDocumentUploadFile(file);
    return result.valid ? null : (result.error || "Supported formats: PDF, JPG, JPEG, PNG, and WEBP only.");
  };

  // Handle stage document upload
  const handleAddStagedDocument = (file: File, category: StagedDocument["category"] = "invoice") => {
    const err = validateFile(file);
    if (err) {
      setFormError(err);
      return;
    }
    setFormError(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = (e.target?.result as string) || "";
      const doc: StagedDocument = {
        id: `stage_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: file.name,
        size: file.size,
        type: normalizeDocumentMimeType(file.type, file.name, dataUrl) || "image/jpeg",
        dataUrl,
        category,
        file,
      };
      setStagedDocuments((prev) => [...prev, doc]);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveStagedDocument = (id: string) => {
    setStagedDocuments((prev) => prev.filter((d) => d.id !== id));
  };

  // Gemini Scanner Execution
  const handleProcessScanFile = async (selectedFile: File) => {
    const latestProfile = getUserProfile();
    const hasConsent = Boolean(user.consentAiProcessing || latestProfile.consentAiProcessing);
    if (!hasConsent) {
      setScanError("AI processing is disabled. Enable AI document processing in Settings & Privacy before scanning.");
      return;
    }
    const validation = validateDocumentUploadFile(selectedFile);
    if (!validation.valid) {
      setScanError(validation.error || "Unsupported document file.");
      return;
    }

    setScanError(null);
    setExtractionResult(null);
    // Reset every field before processing a new file so data from the previous document cannot leak in.
    setName(""); setBrand(""); setModel(""); setSerialNumber(""); setCategory("");
    setPurchaseDate(""); setRetailer(""); setInvoiceNumber(""); setPurchasePrice(""); setCurrency("INR");
    setProvider(""); setDurationMonths(0); setCommencementBasis("pending_verification");
    setStartDate(""); setEndDate(""); setHasExplicitEndDate(false);
    setPartsCoverage(""); setLabourCoverage(""); setExclusionsText(""); setConditionsText("");
    setHasExtendedWarranty(false); setExtendedProvider(""); setExtendedPolicyNumber("");
    setExtendedDurationMonths(0); setExtendedStartDate(""); setExtendedEndDate(""); setExtendedCoverageDetails("");
    setIsScanning(true);
    setScanStep("Reading document pixels & analyzing visual layout...");

    const reader = new FileReader();
    reader.onerror = () => {
      setScanError("Could not read this file from your device. Please choose it again.");
      setIsScanning(false);
    };
    reader.onload = async (e) => {
      const dataUrl = (e.target?.result as string) || "";
      const normalizedMime = normalizeDocumentMimeType(selectedFile.type, selectedFile.name, dataUrl) || validation.mimeType || "image/jpeg";
      try {
        setScanStep("Invoking Gemini Flash multimodal legal document parser...");
        const result = await extractDocumentApi(
          dataUrl,
          normalizedMime,
          selectedFile.name
        );

        setScanStep("Detecting currency, verifying clauses, and checking evidence status...");
        await new Promise((r) => setTimeout(r, 400));

        setExtractionResult(result);
        saveProgressRef.current = null;
        setPartialWarrantyError(null);
        setPartialSavedProduct(null);

        // Replace all values with this document's extraction; never preserve stale form values.
        setName(result.product?.name || "");
        setBrand(result.product?.brand || "");
        setModel(result.product?.model || "");
        setSerialNumber(result.product?.serial_number || "");
        setCategory(result.product?.category || "");
        setPurchaseDate(result.purchase?.purchase_date || "");
        setRetailer(result.purchase?.retailer_name || "");
        setInvoiceNumber(result.purchase?.invoice_number || "");
        setPurchasePrice(typeof result.purchase?.price === "number" ? result.purchase.price : "");
        setCurrency(result.purchase?.currency || "INR");

        // Preserve verified warranty details printed on ANY document type (including invoices),
        // while keeping empty/pending defaults whenever no warranty details were extracted.
        const hasInvoiceOrPolicyWarranty = hasExtractedWarrantyInfo(result.warranty);
        if (hasInvoiceOrPolicyWarranty) {
          const draft = mapExtractedWarrantyToDraft(result);
          const mappedType =
            draft.type === "retailer"
              ? "seller"
              : draft.type === "commercial"
              ? "protection_plan"
              : draft.type === "extended"
              ? "extended"
              : "manufacturer";
          setProvider(draft.provider);
          setWarrantyType(mappedType);
          setDurationMonths(draft.duration_months);
          setStartDate(draft.start_date);
          setEndDate(draft.end_date);
          setHasExplicitEndDate(Boolean(draft.end_date));
          setCommencementBasis(draft.start_date || draft.end_date ? "custom" : "pending_verification");
          setPartsCoverage(draft.parts_coverage);
          setLabourCoverage(draft.labour_coverage);
          setExclusionsText(draft.exclusions.join("; "));
          setConditionsText(draft.conditions.join("; "));
          setClaimProcedure(draft.claim_procedure);
          setExtractedRequiredDocs(draft.required_documents);
        } else {
          setProvider("");
          setWarrantyType("manufacturer");
          setDurationMonths(0);
          setCommencementBasis("pending_verification");
          setStartDate("");
          setEndDate("");
          setHasExplicitEndDate(false);
          setPartsCoverage("");
          setLabourCoverage("");
          setExclusionsText("");
          setConditionsText("");
          setClaimProcedure("");
          setExtractedRequiredDocs([]);
        }

        // Attach scanned document preserving exact document_type classification
        const scannedStaged: StagedDocument = {
          id: `scan_${Date.now()}`,
          name: selectedFile.name,
          size: selectedFile.size,
          type: normalizedMime,
          dataUrl,
          category: result.document_type || "invoice",
          file: selectedFile,
        };
        setMergeIntoExisting(true);
        setStagedDocuments((prev) => {
          // Avoid duplicate
          if (prev.some((p) => p.name === scannedStaged.name && p.size === scannedStaged.size)) {
            return prev;
          }
          return [scannedStaged, ...prev];
        });

        setIsScanning(false);
        setShowScanner(false);
      } catch (err: unknown) {
        console.error("Gemini scanner error:", err);
        setScanError(formatExtractionError(err));
        setIsScanning(false);
      }
    };
    reader.readAsDataURL(selectedFile);
  };

  // Handle Form Submission (shared between form submit and partial-save warranty retry)
  const submitProductRegistration = async () => {
    if (isSubmitting) return;
    setFormError(null);

    // Validate Required Fields
    if (!name.trim()) {
      setFormError("Product name is required.");
      return;
    }
    if (!brand.trim()) {
      setFormError("Brand or manufacturer name is required.");
      return;
    }

    setFormError(null);
    setPartialWarrantyError(null);
    setIsSubmitting(true);

    try {
      const activeMatch =
        mergeIntoExisting && matchingExistingProduct ? matchingExistingProduct : undefined;
      const existingWarr = activeMatch
        ? getWarranties().find(
            (w) =>
              (activeMatch.warrantyId && w.id === activeMatch.warrantyId) ||
              w.productId === activeMatch.id
          )
        : undefined;

      if (!saveProgressRef.current) {
        const now = Date.now();
        saveProgressRef.current = {
          productId: activeMatch?.id || `prod_${now}`,
          warrantyId: existingWarr?.id || activeMatch?.warrantyId || `warr_${now}`,
          uploadedDocs: {},
          productSaved: Boolean(activeMatch),
          warrantySaved: false,
          savedDocIds: [],
        };
      }
      const progress = saveProgressRef.current;
      const productId = progress.productId;
      const warrantyId = progress.warrantyId;

      // Process Exclusions and Conditions
      const exclusions = exclusionsText
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);

      const conditions = conditionsText
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);

      // Commencement date determination
      const finalStartDate = commencementBasis === "pending_verification" ? "" : startDate.trim();
      const finalEndDate =
        commencementBasis !== "pending_verification" && (hasExplicitEndDate || Boolean(endDate.trim()))
          ? endDate.trim()
          : "";

      const effectiveUserId = user.id || "usr_guest";

      // Extended Warranty Details object (omit undefined properties for Firestore compatibility)
      let extendedDetails: ExtendedWarrantyDetails | undefined = undefined;
      if (hasExtendedWarranty && extendedProvider.trim()) {
        extendedDetails = {
          provider: extendedProvider.trim(),
          durationMonths: Number(extendedDurationMonths) || 0,
          startDate: extendedStartDate || "",
          endDate: extendedEndDate || "",
          coverageDetails: extendedCoverageDetails.trim(),
          ...(extendedPolicyNumber.trim() ? { policyNumber: extendedPolicyNumber.trim() } : {}),
        };
      }

      // 1. Upload binary attachments once to Firebase Storage; reuse existing uploads on retry
      const preparedDocs: UploadedDocument[] = [];
      const docIds: string[] = [];
      for (let idx = 0; idx < stagedDocuments.length; idx++) {
        const sDoc = stagedDocuments[idx];
        const existingUpload = progress.uploadedDocs[sDoc.id];
        const docId = existingUpload?.docId || `doc_${Date.now()}_${idx}`;
        let storagePath = existingUpload?.storagePath;

        if (!existingUpload) {
          if (sDoc.file && effectiveUserId && !isDemoModeActive()) {
            const uploadRes = await uploadDocumentToStorage(effectiveUserId, sDoc.file, docId);
            storagePath = uploadRes.storagePath;
          }
          progress.uploadedDocs[sDoc.id] = { docId, storagePath };
        }

        const docType: UploadedDocument["documentType"] = sDoc.category || "unknown";

        const uploadedDoc: UploadedDocument = {
          id: docId,
          productId,
          userId: effectiveUserId,
          fileName: sDoc.name,
          fileSize: sDoc.size,
          mimeType: sDoc.type,
          fileDataUrl: isDemoModeActive() ? sDoc.dataUrl : "",
          documentType: docType,
          uploadedAt: new Date().toISOString(),
          verifiedByUser: true,
          ...(storagePath ? { storagePath } : {}),
          ...(extractionResult ? { extractionResult } : {}),
        };
        preparedDocs.push(uploadedDoc);
        docIds.push(docId);
      }

      // 2. Build warranty & product records with honest field provenance
      const mappedEditableType =
        warrantyType === "seller"
          ? "retailer"
          : warrantyType === "protection_plan"
          ? "commercial"
          : warrantyType;
      const warrantyDraft = {
        provider: provider.trim(),
        type: mappedEditableType as "manufacturer" | "extended" | "retailer" | "commercial",
        duration_months: Number(durationMonths) || 0,
        start_date: finalStartDate,
        end_date: finalEndDate,
        parts_coverage: partsCoverage.trim(),
        labour_coverage: labourCoverage.trim(),
        special_coverage: "",
        exclusions,
        conditions,
        claim_procedure: claimProcedure.trim(),
        required_documents: extractedRequiredDocs,
      };
      const hasWarrantyDetails = hasEditableWarrantyDetails(warrantyDraft) || hasExtendedWarranty;

      const linkedSourceDoc =
        preparedDocs.find((d) => isPolicyDocumentType(d.documentType)) || preparedDocs[0];
      const mergedRequiredDocuments = Array.from(
        new Set(extractedRequiredDocs.filter(Boolean))
      );

      const nowIso = new Date().toISOString();
      let newWarranty: WarrantyRecord | null = null;
      if (hasWarrantyDetails) {
        const builtWarranty = buildWarrantyRecordFromExtraction({
          warrantyId,
          productId,
          userId: effectiveUserId,
          draft: warrantyDraft,
          extraction: extractionResult,
          documentId: linkedSourceDoc?.id,
          documentFileName: linkedSourceDoc?.fileName,
          documentType: linkedSourceDoc?.documentType || extractionResult?.document_type,
        });
        newWarranty = {
          ...builtWarranty,
          warrantyType,
          commencementBasis,
          requiredDocuments: mergedRequiredDocuments,
          ...(extendedDetails ? { extendedWarranty: extendedDetails } : {}),
        };
      }

      const incomingPrice = typeof purchasePrice === "number" ? purchasePrice : parseFloat(purchasePrice) || 0;
      const incomingCurrency = currency.toUpperCase().trim() || "INR";
      const productProv = buildProductProvenance({
        finalValues: {
          name: name.trim(),
          brand: brand.trim(),
          model: model.trim(),
          serialNumber: serialNumber.trim() || "PENDING-SERIAL",
          category: category || "Unspecified",
          purchaseDate,
          retailer: retailer.trim(),
          purchasePrice: incomingPrice,
          currency: incomingCurrency,
          invoiceNumber: invoiceNumber.trim(),
        },
        extraction: extractionResult,
        documentId: preparedDocs[0]?.id,
        documentName: preparedDocs[0]?.fileName,
        documentType: preparedDocs[0]?.documentType || extractionResult?.document_type,
      });

      const incomingProduct: ProductItem = {
        id: productId,
        userId: effectiveUserId,
        name: name.trim(),
        brand: brand.trim(),
        model: model.trim(),
        serialNumber: serialNumber.trim() || "PENDING-SERIAL",
        category: category || "Unspecified",
        purchaseDate,
        retailer: retailer.trim(),
        purchasePrice: incomingPrice,
        currency: incomingCurrency,
        invoiceNumber: invoiceNumber.trim(),
        createdAt: activeMatch?.createdAt || nowIso,
        updatedAt: nowIso,
        status: "pending_verification",
        documentIds: docIds,
        entrySource: productProv.entrySource,
        fieldProvenance: productProv.fieldProvenance,
      };

      let baseProductInput = incomingProduct;
      if (activeMatch) {
        const merged = mergeScanIntoExistingProductAndWarranty({
          existingProduct: activeMatch,
          existingWarranty: existingWarr,
          incomingProduct,
          incomingWarranty: newWarranty,
          incomingDocument: preparedDocs[0],
        });
        baseProductInput = merged.mergedProduct;
        newWarranty = merged.mergedWarranty;
      }

      const baseProduct = computeProductStatus(
        { ...baseProductInput, warrantyId: activeMatch?.warrantyId },
        []
      );

      // 4. Persist base product once (reused safely on retry)
      if (!progress.productSaved) {
        await saveProductAsync(baseProduct);
        progress.productSaved = true;
      }

      // 5. Persist document metadata records not yet saved
      for (const preparedDoc of preparedDocs) {
        if (!progress.savedDocIds.includes(preparedDoc.id)) {
          await saveDocumentAsync(preparedDoc);
          progress.savedDocIds.push(preparedDoc.id);
        }
      }

      // 6. Save warranty record and atomically update product.warrantyId + recomputed status
      let finalProduct = baseProduct;
      if (newWarranty) {
        try {
          const linkedResult = await saveProductWithWarrantyAsync(baseProductInput, newWarranty);
          progress.warrantySaved = true;
          finalProduct = linkedResult.product;
        } catch (warrantyErr: unknown) {
          console.error("Warranty link error after saving product:", warrantyErr);
          const reason =
            warrantyErr instanceof Error
              ? warrantyErr.message
              : "Failed to save and link the warranty record.";
          setPartialSavedProduct(baseProduct);
          setPartialWarrantyError(
            `Product "${baseProduct.name}" was saved to your vault, but its warranty record could not be linked (${reason}). Retry below to link the warranty without creating a duplicate product.`
          );
          setIsSubmitting(false);
          return;
        }
      } else if (activeMatch) {
        await saveProductAsync(baseProduct);
        finalProduct = baseProduct;
      }

      saveProgressRef.current = null;
      setPartialSavedProduct(null);
      setIsSubmitting(false);
      onProductCreated(finalProduct);
      onNavigate("products");
    } catch (err: unknown) {
      console.error("Save product error:", err);
      setIsSubmitting(false);
      setFormError(err instanceof Error ? err.message : "Failed to save product to vault.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitProductRegistration();
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <button
            onClick={() => onNavigate("products")}
            className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 mb-1.5 cursor-pointer font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Products</span>
          </button>
          <h1 className="text-2xl font-extrabold text-slate-950 tracking-tight flex items-center gap-2">
            <span>Register New Product</span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
              Personal Vault
            </span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Register hardware manually or use the Gemini Multimodal Scanner to auto-extract invoice details.
          </p>
        </div>

        {/* Action Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowScanner(!showScanner)}
            className={`min-h-[44px] px-4 py-2 text-xs font-semibold rounded-xl border flex items-center gap-2 transition-all cursor-pointer shadow-xs ${
              showScanner
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white text-blue-700 hover:bg-blue-50 border-blue-300"
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>{showScanner ? "Close AI Scanner" : "Use Invoice Scanner"}</span>
          </button>
        </div>
      </div>

      {/* Embedded Gemini Invoice Scanner Drawer / Dropzone */}
      {showScanner && (
        <div className="bg-gradient-to-br from-blue-50/90 via-indigo-50/60 to-white rounded-2xl border-2 border-dashed border-blue-300 p-6 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs">
                  AI
                </div>
                <h2 className="text-base font-bold text-slate-900">
                  Gemini Multimodal Invoice & Warranty Scanner
                </h2>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Upload or capture an invoice, warranty slip, or receipt (PDF, JPG, JPEG, PNG, WEBP up to 10 MB). Gemini will automatically extract fields, detect currencies, and populate this form.
              </p>
            </div>
            <button
              onClick={() => setShowScanner(false)}
              className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scanner Progress State */}
          {isScanning ? (
            <div className="py-8 px-4 bg-white rounded-xl border border-blue-200 text-center space-y-3">
              <Loader2 className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
              <div className="font-semibold text-sm text-slate-900">{scanStep}</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Powered by Gemini Flash multimodal engine. Evaluating currency symbols, product model, serial numbers, and warranty durations.
              </p>
            </div>
          ) : (
            <>
              {/* File Dropzone */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    handleProcessScanFile(e.dataTransfer.files[0]);
                  }
                }}
                className="bg-white/90 hover:bg-white rounded-xl border border-slate-300 p-6 text-center transition-colors cursor-pointer"
                onClick={() => scannerFileInputRef.current?.click()}
              >
                <UploadCloud className="w-9 h-9 text-blue-600 mx-auto mb-2" />
                <div className="text-sm font-semibold text-slate-800">
                  Drag & drop invoice here, or click to browse
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Supports PDF, JPG, JPEG, PNG, WEBP up to 10MB
                </div>

                <div className="mt-4 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      scannerFileInputRef.current?.click();
                    }}
                    className="min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-xs flex items-center gap-2 cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4" />
                    <span>Choose File</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openCameraFor("scanner");
                    }}
                    className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl border border-slate-300 flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Use Camera</span>
                  </button>
                </div>
              </div>


            </>
          )}

          {scanError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{scanError}</span>
            </div>
          )}

          {/* Hidden file inputs for scanner */}
          <input
            ref={scannerFileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleProcessScanFile(e.target.files[0]);
              }
              e.target.value = "";
            }}
          />
          <input
            ref={scannerCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleProcessScanFile(e.target.files[0]);
              }
              e.target.value = "";
            }}
          />
        </div>
      )}

      {/* AI Extraction Banner if fields were populated */}
      {extractionResult && (
        <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-emerald-900">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <div className="font-bold text-sm flex items-center gap-2 flex-wrap">
                  <span>Document Successfully Extracted with Gemini Multimodal AI</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/90 text-emerald-900 border border-emerald-300">
                    {getDocumentRoleLabel(extractionResult.document_type)}
                  </span>
                </div>
                <div className="text-xs text-emerald-700 mt-0.5">
                  Form fields pre-filled below. Review and verify every field before saving to your vault.
                </div>
                {hasExtractedWarrantyInfo(extractionResult.warranty) ? (
                  <div className="text-xs text-emerald-800 font-medium mt-1">
                    {isPolicyDocumentType(extractionResult.document_type)
                      ? "Warranty policy terms extracted and pre-filled in Section 3 below."
                      : "Printed warranty details were detected on this invoice/receipt and pre-filled in Section 3 below (not a complete policy handbook)."}
                  </div>
                ) : isProofOfPurchaseType(extractionResult.document_type) ? (
                  <div className="text-xs text-amber-800 font-medium mt-1">
                    No warranty information found in this invoice.
                  </div>
                ) : (
                  <div className="text-xs text-amber-800 font-medium mt-1">
                    No warranty terms could be verified from this document. Enter Section 3 terms manually if available.
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExtractedEvidenceOpen(!extractedEvidenceOpen)}
              className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 flex items-center gap-1 cursor-pointer"
            >
              <span>{extractedEvidenceOpen ? "Hide Evidence" : "View Citations & Evidence Status"}</span>
              {extractedEvidenceOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {extractedEvidenceOpen && (
            <div className="pt-3 border-t border-emerald-200/80 space-y-2 text-xs">
              <div className="font-semibold text-emerald-900">Extraction Evidence Status:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
                {buildExtractionEvidenceSummary(extractionResult).map((entry) => (
                  <div
                    key={entry.field}
                    className="bg-white/90 p-2 rounded-lg border border-emerald-200 flex items-center justify-between gap-2"
                  >
                    <span className="text-slate-700 font-medium truncate">{entry.label}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${entry.badgeClass}`}
                    >
                      {entry.status}
                    </span>
                  </div>
                ))}
              </div>

              {extractionResult.evidence && extractionResult.evidence.length > 0 && (
                <div className="mt-2 space-y-1">
                  <div className="font-semibold text-emerald-900">Verified Evidence Snippets:</div>
                  <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                    {extractionResult.evidence.map((ev, i) => (
                      <div key={i} className="bg-white/90 p-2 rounded-lg border border-emerald-200 text-[11px]">
                        <span className="font-mono text-emerald-800 font-bold">[{ev.field}]: </span>
                        <span className="text-slate-700 italic">"{ev.source_quote}"</span>
                        <span className="text-slate-400 ml-1.5">(p. {ev.page_number})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Duplicate Serial / Matching Product Warning */}
      {duplicateWarning && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-2 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold text-amber-950">Matching Product Already in Vault</div>
              <div className="leading-relaxed">{duplicateWarning}</div>
            </div>
          </div>
          {matchingExistingProduct && (
            <label className="flex items-center gap-2 pl-8 font-semibold text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={mergeIntoExisting}
                onChange={(e) => setMergeIntoExisting(e.target.checked)}
                className="h-4 w-4 rounded accent-blue-600"
              />
              <span>Update matching product and preserve verified details (prevents duplicate warranty records)</span>
            </label>
          )}
        </div>
      )}

      {/* Partial Save Error (Product Saved, Warranty Failed to Link) */}
      {partialWarrantyError && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2.5 shadow-xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold">Product Saved — Warranty Linking Incomplete</div>
              <div className="leading-relaxed">{partialWarrantyError}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-7">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void submitProductRegistration()}
              className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-xs transition-colors cursor-pointer"
            >
              {isSubmitting ? "Retrying Warranty Link..." : "Retry Linking Warranty"}
            </button>
            {partialSavedProduct && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  saveProgressRef.current = null;
                  onProductCreated(partialSavedProduct);
                  onNavigate("products");
                }}
                className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 font-semibold text-xs transition-colors cursor-pointer"
              >
                Continue to Products Without Warranty
              </button>
            )}
          </div>
        </div>
      )}

      {/* Top Form Error */}
      {formError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span className="font-medium">{formError}</span>
        </div>
      )}

      {/* Main Registration Form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* =========================================================================
            SECTION 1: PRODUCT INFORMATION
           ========================================================================= */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                1
              </span>
              <h2 className="text-base font-bold text-slate-900">Product Information</h2>
            </div>
            <span className="text-xs text-slate-400">* Required fields</span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-800 mb-1">
                Product Name <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. MacBook Pro 16-inch M3 Max, Sony Bravia OLED, iPhone 16 Pro"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-medium text-slate-900 focus:outline-blue-600 focus:border-blue-600 text-xs transition-colors"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">
                Brand / Manufacturer <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Apple, Samsung, Sony, Dyson, LG"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-medium text-slate-900 focus:outline-blue-600 focus:border-blue-600 text-xs transition-colors"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Product Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              >
                <option value="">Select category (optional)</option>
                <option value="Consumer Electronics">Consumer Electronics</option>
                <option value="Laptops & Computers">Laptops & Computers</option>
                <option value="Smartphones & Tablets">Smartphones & Tablets</option>
                <option value="Televisions & Home Theater">Televisions & Home Theater</option>
                <option value="Home Appliances">Home Appliances</option>
                <option value="Kitchen Appliances">Kitchen Appliances</option>
                <option value="Audio & Headphones">Audio & Headphones</option>
                <option value="Smart Home & IoT">Smart Home & IoT</option>
                <option value="Power Tools & Garden">Power Tools & Garden</option>
                <option value="Wearables & Watches">Wearables & Watches</option>
                <option value="Other">Other Category</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Model Number</label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. A2991, SM-S928B, XR-65A80L"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-blue-600 focus:border-blue-600 text-xs transition-colors"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">
                Serial Number (S/N or IMEI)
              </label>
              <input
                type="text"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                placeholder="e.g. C02G90PLMD6T, 358910294810293"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-blue-600 focus:border-blue-600 text-xs transition-colors"
              />
              <div className="text-[11px] text-slate-400 mt-1">
                Used to prevent duplicate records and ground warranty eligibility.
              </div>
            </div>
          </div>
        </div>

        {/* =========================================================================
            SECTION 2: PURCHASE INFORMATION & INTERNATIONAL CURRENCY
           ========================================================================= */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                2
              </span>
              <h2 className="text-base font-bold text-slate-900">Purchase Information</h2>
            </div>
            <span className="text-xs text-blue-700 font-semibold flex items-center gap-1">
              <span>Multi-Currency (INR ₹ default)</span>
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-800 mb-1">Purchase Date</label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => {
                  setPurchaseDate(e.target.value);
                  if (commencementBasis === "purchase_date") {
                    setStartDate(e.target.value);
                    recalculateEndDate(e.target.value, durationMonths);
                  }
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Retailer / Seller Name</label>
              <input
                type="text"
                value={retailer}
                onChange={(e) => setRetailer(e.target.value)}
                placeholder="e.g. Croma, Reliance Digital, Apple Store, Amazon, Best Buy"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Invoice / Receipt Number</label>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="e.g. CR-BLR-2024-58190, INV-882019"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Purchase Price</label>
              <input
                type="number"
                step="any"
                min="0"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                placeholder="e.g. 129999"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              />
            </div>

            <div className="sm:col-span-1 lg:col-span-2">
              <CurrencySelect
                value={currency}
                onChange={(curr) => setCurrency(curr)}
                label="Currency (ISO 4217)"
              />
              <div className="text-[11px] text-slate-400 mt-1">
                Searchable international currency selector. Prices are stored with their verified ISO code.
              </div>
            </div>
          </div>

          {/* Formatted Preview */}
          {Number(purchasePrice) > 0 && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs flex items-center justify-between text-slate-700">
              <span className="text-slate-500">Formatted Price Preview:</span>
              <span className="font-bold font-mono text-slate-900 text-sm">
                {formatCurrencyAmount(Number(purchasePrice), currency)}
              </span>
            </div>
          )}
        </div>

        {/* =========================================================================
            SECTION 3: WARRANTY INFORMATION & DYNAMIC COMMENCEMENT
           ========================================================================= */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                3
              </span>
              <h2 className="text-base font-bold text-slate-900">Warranty Coverage & Commencement</h2>
            </div>
            {extractionResult && hasExtractedWarrantyInfo(extractionResult.warranty) ? (
              isPolicyDocumentType(extractionResult.document_type) ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  Extracted from Warranty Policy Document
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                  Extracted from Proof of Purchase (No Full Policy Doc)
                </span>
              )
            ) : stagedDocuments.some((d) => isPolicyDocumentType(d.category)) ? (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                Policy Document Staged (User-Entered Terms)
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                Manual Entry — Unverified by Policy Document
              </span>
            )}
          </div>

          {/* Provenance & Evidence Rule Notice */}
          <div className="p-3.5 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-950 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong>Source & Evidence Rule:</strong> Warranty details entered manually are saved cleanly without requiring an uploaded policy document, and remain marked as <em>unverified manual entry</em> until supported by an attached warranty document. Purchase date is never assumed as the start date unless specified.
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-800 mb-1">Warranty Provider</label>
              <input
                type="text"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                placeholder={brand ? `${brand} Official` : "e.g. Manufacturer, Asurion, Retailer"}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Warranty Type</label>
              <select
                value={warrantyType}
                onChange={(e) => setWarrantyType(e.target.value as any)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              >
                <option value="manufacturer">Manufacturer Warranty</option>
                <option value="extended">Extended Warranty</option>
                <option value="seller">Seller Warranty</option>
                <option value="protection_plan">Protection Plan / Care Pack</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">Duration (Months)</label>
              <input
                type="number"
                min="0"
                value={durationMonths}
                onChange={(e) => {
                  const m = parseInt(e.target.value) || 0;
                  setDurationMonths(m);
                  if (startDate && m > 0) {
                    recalculateEndDate(startDate, m);
                    setHasExplicitEndDate(true);
                  }
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block font-semibold text-slate-800 mb-1">
                Commencement Trigger Basis
              </label>
              <select
                value={commencementBasis}
                onChange={(e) => handleCommencementChange(e.target.value as any)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-medium text-slate-900 text-xs transition-colors"
              >
                <option value="purchase_date">
                  Terms explicitly ground warranty start on Purchase Date (Invoice date)
                </option>
                <option value="delivery_date">
                  Terms specify warranty commences on Carrier Delivery Date
                </option>
                <option value="registration_date">
                  Terms specify warranty commences upon Online Product Registration
                </option>
                <option value="custom">
                  Date stated in uploaded warranty document (verify manually)
                </option>
                <option value="pending_verification">
                  Commencement trigger unverified / pending documentation (Sets status to Pending Verification)
                </option>
              </select>
            </div>

            {commencementBasis !== "pending_verification" ? (
              <>
                <div>
                  <label className="block font-semibold text-slate-800 mb-1">
                    Warranty Start Date
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      recalculateEndDate(e.target.value, durationMonths);
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-blue-600 text-xs transition-colors"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-800 mb-1">
                    Warranty Expiry Date
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setHasExplicitEndDate(Boolean(e.target.value));
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-blue-600 text-xs transition-colors"
                  />
                </div>

                <div className="flex items-center pt-6">
                  <button
                    type="button"
                    onClick={() => recalculateEndDate(startDate, durationMonths)}
                    className="min-h-[44px] px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl border border-blue-200 transition-colors cursor-pointer w-full"
                  >
                    Recalculate Expiry from Duration
                  </button>
                </div>
              </>
            ) : (
              <div className="sm:col-span-2 lg:col-span-3 p-3 bg-purple-50 border border-purple-200 rounded-xl text-purple-900 text-xs">
                <strong>Status Pending:</strong> Start and expiry dates are omitted until you upload the warranty policy terms. The product will be tracked as <strong>Pending Verification</strong>.
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block font-semibold text-slate-800 mb-1">
                Explicit Policy Exclusions (Semicolon-separated)
              </label>
              <input
                type="text"
                value={exclusionsText}
                onChange={(e) => setExclusionsText(e.target.value)}
                placeholder="e.g. Water damage; drop impact; unauthorized third-party repairs; normal battery wear"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              />
            </div>
          </div>

          {/* =========================================================================
              EXTENDED WARRANTY CARD (COLLAPSIBLE)
             ========================================================================= */}
          <div className="mt-4 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hasExtendedWarranty}
                  onChange={(e) => setHasExtendedWarranty(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                />
                <span className="font-bold text-slate-900 text-xs">
                  Include Extended Warranty / Care Pack Details
                </span>
              </label>
              <span className="text-[11px] text-slate-400">
                AppleCare+, Samsung Care+, Croma ZipCare, SquareTrade
              </span>
            </div>

            {hasExtendedWarranty && (
              <div className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-xs">
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Extended Provider
                    </label>
                    <input
                      type="text"
                      value={extendedProvider}
                      onChange={(e) => setExtendedProvider(e.target.value)}
                      placeholder="e.g. AppleCare+, Asurion, Croma ZipCare"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-blue-600 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Policy / Contract Number
                    </label>
                    <input
                      type="text"
                      value={extendedPolicyNumber}
                      onChange={(e) => setExtendedPolicyNumber(e.target.value)}
                      placeholder="e.g. POL-8829104"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-slate-900 focus:outline-blue-600 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Additional Duration (Months)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={extendedDurationMonths}
                      onChange={(e) => setExtendedDurationMonths(Math.max(0, parseInt(e.target.value) || 0))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-blue-600 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Extended Start Date
                    </label>
                    <input
                      type="date"
                      value={extendedStartDate}
                      onChange={(e) => setExtendedStartDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-slate-900 focus:outline-blue-600 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Extended Expiry Date
                    </label>
                    <input
                      type="date"
                      value={extendedEndDate}
                      onChange={(e) => setExtendedEndDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-slate-900 focus:outline-blue-600 text-xs"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Coverage Terms & Perks
                    </label>
                    <input
                      type="text"
                      value={extendedCoverageDetails}
                      onChange={(e) => setExtendedCoverageDetails(e.target.value)}
                      placeholder="e.g. Accidental screen replacement, zero deductible, express delivery"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-blue-600 text-xs"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* =========================================================================
            SECTION 4: DOCUMENTS UPLOAD
           ========================================================================= */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                4
              </span>
              <h2 className="text-base font-bold text-slate-900">
                Purchase Invoice, Warranty Card & Documents
              </h2>
            </div>
            <span className="text-xs text-slate-500">PDF, JPG, JPEG, PNG, WEBP (up to 10 MB)</span>
          </div>

          <p className="text-xs text-slate-500">
            Upload purchase receipt, manufacturer warranty certificate, or service records. These documents will be attached to this product and used by the Claim Copilot to verify claims.
          </p>

          {/* Upload Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => docFileInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs rounded-xl border border-slate-300 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Paperclip className="w-4 h-4 text-blue-600" />
              <span>Attach File / Invoice / Card</span>
            </button>

            <button
              type="button"
              onClick={() => openCameraFor("doc")}
              className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs rounded-xl border border-slate-300 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4 text-blue-600" />
              <span>Use Camera</span>
            </button>
          </div>

          {/* Staged Documents List */}
          {stagedDocuments.length > 0 ? (
            <div className="space-y-2 pt-2">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Staged Documents ({stagedDocuments.length}):
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {stagedDocuments.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{doc.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {(doc.size / 1024).toFixed(0)} KB · {doc.type.split("/")[1]?.toUpperCase() || "DOC"}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={doc.category}
                        onChange={(e) => {
                          const newCat = e.target.value as StagedDocument["category"];
                          setStagedDocuments((prev) =>
                            prev.map((d) => (d.id === doc.id ? { ...d, category: newCat } : d))
                          );
                        }}
                        className="px-2 py-1 rounded bg-white border border-slate-300 text-[11px] text-slate-700"
                      >
                        <option value="invoice">Invoice (Proof of Purchase)</option>
                        <option value="receipt">Receipt (Proof of Purchase)</option>
                        <option value="warranty_card">Warranty Card</option>
                        <option value="warranty_booklet">Warranty Policy Booklet</option>
                        <option value="extended_contract">Extended Contract</option>
                        <option value="service_record">Service / Diagnostic Record</option>
                        <option value="unknown">Other Document</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => handleRemoveStagedDocument(doc.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                        title="Remove document"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-4 bg-slate-50/60 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
              No documents attached yet. Documents are optional during registration, but recommended for claim verification.
            </div>
          )}

          {/* Hidden file inputs for staged docs */}
          <input
            ref={docFileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleAddStagedDocument(e.target.files[0], "invoice");
              }
              e.target.value = "";
            }}
          />
          <input
            ref={docCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleAddStagedDocument(e.target.files[0], "warranty_card");
              }
              e.target.value = "";
            }}
          />
        </div>

        {/* =========================================================================
            BOTTOM SUBMISSION BUTTONS
           ========================================================================= */}
        <div className="pt-4 flex flex-col sm:flex-row items-center justify-end gap-3 border-t border-slate-200">
          <button
            type="button"
            onClick={() => onNavigate("products")}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-xl transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Persisting to Cloud Vault...</span>
              </>
            ) : partialWarrantyError ? (
              <>
                <Save className="w-4 h-4" />
                <span>Retry Linking Warranty</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Product to Vault</span>
              </>
            )}
          </button>
        </div>
      </form>

      <CameraCaptureModal
        isOpen={cameraTarget !== null}
        title={
          cameraTarget === "scanner"
            ? "Scan Invoice or Warranty Card"
            : "Capture Supporting Document"
        }
        subtitle="Capture a clear, well-lit image using your webcam."
        onClose={() => setCameraTarget(null)}
        onCapture={(capturedFile) => {
          if (cameraTarget === "scanner") {
            handleProcessScanFile(capturedFile);
          } else if (cameraTarget === "doc") {
            handleAddStagedDocument(capturedFile, "warranty_card");
          }
        }}
        onChooseFileInstead={() => {
          if (cameraTarget === "scanner") {
            scannerFileInputRef.current?.click();
          } else {
            docFileInputRef.current?.click();
          }
        }}
      />
    </div>
  );
};
