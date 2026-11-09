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
  saveProduct,
  saveWarranty,
  saveDocument,
  saveProductAsync,
  saveWarrantyAsync,
  saveDocumentAsync,
  computeProductStatus,
  isDuplicateProduct,
} from "../services/storageService.ts";
import { uploadDocumentToStorage } from "../services/storageUploadService.ts";
import { extractDocumentApi } from "../services/apiClient.ts";
import { testSampleDocuments } from "../data/seedData.ts";
import { CurrencySelect } from "../components/CurrencySelect.tsx";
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
  category: "invoice" | "warranty_card" | "booklet" | "other";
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
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().split("T")[0]);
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
  const [durationMonths, setDurationMonths] = useState<number>(12);
  const [commencementBasis, setCommencementBasis] = useState<
    "purchase_date" | "delivery_date" | "registration_date" | "pending_verification"
  >("purchase_date");
  const [startDate, setStartDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [hasExplicitEndDate, setHasExplicitEndDate] = useState(true);
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().split("T")[0];
  });
  const [partsCoverage, setPartsCoverage] = useState("100% manufacturer hardware defects");
  const [labourCoverage, setLabourCoverage] = useState("100% authorized service center labor");
  const [exclusionsText, setExclusionsText] = useState(
    "Accidental drops; liquid submersion; unauthorized modification; normal wear & tear"
  );
  const [conditionsText, setConditionsText] = useState(
    "Retain original purchase invoice; report defect within 14 days"
  );

  // Extended Warranty Collapsible
  const [hasExtendedWarranty, setHasExtendedWarranty] = useState(false);
  const [extendedProvider, setExtendedProvider] = useState("");
  const [extendedPolicyNumber, setExtendedPolicyNumber] = useState("");
  const [extendedDurationMonths, setExtendedDurationMonths] = useState<number>(12);
  const [extendedStartDate, setExtendedStartDate] = useState("");
  const [extendedEndDate, setExtendedEndDate] = useState("");
  const [extendedCoverageDetails, setExtendedCoverageDetails] = useState(
    "Zero deductible, accidental liquid & drop protection, authorized OEM parts"
  );

  // Multi-Document Staging
  const [stagedDocuments, setStagedDocuments] = useState<StagedDocument[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Validation & Duplicate Warning
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  // Refs for uploads
  const scannerFileInputRef = useRef<HTMLInputElement>(null);
  const scannerCameraInputRef = useRef<HTMLInputElement>(null);
  const docFileInputRef = useRef<HTMLInputElement>(null);
  const docCameraInputRef = useRef<HTMLInputElement>(null);

  // Recalculate end date from start date + duration months
  const recalculateEndDate = (start: string, months: number) => {
    if (!start) return;
    const d = new Date(start);
    if (!isNaN(d.getTime())) {
      d.setMonth(d.getMonth() + months);
      setEndDate(d.toISOString().split("T")[0]);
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
      setStartDate("");
      setEndDate("");
      setHasExplicitEndDate(false);
    }
  };

  // Check duplicate serial number live
  useEffect(() => {
    if (serialNumber && serialNumber.trim().length >= 4) {
      const check = isDuplicateProduct(serialNumber, brand);
      if (check.isDuplicate && check.existingProduct) {
        setDuplicateWarning(
          `Product with serial number "${serialNumber}" is already in your vault (${check.existingProduct.name} - ${check.existingProduct.brand}). Please confirm if this is a replacement unit or a duplicate registration.`
        );
      } else {
        setDuplicateWarning(null);
      }
    } else {
      setDuplicateWarning(null);
    }
  }, [serialNumber, brand]);

  // File validator helper
  const validateFile = (file: File): string | null => {
    const validMimes = [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "application/pdf",
    ];
    const isImage = validMimes.includes(file.type.toLowerCase());
    const isExtOk = /\.(jpe?g|png|webp|pdf)$/i.test(file.name);

    if (!isImage && !isExtOk) {
      return "Supported formats: PDF, JPG, JPEG, PNG, and WEBP only.";
    }
    const maxSizeBytes = 10 * 1024 * 1024; // 10MB
    if (file.size > maxSizeBytes) {
      return `File exceeds maximum allowed size of 10MB (Current: ${(file.size / (1024 * 1024)).toFixed(1)}MB).`;
    }
    return null;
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
        type: file.type || (file.name.endsWith(".pdf") ? "application/pdf" : "image/jpeg"),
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
    const err = validateFile(selectedFile);
    if (err) {
      setScanError(err);
      return;
    }

    setScanError(null);
    setIsScanning(true);
    setScanStep("Reading document pixels & analyzing visual layout...");

    const reader = new FileReader();
    reader.onload = async (e) => {
      const dataUrl = (e.target?.result as string) || "";
      try {
        setScanStep("Invoking Gemini 3.8 Flash multimodal legal document parser...");
        const result = await extractDocumentApi(
          dataUrl,
          selectedFile.type || "image/jpeg",
          selectedFile.name
        );

        setScanStep("Detecting currency, extracting clauses and confidence scores...");
        await new Promise((r) => setTimeout(r, 400));

        setExtractionResult(result);

        // Auto-fill Product Info
        if (result.product?.name) setName(result.product.name);
        if (result.product?.brand) setBrand(result.product.brand);
        if (result.product?.model) setModel(result.product.model);
        if (result.product?.serial_number) setSerialNumber(result.product.serial_number);
        if (result.product?.category) setCategory(result.product.category);

        // Auto-fill Purchase Info
        if (result.purchase?.purchase_date) {
          setPurchaseDate(result.purchase.purchase_date);
          setStartDate(result.purchase.purchase_date);
        }
        if (result.purchase?.retailer_name) setRetailer(result.purchase.retailer_name);
        if (result.purchase?.invoice_number) setInvoiceNumber(result.purchase.invoice_number);
        if (typeof result.purchase?.price === "number") setPurchasePrice(result.purchase.price);

        // Currency Detection from Document
        if (result.purchase?.currency) {
          const detectedIso = result.purchase.currency.toUpperCase().trim();
          setCurrency(detectedIso);
        }

        // Auto-fill Warranty Info
        if (result.warranty?.provider) {
          setProvider(result.warranty.provider);
        } else if (result.product?.brand) {
          setProvider(`${result.product.brand} Official`);
        }

        if (result.warranty?.type) {
          if (["manufacturer", "extended", "retailer", "commercial"].includes(result.warranty.type)) {
            setWarrantyType(
              result.warranty.type === "retailer"
                ? "seller"
                : result.warranty.type === "commercial"
                ? "protection_plan"
                : (result.warranty.type as any)
            );
          }
        }

        if (result.warranty?.duration_months) {
          const m = Number(result.warranty.duration_months);
          setDurationMonths(m);
          if (result.purchase?.purchase_date) {
            recalculateEndDate(result.purchase.purchase_date, m);
          }
        }

        if (result.warranty?.end_date) {
          setEndDate(result.warranty.end_date);
          setHasExplicitEndDate(true);
        }

        if (result.warranty?.parts_coverage) setPartsCoverage(result.warranty.parts_coverage);
        if (result.warranty?.labour_coverage) setLabourCoverage(result.warranty.labour_coverage);
        if (result.warranty?.exclusions && result.warranty.exclusions.length > 0) {
          setExclusionsText(result.warranty.exclusions.join("; "));
        }
        if (result.warranty?.conditions && result.warranty.conditions.length > 0) {
          setConditionsText(result.warranty.conditions.join("; "));
        }

        // Attach scanned document to staged documents automatically
        const scannedStaged: StagedDocument = {
          id: `scan_${Date.now()}`,
          name: selectedFile.name,
          size: selectedFile.size,
          type: selectedFile.type || "image/jpeg",
          dataUrl,
          category: "invoice",
          file: selectedFile,
        };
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
        setScanError(
          err instanceof Error
            ? err.message
            : "Gemini document scanner failed to process the document. You can still enter details manually."
        );
        setIsScanning(false);
      }
    };
    reader.readAsDataURL(selectedFile);
  };

  // Sample load for quick testing
  const handleLoadSample = (sample: (typeof testSampleDocuments)[0]) => {
    // Determine sample currency and simulated file
    const isINR = sample.previewSnippet.includes("₹") || sample.title.includes("INR");
    const currencySymbol = isINR ? "₹" : "$";
    const priceText = isINR ? "₹1,29,999.00" : "$1,899.99";

    const svgMock = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><rect width="100%" height="100%" fill="%23f8fafc"/><text x="30" y="50" font-family="sans-serif" font-size="18" font-weight="bold" fill="%230f172a">${sample.brand} Official Tax Invoice</text><text x="30" y="90" font-family="sans-serif" font-size="13" fill="%23475569">Item: ${sample.title}</text><text x="30" y="120" font-family="sans-serif" font-size="13" fill="%23475569">Retailer: ${sample.retailer}</text><text x="30" y="150" font-family="sans-serif" font-size="13" fill="%232563eb">Total: ${priceText} | Valid Manufacturer Warranty</text></svg>`;

    // Create a mock File object
    const blob = new Blob([svgMock], { type: "image/svg+xml" });
    const file = new File([blob], sample.fileName, { type: "image/jpeg" });
    handleProcessScanFile(file);
  };

  // Handle Form Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

    setIsSubmitting(true);

    try {
      const productId = `prod_${Date.now()}`;
      const warrantyId = `warr_${Date.now()}`;

      // Process Exclusions and Conditions
      const exclusions = exclusionsText
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);

      const conditions = conditionsText
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);

      // Verified commencement date determination
      const finalStartDate = commencementBasis === "pending_verification" ? "" : startDate;
      const finalEndDate = hasExplicitEndDate && commencementBasis !== "pending_verification" ? endDate : "";

      // Extended Warranty Details object
      let extendedDetails: ExtendedWarrantyDetails | undefined = undefined;
      if (hasExtendedWarranty && extendedProvider.trim()) {
        extendedDetails = {
          provider: extendedProvider.trim(),
          policyNumber: extendedPolicyNumber.trim() || undefined,
          durationMonths: Number(extendedDurationMonths) || 12,
          startDate: extendedStartDate || "",
          endDate: extendedEndDate || "",
          coverageDetails: extendedCoverageDetails.trim() || "Full extended coverage",
        };
      }

      // Save all staged documents and collect their generated IDs
      const savedDocIds: string[] = [];
      for (let idx = 0; idx < stagedDocuments.length; idx++) {
        const sDoc = stagedDocuments[idx];
        const docId = `doc_${Date.now()}_${idx}`;
        let downloadUrl = "";
        let storagePath = "";

        if (sDoc.file && user.id) {
          try {
            const uploadRes = await uploadDocumentToStorage(user.id, sDoc.file, docId);
            downloadUrl = uploadRes.downloadUrl;
            storagePath = uploadRes.storagePath;
          } catch (storageErr) {
            console.warn("Storage upload notice:", storageErr);
          }
        }

        const docType: UploadedDocument["documentType"] =
          sDoc.category === "warranty_card"
            ? "warranty_card"
            : sDoc.category === "booklet"
            ? "warranty_booklet"
            : "invoice";

        const uploadedDoc: UploadedDocument = {
          id: docId,
          productId,
          userId: user.id,
          fileName: sDoc.name,
          fileSize: sDoc.size,
          mimeType: sDoc.type,
          fileDataUrl: sDoc.dataUrl,
          storagePath: storagePath || undefined,
          downloadUrl: downloadUrl || undefined,
          documentType: docType,
          uploadedAt: new Date().toISOString(),
          extractionResult: extractionResult || undefined,
          verifiedByUser: true,
        };
        await saveDocumentAsync(uploadedDoc);
        savedDocIds.push(docId);
      }

      // Create Warranty Record
      const newWarranty: WarrantyRecord = {
        id: warrantyId,
        productId,
        userId: user.id,
        provider: provider.trim() || brand.trim(),
        warrantyType,
        durationMonths: Number(durationMonths) || 12,
        commencementBasis,
        startDate: finalStartDate,
        endDate: finalEndDate,
        partsCoverage,
        labourCoverage,
        exclusions: exclusions.length > 0 ? exclusions : ["Physical drops", "Liquid damage", "Unauthorized repair"],
        conditions: conditions.length > 0 ? conditions : ["Original proof of purchase required"],
        claimProcedure: "Submit online RMA request or contact customer care.",
        requiredDocuments: stagedDocuments.length > 0 ? stagedDocuments.map((d) => d.name) : ["Purchase Invoice"],
        serviceContacts: extractionResult?.warranty?.service_contacts
          ? {
              phone: extractionResult.warranty.service_contacts.phone || undefined,
              email: extractionResult.warranty.service_contacts.email || undefined,
              portalUrl: extractionResult.warranty.service_contacts.portal_url || undefined,
              address: extractionResult.warranty.service_contacts.physical_address || undefined,
            }
          : {},
        extendedWarranty: extendedDetails,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Construct Product Item
      const rawProduct: ProductItem = {
        id: productId,
        userId: user.id,
        name: name.trim(),
        brand: brand.trim(),
        model: model.trim() || "Standard Model",
        serialNumber: serialNumber.trim() || "PENDING-SERIAL",
        category,
        purchaseDate,
        retailer: retailer.trim() || "Direct Retailer",
        purchasePrice: typeof purchasePrice === "number" ? purchasePrice : parseFloat(purchasePrice) || 0,
        currency: currency.toUpperCase().trim() || "INR",
        invoiceNumber: invoiceNumber.trim(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: "active", // dynamically computed by computeProductStatus
        warrantyId,
        documentIds: savedDocIds,
      };

      // Calculate dynamic warranty status using verified dates & terms
      const computedProduct = computeProductStatus(rawProduct, [newWarranty]);

      await saveWarrantyAsync(newWarranty);
      await saveProductAsync(computedProduct);
      setIsSubmitting(false);
      onProductCreated(computedProduct);
      onNavigate("products");
    } catch (err: unknown) {
      console.error("Save product error:", err);
      setIsSubmitting(false);
      setFormError(err instanceof Error ? err.message : "Failed to save product to vault.");
    }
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
                Upload or capture an invoice, warranty slip, or receipt (PDF, JPG, JPEG, PNG, WEBP $\le 10$MB). Gemini will automatically extract fields, detect currencies, and populate this form.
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
                Powered by Gemini 3.8 Flash multimodal engine. Evaluating currency symbols, product model, serial numbers, and warranty durations.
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
                      scannerCameraInputRef.current?.click();
                    }}
                    className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl border border-slate-300 flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Take Photo</span>
                  </button>
                </div>
              </div>

              {/* Quick Sample Invoices */}
              <div className="space-y-2 pt-2">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  <span>Try With Verified Test Documents (1-Click Test Drive)</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {testSampleDocuments.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => handleLoadSample(s)}
                      className="p-2.5 text-left bg-white hover:bg-blue-50/60 rounded-xl border border-slate-200 hover:border-blue-300 transition-colors text-xs flex items-start gap-2 cursor-pointer shadow-2xs"
                    >
                      <div className="w-6 h-6 rounded bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                        {s.brand.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{s.title}</div>
                        <div className="text-[11px] text-slate-500 truncate">{s.previewSnippet}</div>
                      </div>
                    </button>
                  ))}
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
                <div className="font-bold text-sm">
                  Document Successfully Extracted with Gemini Multimodal AI
                </div>
                <div className="text-xs text-emerald-700 mt-0.5">
                  Form fields pre-filled below. Review and verify every field before saving to your vault.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExtractedEvidenceOpen(!extractedEvidenceOpen)}
              className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 flex items-center gap-1 cursor-pointer"
            >
              <span>{extractedEvidenceOpen ? "Hide Evidence" : "View Citations & Confidence"}</span>
              {extractedEvidenceOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {extractedEvidenceOpen && (
            <div className="pt-3 border-t border-emerald-200/80 space-y-2 text-xs">
              <div className="font-semibold text-emerald-900">Field-Level Confidence:</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                {Object.entries(extractionResult.field_confidence || {}).map(([key, score]) => (
                  <div key={key} className="bg-white/80 p-1.5 rounded-lg border border-emerald-200 flex justify-between">
                    <span className="text-slate-600">{key.replace("_", " ")}:</span>
                    <span className="font-bold text-emerald-700">
                      {typeof score === "number" ? `${Math.round(score * 100)}%` : "N/A"}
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

      {/* Duplicate Serial Number Live Warning */}
      {duplicateWarning && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-3 shadow-xs">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-bold text-amber-950">Potential Duplicate Registration Warning</div>
            <div className="leading-relaxed">{duplicateWarning}</div>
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
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                3
              </span>
              <h2 className="text-base font-bold text-slate-900">Warranty Coverage & Commencement</h2>
            </div>
            <span className="text-xs text-blue-700 font-semibold">Strict Rule Enforcement</span>
          </div>

          {/* Golden Rule Notice */}
          <div className="p-3.5 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-950 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong>Commencement Rule:</strong> Purchase date is <em>never</em> assumed as the warranty start date unless explicitly supported by verified warranty terms. Expiry is calculated dynamically only when duration and commencement date are verified.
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
                  if (startDate) {
                    recalculateEndDate(startDate, m);
                  }
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-blue-600 text-xs transition-colors"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block font-semibold text-slate-800 mb-1">
                Verified Commencement Trigger Basis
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
                <option value="pending_verification">
                  Commencement trigger unverified / pending documentation (Sets status to Pending Verification)
                </option>
              </select>
            </div>

            {commencementBasis !== "pending_verification" ? (
              <>
                <div>
                  <label className="block font-semibold text-slate-800 mb-1">
                    Verified Start Date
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
                    Verified Expiry Date
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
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
                      onChange={(e) => setExtendedDurationMonths(parseInt(e.target.value) || 12)}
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
            <span className="text-xs text-slate-500">PDF, JPG, PNG, WEBP ($\le 10$MB)</span>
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
              onClick={() => docCameraInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs rounded-xl border border-slate-300 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4 text-blue-600" />
              <span>Capture with Camera</span>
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
                        <option value="invoice">Invoice</option>
                        <option value="warranty_card">Warranty Card</option>
                        <option value="booklet">Booklet</option>
                        <option value="other">Other</option>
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
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Product to Vault</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
