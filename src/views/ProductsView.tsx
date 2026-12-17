/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from "react";
import {
  Package,
  Search,
  Filter,
  Plus,
  FileScan,
  ShieldCheck,
  Clock,
  Trash2,
  ChevronRight,
  Sparkles,
  FileText,
  ExternalLink,
  X,
  Edit2,
  UploadCloud,
  CheckCircle2,
  Wrench,
  AlertTriangle,
  Calendar,
  DollarSign,
  Tag,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { StatusBadge } from "../components/StatusBadge.tsx";
import {
  deleteProductAsync,
  deleteDocumentAsync,
  saveProductWithWarrantyAsync,
  saveDocumentAsync,
  saveServiceRecordAsync,
  isDemoModeActive,
  getActiveUserId,
} from "../services/storageService.ts";
import { uploadDocumentToStorage } from "../services/storageUploadService.ts";
import { CurrencySelect } from "../components/CurrencySelect.tsx";
import { validateDocumentUploadFile, normalizeDocumentMimeType } from "../utils/documentFiles.ts";
import { formatCurrencyAmount } from "../utils/currencies.ts";
import {
  deduplicateDocumentNames,
  getDocumentRoleLabel,
  isPolicyDocumentType,
  isProofOfPurchaseType,
} from "../utils/documentClassification.ts";
import {
  deriveWarrantyExpiryDate,
  isWarrantyPolicyVerified,
} from "../utils/warrantyExtraction.ts";
import type {
  ProductItem,
  WarrantyRecord,
  UploadedDocument,
  ClaimRecord,
  ServiceRecord,
} from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface ProductsViewProps {
  products: ProductItem[];
  warranties: WarrantyRecord[];
  documents: UploadedDocument[];
  claims?: ClaimRecord[];
  services?: ServiceRecord[];
  focusedProductRequest?: {
    productId: string;
    tab?: "specs" | "warranty";
    nonce: number;
  } | null;
  onNavigate: (view: NavView) => void;
  onSelectProductForClaim: (product: ProductItem) => void;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  products,
  warranties,
  documents,
  claims = [],
  services = [],
  focusedProductRequest,
  onNavigate,
  onSelectProductForClaim,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const selectedProduct = selectedProductId
    ? products.find((p) => p.id === selectedProductId) || null
    : null;
  const setSelectedProduct = (p: ProductItem | null) => {
    setSelectedProductId(p ? p.id : null);
    setEditSuccessBanner(null);
  };
  const [activeDetailTab, setActiveDetailTab] = useState<
    "specs" | "warranty" | "documents" | "claims" | "service"
  >("specs");

  React.useEffect(() => {
    if (!focusedProductRequest?.productId) return;
    const match = products.find((p) => p.id === focusedProductRequest.productId);
    if (match) {
      setSelectedProductId(match.id);
      setActiveDetailTab(focusedProductRequest.tab || "specs");
      setEditSuccessBanner(null);
    }
  }, [focusedProductRequest?.nonce, focusedProductRequest?.productId, focusedProductRequest?.tab, products]);

  // Edit Product Modal State
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const editingProduct = editingProductId
    ? products.find((p) => p.id === editingProductId) || null
    : null;
  const [editForm, setEditForm] = useState({
    name: "",
    brand: "",
    model: "",
    serialNumber: "",
    category: "",
    purchaseDate: "",
    retailer: "",
    purchasePrice: 0,
    currency: "INR",
    invoiceNumber: "",
    // Warranty info (never auto-invented)
    provider: "",
    warrantyType: "manufacturer" as WarrantyRecord["warrantyType"],
    durationMonths: 0,
    startDate: "",
    endDate: "",
    partsCoverage: "",
    labourCoverage: "",
    exclusionsText: "",
    policyDocumentId: "",
    warrantyDocumentRef: "",
  });

  // Additional Document Upload State
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [docType, setDocType] = useState<
    "invoice" | "warranty_card" | "service_record" | "receipt" | "extended_contract"
  >("receipt");
  const [docFileName, setDocFileName] = useState("");
  const [docDataUrl, setDocDataUrl] = useState("");
  const [docUploadError, setDocUploadError] = useState<string | null>(null);
  const [selectedDocFile, setSelectedDocFile] = useState<File | null>(null);
  const [isDocUploading, setIsDocUploading] = useState(false);
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccessBanner, setEditSuccessBanner] = useState<string | null>(null);

  // Authoritative Delete Confirmation Modal State
  const [pendingDeleteProduct, setPendingDeleteProduct] = useState<ProductItem | null>(null);
  const [removeDocsOnDelete, setRemoveDocsOnDelete] = useState(false);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Add Service Record State
  const [isAddingService, setIsAddingService] = useState(false);
  const [serviceForm, setServiceForm] = useState({
    serviceDate: new Date().toISOString().split("T")[0],
    serviceProvider: "",
    serviceType: "repair" as "repair" | "maintenance" | "inspection" | "replacement",
    cost: 0,
    coveredUnderWarranty: false,
    diagnosisReport: "",
    partsReplaced: "",
  });

  const filteredProducts = products.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.brand.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.model.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.serialNumber.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus =
      statusFilter === "all" || p.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const getWarranty = (productId: string, explicitWarrantyId?: string) => {
    if (explicitWarrantyId) {
      const exact = warranties.find((w) => w.id === explicitWarrantyId);
      if (exact) return exact;
    }
    return warranties.find((w) => w.productId === productId);
  };

  const getProductDocuments = (productId: string) => {
    const productDocs = documents.filter((d) => d.productId === productId);
    const seen = new Set<string>();
    return productDocs.filter((d) => {
      const key = `${d.fileName.trim().toLowerCase()}::${d.documentType}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const getProductClaims = (productId: string) => {
    return claims.filter((c) => c.productId === productId);
  };

  const getProductServices = (productId: string) => {
    return services.filter((s) => s.productId === productId);
  };

  const handleRequestDelete = (product: ProductItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isDeletingProduct) return;
    setActionError(null);
    setDeleteError(null);
    setRemoveDocsOnDelete(false);
    setPendingDeleteProduct(product);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteProduct || isDeletingProduct) return;
    const targetId = pendingDeleteProduct.id;
    setIsDeletingProduct(true);
    setDeleteError(null);
    setActionError(null);

    try {
      await deleteProductAsync(targetId, { removeDocuments: removeDocsOnDelete });
      if (selectedProductId === targetId) setSelectedProductId(null);
      if (editingProductId === targetId) setEditingProductId(null);
      setPendingDeleteProduct(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not delete product from cloud database. Your product remains in inventory.";
      setDeleteError(msg);
      setActionError(msg);
    } finally {
      setIsDeletingProduct(false);
    }
  };

  const handleDeleteLinkedDocument = async (docId: string) => {
    if (deletingDocId) return;
    setDeletingDocId(docId);
    setDocUploadError(null);
    setActionError(null);
    try {
      await deleteDocumentAsync(docId);
      setConfirmDeleteDocId(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not delete document.";
      setDocUploadError(msg);
      setActionError(msg);
    } finally {
      setDeletingDocId(null);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (p: ProductItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const warr = getWarranty(p.id, p.warrantyId);
    const linkedDoc = warr?.policyDocumentId
      ? documents.find((d) => d.id === warr.policyDocumentId)
      : undefined;
    const isRealPolicyDoc = Boolean(
      linkedDoc
        ? isPolicyDocumentType(linkedDoc.documentType)
        : warr?.policyDocumentId && warr?.hasPolicyDocument !== false && !isProofOfPurchaseType(warr?.sourceDocumentType)
    );
    setEditError(null);
    setEditSuccessBanner(null);
    setEditingProductId(p.id);
    setEditForm({
      name: p.name,
      brand: p.brand,
      model: p.model,
      serialNumber: p.serialNumber,
      category: p.category,
      purchaseDate: p.purchaseDate,
      retailer: p.retailer,
      purchasePrice: p.purchasePrice,
      currency: p.currency,
      invoiceNumber: p.invoiceNumber,
      provider: warr?.provider || "",
      warrantyType: warr?.warrantyType || "manufacturer",
      durationMonths: Number(warr?.durationMonths) || 0,
      startDate: warr?.startDate || "",
      endDate: warr?.endDate || "",
      partsCoverage: warr?.partsCoverage || "",
      labourCoverage: warr?.labourCoverage || "",
      exclusionsText: (warr?.exclusions || []).join("\n"),
      policyDocumentId: isRealPolicyDoc ? (warr?.policyDocumentId || "") : "",
      warrantyDocumentRef: isRealPolicyDoc ? (warr?.warrantyDocumentRef || "") : "",
    });
  };

  // Save Edit + Linked Warranty Record atomically to Firestore preserving verified provenance
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct || isSavingEdit) return;
    if (!editForm.name.trim()) {
      setEditError("Product name is required.");
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);

    const existingWarr = getWarranty(editingProduct.id, editingProduct.warrantyId);
    const parsedExclusions = editForm.exclusionsText
      .split(/[\n;]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const durationNum = Math.max(0, Number(editForm.durationMonths) || 0);

    const hasWarrantyDetails = Boolean(
      existingWarr ||
        editForm.provider.trim() ||
        durationNum > 0 ||
        editForm.startDate.trim() ||
        editForm.endDate.trim() ||
        editForm.partsCoverage.trim() ||
        editForm.labourCoverage.trim() ||
        parsedExclusions.length > 0 ||
        editForm.policyDocumentId.trim() ||
        editForm.warrantyDocumentRef.trim()
    );

    const activeUserId = getActiveUserId();
    const canonicalWarrantyId =
      existingWarr?.id ||
      editingProduct.warrantyId ||
      `warr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const nowIso = new Date().toISOString();
    const selectedPolicyDoc = editForm.policyDocumentId.trim()
      ? documents.find((d) => d.id === editForm.policyDocumentId.trim())
      : undefined;
    const selectedIsPolicy = Boolean(
      selectedPolicyDoc && isPolicyDocumentType(selectedPolicyDoc.documentType)
    );
    const existingPolicyDoc = existingWarr?.policyDocumentId
      ? documents.find((d) => d.id === existingWarr.policyDocumentId)
      : undefined;
    const preservedPolicyId = selectedIsPolicy
      ? selectedPolicyDoc!.id
      : existingWarr?.policyDocumentId &&
        (!existingPolicyDoc || isPolicyDocumentType(existingPolicyDoc.documentType))
      ? existingWarr.policyDocumentId
      : undefined;
    const hasPolicyDocument = Boolean(
      preservedPolicyId ||
        existingWarr?.hasPolicyDocument ||
        (editForm.warrantyDocumentRef.trim() && selectedIsPolicy)
    );

    // Track per-field edits without stripping existing document provenance on untouched fields
    const updatedWarrProv = { ...(existingWarr?.fieldProvenance || {}) };
    const markWarrIfChanged = (key: string, prevVal: unknown, nextVal: unknown) => {
      if (String(prevVal ?? "").trim() !== String(nextVal ?? "").trim()) {
        updatedWarrProv[key] = {
          source: "edited_by_user",
          verificationStatus: "user_unverified",
          updatedAt: nowIso,
        };
      }
    };
    markWarrIfChanged("provider", existingWarr?.provider || "", editForm.provider.trim());
    markWarrIfChanged("durationMonths", existingWarr?.durationMonths || 0, durationNum);
    markWarrIfChanged("startDate", existingWarr?.startDate || "", editForm.startDate.trim());
    markWarrIfChanged("endDate", existingWarr?.endDate || "", editForm.endDate.trim());
    markWarrIfChanged("partsCoverage", existingWarr?.partsCoverage || "", editForm.partsCoverage.trim());
    markWarrIfChanged("labourCoverage", existingWarr?.labourCoverage || "", editForm.labourCoverage.trim());
    markWarrIfChanged("exclusions", (existingWarr?.exclusions || []).join("\n"), parsedExclusions.join("\n"));

    const warrantyToSave: WarrantyRecord | null = hasWarrantyDetails
      ? {
          id: canonicalWarrantyId,
          productId: editingProduct.id,
          userId:
            !isDemoModeActive() && activeUserId !== "usr_guest"
              ? activeUserId
              : existingWarr?.userId || editingProduct.userId,
          provider: editForm.provider.trim(),
          warrantyType: editForm.warrantyType || existingWarr?.warrantyType || "manufacturer",
          durationMonths: durationNum,
          startDate: editForm.startDate.trim(),
          endDate: editForm.endDate.trim(),
          commencementBasis:
            editForm.startDate.trim()
              ? existingWarr?.commencementBasis === "pending_verification"
                ? "custom"
                : existingWarr?.commencementBasis || "custom"
              : existingWarr?.commencementBasis,
          ...(existingWarr?.extendedWarranty
            ? { extendedWarranty: existingWarr.extendedWarranty }
            : {}),
          partsCoverage: editForm.partsCoverage.trim(),
          labourCoverage: editForm.labourCoverage.trim(),
          ...(existingWarr?.specialCoverage
            ? { specialCoverage: existingWarr.specialCoverage }
            : {}),
          exclusions: parsedExclusions,
          conditions: existingWarr?.conditions || [],
          claimProcedure: existingWarr?.claimProcedure || "",
          requiredDocuments: existingWarr?.requiredDocuments || [],
          serviceContacts: existingWarr?.serviceContacts || {},
          ...(existingWarr?.policyTermsExcerpt
            ? { policyTermsExcerpt: existingWarr.policyTermsExcerpt }
            : {}),
          ...(preservedPolicyId ? { policyDocumentId: preservedPolicyId } : {}),
          ...(selectedIsPolicy && selectedPolicyDoc
            ? { warrantyDocumentRef: selectedPolicyDoc.fileName }
            : hasPolicyDocument && editForm.warrantyDocumentRef.trim()
            ? { warrantyDocumentRef: editForm.warrantyDocumentRef.trim() }
            : existingWarr?.warrantyDocumentRef && hasPolicyDocument
            ? { warrantyDocumentRef: existingWarr.warrantyDocumentRef }
            : {}),
          ...(existingWarr?.sourceDocumentId ? { sourceDocumentId: existingWarr.sourceDocumentId } : {}),
          ...(existingWarr?.sourceDocumentName ? { sourceDocumentName: existingWarr.sourceDocumentName } : {}),
          ...(existingWarr?.sourceDocumentType ? { sourceDocumentType: existingWarr.sourceDocumentType } : {}),
          hasPolicyDocument,
          verificationStatus: hasPolicyDocument
            ? "verified_policy"
            : existingWarr?.verificationStatus === "extracted_from_invoice"
            ? "extracted_from_invoice"
            : "manual_unverified",
          entrySource:
            existingWarr?.entrySource === "document_scan"
              ? "mixed"
              : existingWarr?.entrySource || "manual",
          fieldProvenance: updatedWarrProv,
          createdAt: existingWarr?.createdAt || nowIso,
          updatedAt: nowIso,
        }
      : null;

    const mergedDocIds = Array.from(
      new Set([
        ...(editingProduct.documentIds || []),
        ...(preservedPolicyId ? [preservedPolicyId] : []),
      ])
    );

    const updatedProdProv = { ...(editingProduct.fieldProvenance || {}) };
    const markProdIfChanged = (key: string, prevVal: unknown, nextVal: unknown) => {
      if (String(prevVal ?? "").trim() !== String(nextVal ?? "").trim()) {
        updatedProdProv[key] = {
          source: "edited_by_user",
          verificationStatus: "user_unverified",
          updatedAt: nowIso,
        };
      }
    };
    markProdIfChanged("name", editingProduct.name, editForm.name.trim());
    markProdIfChanged("brand", editingProduct.brand, editForm.brand.trim());
    markProdIfChanged("model", editingProduct.model, editForm.model.trim());
    markProdIfChanged("serialNumber", editingProduct.serialNumber, editForm.serialNumber.trim());
    markProdIfChanged("purchaseDate", editingProduct.purchaseDate, editForm.purchaseDate);
    markProdIfChanged("retailer", editingProduct.retailer, editForm.retailer);
    markProdIfChanged("purchasePrice", editingProduct.purchasePrice, Number(editForm.purchasePrice) || 0);
    markProdIfChanged("currency", editingProduct.currency, editForm.currency || "INR");
    markProdIfChanged("invoiceNumber", editingProduct.invoiceNumber, editForm.invoiceNumber);

    const updatedProductInput: ProductItem = {
      ...editingProduct,
      name: editForm.name.trim(),
      brand: editForm.brand.trim(),
      model: editForm.model.trim(),
      serialNumber: editForm.serialNumber.trim() || "PENDING-VERIFICATION",
      category: editForm.category,
      purchaseDate: editForm.purchaseDate,
      retailer: editForm.retailer,
      purchasePrice: Number(editForm.purchasePrice) || 0,
      currency: editForm.currency || "INR",
      invoiceNumber: editForm.invoiceNumber,
      documentIds: mergedDocIds,
      ...(warrantyToSave ? { warrantyId: warrantyToSave.id } : {}),
      entrySource:
        editingProduct.entrySource === "document_scan"
          ? "mixed"
          : editingProduct.entrySource || "manual",
      fieldProvenance: updatedProdProv,
      updatedAt: nowIso,
    };

    try {
      await saveProductWithWarrantyAsync(updatedProductInput, warrantyToSave);
      setEditingProductId(null);
      if (selectedProductId === editingProduct.id) {
        if (warrantyToSave) setActiveDetailTab("warranty");
        setEditSuccessBanner(
          warrantyToSave
            ? "Product details and linked warranty terms saved."
            : "Product details saved."
        );
      }
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : "Could not save changes to the cloud database. Please retry."
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Handle Document Upload for Product
  const handleDocFileSelect = (file: File) => {
    setDocUploadError(null);
    const validation = validateDocumentUploadFile(file);
    if (!validation.valid) {
      setDocUploadError(validation.error || "Choose a PDF, JPG, JPEG, PNG or WEBP file smaller than 10 MB.");
      setSelectedDocFile(null);
      setDocFileName("");
      setDocDataUrl("");
      return;
    }
    setSelectedDocFile(file);
    setDocFileName(file.name);
    const reader = new FileReader();
    reader.onload = (e) => {
      setDocDataUrl((e.target?.result as string) || "");
    };
    reader.readAsDataURL(file);
  };

  const handleSaveUploadedDoc = async () => {
    if (!selectedProduct || !selectedDocFile || !docFileName) {
      setDocUploadError("Choose a document file before attaching it.");
      return;
    }
    setIsDocUploading(true);
    setDocUploadError(null);

    try {
      const docId = `doc_${Date.now()}`;
      let storagePath: string | undefined;

      let demoPreview = "";
      if (isDemoModeActive()) {
        demoPreview = docDataUrl;
      } else {
        if (!selectedProduct.userId || selectedProduct.userId === "usr_guest" || selectedProduct.userId.startsWith("usr_demo")) {
          throw new Error("Sign in with Google before attaching a private document.");
        }
        const uploadRes = await uploadDocumentToStorage(selectedProduct.userId, selectedDocFile, docId);
        storagePath = uploadRes.storagePath;
      }

      const newDoc: UploadedDocument = {
        id: docId,
        userId: selectedProduct.userId,
        productId: selectedProduct.id,
        fileName: docFileName,
        fileSize: selectedDocFile.size,
        mimeType: normalizeDocumentMimeType(selectedDocFile.type, selectedDocFile.name) || "image/jpeg",
        fileDataUrl: demoPreview,
        storagePath,
        documentType: docType,
        uploadedAt: new Date().toISOString(),
        verifiedByUser: true,
      };

      await saveDocumentAsync(newDoc);
      setIsUploadingDoc(false);
      setSelectedDocFile(null);
      setDocFileName("");
      setDocDataUrl("");
      setDocUploadError(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      setDocUploadError(err instanceof Error ? err.message : "The document was not saved. Please try again.");
    } finally {
      setIsDocUploading(false);
    }
  };

  // Handle Add Service Record
  const handleSaveServiceRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;

    const newRecord: ServiceRecord = {
      id: `svc_${Date.now()}`,
      productId: selectedProduct.id,
      userId: selectedProduct.userId,
      serviceDate: serviceForm.serviceDate,
      serviceProvider: serviceForm.serviceProvider.trim() || "Not specified",
      serviceType: serviceForm.serviceType,
      cost: Number(serviceForm.cost) || 0,
      currency: selectedProduct.currency || "INR",
      coveredUnderWarranty: serviceForm.coveredUnderWarranty,
      technicianNotes: serviceForm.diagnosisReport.trim() || "No notes provided",
      partsReplaced: serviceForm.partsReplaced
        ? serviceForm.partsReplaced.split(",").map((p) => p.trim())
        : [],
      createdAt: new Date().toISOString(),
    };

    try {
      await saveServiceRecordAsync(newRecord);
      setIsAddingService(false);
      setServiceForm({
        serviceDate: new Date().toISOString().split("T")[0],
        serviceProvider: "",
        serviceType: "repair",
        cost: 0,
        coveredUnderWarranty: false,
        diagnosisReport: "",
        partsReplaced: "",
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save service record.");
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-200 gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
            Registered Products & Warranties
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Master vault of registered consumer hardware, active terms, and linked receipts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigate("extraction")}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <FileScan className="w-4 h-4" />
            <span>Scan Invoice</span>
          </button>
          <button
            onClick={() => onNavigate("add-product")}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Add Manual</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-600 hover:text-rose-800 font-semibold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* When NO products exist at all: MANDATORY EMPTY STATE (Requirement 8) */}
      {products.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-14 text-center shadow-xs space-y-5 my-6">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 mx-auto">
            <Package className="w-8 h-8" />
          </div>

          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-xl font-bold text-slate-950">
              Your product inventory is empty.
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              Register your first product to start tracking warranties and managing service claims.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => onNavigate("extraction")}
              className="w-full sm:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <FileScan className="w-4 h-4" />
              <span>Scan Invoice / Receipt</span>
            </button>
            <button
              onClick={() => onNavigate("add-product")}
              className="w-full sm:w-auto px-6 py-3 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-xl border border-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Register Manually</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Filter and Search Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by product, brand, model, or serial..."
                className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-white border border-slate-300 focus:outline-blue-600 text-slate-900 placeholder:text-slate-400"
              />
            </div>

            {/* Status Filter Tabs */}
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
              {["all", "active", "expiring_soon", "expired", "pending_verification", "unknown"].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === st
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {st === "all" ? "All Products" : st.replace("_", " ").toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {/* Products Grid */}
          {filteredProducts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs">
              <Search className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-900">No matching products found</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                No products match "{searchQuery}" under the selected filter. Try adjusting search parameters.
              </p>
              <button
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("all");
                }}
                className="mt-3 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Clear Search Filters
              </button>
            </div>
          ) : (
            <>
              <div className="md:hidden space-y-3">
              {filteredProducts.map((p) => {
                const warr = getWarranty(p.id, p.warrantyId);
                const docs = getProductDocuments(p.id);
                const pClaims = getProductClaims(p.id);

                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedProduct(p);
                      setActiveDetailTab("specs");
                    }}
                    className="bg-white rounded-xl border border-[#D8D5CE] p-4 hover:border-[#0B132B]/40 transition-colors cursor-pointer flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider font-mono truncate max-w-[150px]">
                          {p.category}
                        </span>
                        <StatusBadge
                          status={p.status}
                          size="sm"
                          policyVerified={isWarrantyPolicyVerified(warr, docs)}
                        />
                      </div>

                      <h3 className="font-bold text-sm text-[#0B132B] line-clamp-1">
                        {p.name}
                      </h3>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {p.brand} {p.model}
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-[#E4E2DD] space-y-1 text-xs text-slate-600">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Serial No:</span>
                          <span className="font-mono text-slate-800">{p.serialNumber}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Purchased:</span>
                          <span className="font-mono text-slate-800">{p.purchaseDate || "Not specified"}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Coverage End:</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {warr?.endDate || (p.status === "pending_verification" ? "Pending" : "Not specified")}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-2.5 border-t border-[#E4E2DD] flex items-center justify-between">
                      <span className="text-[11px] text-slate-500">
                        {docs.length} Doc(s){pClaims.length > 0 ? ` · ${pClaims.length} Claim` : ""}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => handleOpenEdit(p, e)}
                          className="p-1.5 text-slate-500 hover:text-[#0B132B] hover:bg-[#FAF9F6] rounded cursor-pointer"
                          title="Edit product"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProductForClaim(p);
                            onNavigate("claim-copilot");
                          }}
                          className="px-2.5 py-1 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 cursor-pointer"
                        >
                          Copilot
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleRequestDelete(p, e)}
                          disabled={isDeletingProduct}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded cursor-pointer disabled:opacity-40"
                          title="Remove product"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block bg-white rounded-xl border border-[#D8D5CE] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#FAF9F6] border-b border-[#D8D5CE] text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Product &amp; Model</th>
                      <th className="py-3 px-4 font-semibold">Serial / Retailer</th>
                      <th className="py-3 px-4 font-semibold">Purchase Date</th>
                      <th className="py-3 px-4 font-semibold">Warranty End</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E2DD]">
                    {filteredProducts.map((p) => {
                      const warr = getWarranty(p.id, p.warrantyId);
                      const docs = getProductDocuments(p.id);
                      const pClaims = getProductClaims(p.id);

                      return (
                        <tr
                          key={p.id}
                          onClick={() => {
                            setSelectedProduct(p);
                            setActiveDetailTab("specs");
                          }}
                          className="hover:bg-[#FAF9F6] transition-colors cursor-pointer group"
                        >
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-sm text-[#0B132B] group-hover:text-[#1D4ED8] transition-colors">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {p.brand}{p.model ? ` · ${p.model}` : ""} · {docs.length} doc(s){pClaims.length > 0 ? ` · ${pClaims.length} claim(s)` : ""}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-mono text-slate-800">{p.serialNumber || "Not specified"}</div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">{p.retailer || "—"}</div>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                            {p.purchaseDate || "—"}
                          </td>
                          <td className="py-3.5 px-4 font-mono font-semibold text-[#0B132B] whitespace-nowrap">
                            {warr?.endDate || (p.status === "pending_verification" ? "Pending" : "Not set")}
                          </td>
                          <td className="py-3.5 px-4">
                            <StatusBadge
                              status={p.status}
                              size="sm"
                              policyVerified={isWarrantyPolicyVerified(warr, docs)}
                            />
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => handleOpenEdit(p, e)}
                                className="p-1.5 text-slate-500 hover:text-[#0B132B] hover:bg-white rounded border border-transparent hover:border-[#D8D5CE] cursor-pointer"
                                title="Edit product details"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectProductForClaim(p);
                                  onNavigate("claim-copilot");
                                }}
                                className="px-2.5 py-1 text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                              >
                                Copilot
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleRequestDelete(p, e)}
                                disabled={isDeletingProduct}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded cursor-pointer disabled:opacity-40"
                                title="Delete product"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            </>
          )}
        </>
      )}

      {/* PRODUCT DETAIL MODAL */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-3 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge
                    status={selectedProduct.status}
                    size="sm"
                    policyVerified={isWarrantyPolicyVerified(
                      getWarranty(selectedProduct.id, selectedProduct.warrantyId),
                      getProductDocuments(selectedProduct.id)
                    )}
                  />
                  <span className="text-xs text-slate-400 font-mono">ID: {selectedProduct.id}</span>
                </div>
                <h2 className="text-xl font-bold text-slate-900 mt-2">
                  {selectedProduct.name}
                </h2>
                <div className="text-xs text-slate-500">
                  {selectedProduct.brand} · Model: {selectedProduct.model}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleOpenEdit(selectedProduct)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Product</span>
                </button>
                <button
                  onClick={() => setSelectedProduct(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {editSuccessBanner && (
              <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{editSuccessBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditSuccessBanner(null)}
                  className="text-emerald-700 hover:text-emerald-950 font-semibold cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Modal Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl overflow-x-auto text-xs">
              <button
                onClick={() => setActiveDetailTab("specs")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeDetailTab === "specs"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Specifications & Identity
              </button>
              <button
                onClick={() => setActiveDetailTab("warranty")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeDetailTab === "warranty"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Warranty Policy Terms
              </button>
              <button
                onClick={() => setActiveDetailTab("documents")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeDetailTab === "documents"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Linked Documents ({getProductDocuments(selectedProduct.id).length})
              </button>
              <button
                onClick={() => setActiveDetailTab("claims")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeDetailTab === "claims"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Claims History ({getProductClaims(selectedProduct.id).length})
              </button>
              <button
                onClick={() => setActiveDetailTab("service")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeDetailTab === "service"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Service Log ({getProductServices(selectedProduct.id).length})
              </button>
            </div>

            {/* Tab 1: Specs & Identity */}
            {activeDetailTab === "specs" && (() => {
              const selectedWarr = getWarranty(selectedProduct.id, selectedProduct.warrantyId);
              const startDateMs = selectedWarr?.startDate ? Date.parse(`${selectedWarr.startDate}T00:00:00Z`) : NaN;
              const endDateMs = selectedWarr?.endDate ? Date.parse(`${selectedWarr.endDate}T00:00:00Z`) : NaN;
              const nowMs = Date.now();
              const hasValidTimeline = Number.isFinite(startDateMs) && Number.isFinite(endDateMs) && endDateMs > startDateMs;
              const elapsedPct = hasValidTimeline
                ? Math.max(0, Math.min(100, Math.round(((nowMs - startDateMs) / (endDateMs - startDateMs)) * 100)))
                : null;
              const daysRemaining = Number.isFinite(endDateMs)
                ? Math.ceil((endDateMs - nowMs) / (1000 * 60 * 60 * 24))
                : null;

              return (
                <div className="space-y-4">
                  {/* Recorded Warranty Timeline Summary */}
                  <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#D8D5CE] space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E]">
                          Warranty Timeline
                        </span>
                        <div className="text-sm font-bold text-[#0B132B] mt-0.5">
                          {selectedWarr?.provider || "Warranty Provider Unspecified"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {daysRemaining !== null && (
                          <span
                            className={`px-2.5 py-1 rounded-md font-mono font-semibold border ${
                              daysRemaining < 0
                                ? "bg-rose-50 text-rose-800 border-rose-200"
                                : daysRemaining <= 30
                                ? "bg-amber-50 text-amber-900 border-amber-200"
                                : "bg-teal-50 text-[#0F766E] border-teal-200"
                            }`}
                          >
                            {daysRemaining < 0
                              ? `Expired ${Math.abs(daysRemaining)}d ago`
                              : daysRemaining === 0
                              ? "Expires today"
                              : `${daysRemaining} days left`}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveDetailTab("warranty")}
                          className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          View Terms →
                        </button>
                      </div>
                    </div>

                    {elapsedPct !== null && (
                      <div className="space-y-1">
                        <div className="h-2 w-full rounded-full bg-[#E4E2DD] overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              daysRemaining !== null && daysRemaining < 0
                                ? "bg-rose-600"
                                : daysRemaining !== null && daysRemaining <= 30
                                ? "bg-amber-500"
                                : "bg-[#0F766E]"
                            }`}
                            style={{ width: `${elapsedPct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-600">
                          <span>Start: {selectedWarr?.startDate}</span>
                          <span>Expiry: {selectedWarr?.endDate}</span>
                        </div>
                      </div>
                    )}

                    {!selectedWarr && (
                      <div className="text-[11px] text-slate-500">
                        No warranty dates linked yet. Click Edit Product to add coverage dates or upload a warranty document.
                      </div>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-400 block mb-0.5">Serial Number</span>
                      <span className="font-mono font-bold text-slate-900 text-sm">
                        {selectedProduct.serialNumber}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-400 block mb-0.5">Category</span>
                      <span className="font-semibold text-slate-900">
                        {selectedProduct.category}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-400 block mb-0.5">Retailer / Merchant</span>
                      <span className="font-semibold text-slate-900">
                        {selectedProduct.retailer}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-400 block mb-0.5">Purchase Date & Price</span>
                      <span className="font-semibold text-slate-900">
                        {formatCurrencyAmount(selectedProduct.purchasePrice, selectedProduct.currency)} · {selectedProduct.purchaseDate}
                      </span>
                      {selectedProduct.invoiceNumber && (
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          Inv: {selectedProduct.invoiceNumber}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Tab 2: Warranty Terms */}
            {activeDetailTab === "warranty" && (() => {
              const selectedWarr = getWarranty(selectedProduct.id, selectedProduct.warrantyId);
              const productDocs = getProductDocuments(selectedProduct.id);
              const policyRefId = selectedWarr?.policyDocumentId;
              const linkedPolicyDoc = policyRefId
                ? productDocs.find((d) => d.id === policyRefId && isPolicyDocumentType(d.documentType))
                : productDocs.find((d) => isPolicyDocumentType(d.documentType));
              const sourceDoc = selectedWarr?.sourceDocumentId
                ? productDocs.find((d) => d.id === selectedWarr.sourceDocumentId)
                : policyRefId
                ? productDocs.find((d) => d.id === policyRefId)
                : undefined;

              const attachedPolicyNames = deduplicateDocumentNames([
                linkedPolicyDoc?.fileName,
                selectedWarr?.hasPolicyDocument || linkedPolicyDoc
                  ? selectedWarr?.warrantyDocumentRef
                  : null,
              ]).filter((name) => {
                // Never display an attached invoice filename inside attached warranty policy references
                const matchingPurchase = productDocs.find(
                  (d) => d.fileName.toLowerCase() === name.toLowerCase() && isProofOfPurchaseType(d.documentType)
                );
                return !matchingPurchase;
              });

              const hasAttachedPolicyDoc = Boolean(
                linkedPolicyDoc || attachedPolicyNames.length > 0 || selectedWarr?.hasPolicyDocument
              );
              const isInvoiceSourced =
                !hasAttachedPolicyDoc &&
                (selectedWarr?.verificationStatus === "extracted_from_invoice" ||
                  isProofOfPurchaseType(sourceDoc?.documentType || selectedWarr?.sourceDocumentType));
              const isManualUnverified = !hasAttachedPolicyDoc && !isInvoiceSourced;

              const sourcePurchaseNames = deduplicateDocumentNames([
                sourceDoc && isProofOfPurchaseType(sourceDoc.documentType) ? sourceDoc.fileName : null,
                !hasAttachedPolicyDoc && isInvoiceSourced ? selectedWarr?.sourceDocumentName : null,
                ...productDocs
                  .filter((d) => isProofOfPurchaseType(d.documentType))
                  .map((d) => d.fileName),
              ]);

              return (
                <div className="space-y-4">
                  {selectedWarr ? (
                    <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 text-xs space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <div className="font-bold text-blue-950 text-sm">
                            {selectedWarr.provider ? `${selectedWarr.provider} Warranty` : "Linked Warranty Record"}
                          </div>
                          {hasAttachedPolicyDoc ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              Policy Document Attached
                            </span>
                          ) : isInvoiceSourced ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                              Extracted from Proof of Purchase (No Policy Doc)
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                              Manual Entry — Unverified
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-blue-100 text-blue-800">
                            {selectedWarr.warrantyType}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(selectedProduct)}
                            className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 hover:bg-blue-100/50 text-blue-700 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>Edit Warranty</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3 text-slate-700 pt-1">
                        <div>
                          <strong>Warranty Provider:</strong>{" "}
                          <span>{selectedWarr.provider || "Not specified"}</span>
                        </div>
                        <div>
                          <strong>Duration:</strong>{" "}
                          <span className="font-mono">
                            {selectedWarr.durationMonths > 0
                              ? `${selectedWarr.durationMonths} months`
                              : "Not specified"}
                          </span>
                        </div>
                        <div>
                          <strong>Start Date:</strong>{" "}
                          <span className="font-mono">{selectedWarr.startDate || "Not specified"}</span>
                        </div>
                        <div>
                          <strong>Expiry Date:</strong>{" "}
                          <span className="font-mono font-bold text-slate-900">
                            {selectedWarr.endDate || "Not specified"}
                          </span>
                        </div>
                        <div className="sm:col-span-2">
                          <strong>Parts Coverage:</strong> {selectedWarr.partsCoverage || "Unavailable (no policy terms stored)"}
                        </div>
                        <div className="sm:col-span-2">
                          <strong>Labour Coverage:</strong> {selectedWarr.labourCoverage || "Unavailable (no policy terms stored)"}
                        </div>
                        <div className="sm:col-span-2">
                          <strong>Attached Warranty Policy Document:</strong>{" "}
                          <span className="font-mono text-slate-800">
                            {attachedPolicyNames.length > 0
                              ? attachedPolicyNames.join(", ")
                              : "None attached"}
                          </span>
                        </div>
                        {sourcePurchaseNames.length > 0 && (
                          <div className="sm:col-span-2">
                            <strong>Proof of Purchase Reference:</strong>{" "}
                            <span className="font-mono text-slate-700">
                              {sourcePurchaseNames.join(", ")} (Proof of Purchase — not a full warranty policy)
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-blue-200">
                        <div className="flex items-center justify-between mb-1">
                          <div className="font-semibold text-rose-800">Key Exclusion Clauses:</div>
                          {(selectedWarr.exclusions?.length || 0) === 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              {hasAttachedPolicyDoc ? "NONE LISTED" : "POLICY UNAVAILABLE"}
                            </span>
                          )}
                        </div>
                        {(selectedWarr.exclusions?.length || 0) === 0 ? (
                          <p className="text-xs text-slate-500 italic">
                            {hasAttachedPolicyDoc
                              ? "No exclusions identified in the attached warranty document."
                              : "Exclusions cannot be confirmed as absent because no official warranty policy document is attached."}
                          </p>
                        ) : (
                          <ul className="list-disc pl-4 space-y-0.5 text-slate-600 text-xs">
                            {selectedWarr.exclusions.map((ex, i) => (
                              <li key={i}>{ex}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {isManualUnverified && (
                        <div className="p-2.5 rounded-lg bg-amber-50/80 border border-amber-200 text-[11px] text-amber-900">
                          <strong>Source Note:</strong> These warranty terms were entered manually without an uploaded warranty policy document. Attach a warranty card or booklet to verify full coverage and exclusions.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300 space-y-3">
                      <p>No warranty record linked. Click "Edit Product" to add warranty details.</p>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(selectedProduct)}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Add Warranty Details</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Tab 3: Linked Documents & Upload Additional */}
            {activeDetailTab === "documents" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-xs text-slate-900">
                    Uploaded Proof Documents
                  </div>
                  <button
                    onClick={() => setIsUploadingDoc(true)}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>Upload Additional Document</span>
                  </button>
                </div>

                {isUploadingDoc && (
                  <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3 text-xs">
                    <div className="font-bold text-blue-900">Attach Document to {selectedProduct.name}</div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-700 font-semibold mb-1">Document Category</label>
                        <select
                          value={docType}
                          onChange={(e) => setDocType(e.target.value as any)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                        >
                          <option value="receipt">Sales Receipt (Proof of Purchase)</option>
                          <option value="invoice">Tax Invoice (Proof of Purchase)</option>
                          <option value="warranty_card">Warranty Card / Certificate</option>
                          <option value="warranty_booklet">Warranty Policy Booklet</option>
                          <option value="service_record">Service / Repair Report</option>
                          <option value="extended_contract">Extended Protection Contract</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-slate-700 font-semibold mb-1">Choose File</label>
                        <input
                          type="file"
                          ref={fileInputRef}
                          onChange={(e) => {
                            if (e.target.files?.[0]) handleDocFileSelect(e.target.files[0]);
                          }}
                          accept="image/*,.pdf"
                          className="w-full text-xs text-slate-500 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-xs file:bg-blue-600 file:text-white"
                        />
                      </div>
                    </div>

                    {docUploadError && (
                      <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-800">{docUploadError}</div>
                    )}

                    {docFileName && (
                      <div className="text-[11px] text-emerald-800 font-medium flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Ready to attach: {docFileName}</span>
                      </div>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        onClick={() => { setIsUploadingDoc(false); setDocUploadError(null); }}
                        className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleSaveUploadedDoc}
                        disabled={!docFileName || isDocUploading}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-xs rounded-lg cursor-pointer flex items-center gap-1.5"
                      >
                        {isDocUploading ? "Uploading..." : "Attach Document"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {getProductDocuments(selectedProduct.id).length === 0 ? (
                    <div className="text-center py-6 text-xs text-slate-400">
                      No documents attached yet. Click "Upload Additional Document" above.
                    </div>
                  ) : (
                    getProductDocuments(selectedProduct.id).map((doc) => (
                      <div
                        key={doc.id}
                        className="p-3 rounded-lg border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-[#FAF9F6]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
                          <div className="min-w-0">
                            <span className="font-semibold text-[#0B132B] block truncate">{doc.fileName}</span>
                            <div className="text-[10px] text-slate-500">
                              Uploaded {doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleDateString() : "Recently"}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700">
                            {getDocumentRoleLabel(doc.documentType)}
                          </span>

                          {confirmDeleteDocId === doc.id ? (
                            <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded px-2 py-1">
                              <button
                                type="button"
                                disabled={deletingDocId === doc.id}
                                onClick={() => void handleDeleteLinkedDocument(doc.id)}
                                className="font-bold text-rose-700 hover:underline cursor-pointer disabled:opacity-50"
                              >
                                {deletingDocId === doc.id ? "Removing..." : "Confirm Delete"}
                              </button>
                              <button
                                type="button"
                                disabled={deletingDocId === doc.id}
                                onClick={() => setConfirmDeleteDocId(null)}
                                className="text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDocId(doc.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                              title="Remove document and cloud file"
                              aria-label={`Remove ${doc.fileName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Tab 4: Claims History */}
            {activeDetailTab === "claims" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-xs text-slate-900">
                    Claims Filed for {selectedProduct.name}
                  </div>
                  <button
                    onClick={() => {
                      onSelectProductForClaim(selectedProduct);
                      setSelectedProduct(null);
                      onNavigate("claim-copilot");
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>New Claim Assessment</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {getProductClaims(selectedProduct.id).length === 0 ? (
                    <div className="text-center py-6 text-xs text-slate-400">
                      No claims filed for this device. Device is in good operating standing.
                    </div>
                  ) : (
                    getProductClaims(selectedProduct.id).map((claim) => (
                      <div
                        key={claim.id}
                        className="p-3 rounded-lg border border-slate-200 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">{claim.title}</span>
                          <StatusBadge status={claim.status} size="sm" />
                        </div>
                        <p className="text-slate-600 line-clamp-2">{claim.reportedProblem}</p>
                        <div className="text-[11px] text-slate-400">Reported: {claim.problemDate}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Tab 5: Service History */}
            {activeDetailTab === "service" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-xs text-slate-900">
                    Maintenance & Servicing Records
                  </div>
                  <button
                    onClick={() => setIsAddingService(true)}
                    className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Log Service Record</span>
                  </button>
                </div>

                {isAddingService && (
                  <form onSubmit={handleSaveServiceRecord} className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3 text-xs">
                    <div className="font-bold text-blue-900">Add Service Entry</div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-700 font-semibold mb-1">Service Date</label>
                        <input
                          type="date"
                          value={serviceForm.serviceDate}
                          onChange={(e) => setServiceForm({ ...serviceForm, serviceDate: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-700 font-semibold mb-1">Service Provider</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Authorized Sony Service Depot"
                          value={serviceForm.serviceProvider}
                          onChange={(e) => setServiceForm({ ...serviceForm, serviceProvider: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-700 font-semibold mb-1">Service Type</label>
                        <select
                          value={serviceForm.serviceType}
                          onChange={(e) => setServiceForm({ ...serviceForm, serviceType: e.target.value as any })}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="repair">Hardware Repair</option>
                          <option value="maintenance">Preventative Maintenance</option>
                          <option value="inspection">Diagnostic Inspection</option>
                          <option value="replacement">Device / Component Replacement</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-700 font-semibold mb-1">Cost (if out-of-pocket)</label>
                        <input
                          type="number"
                          value={serviceForm.cost}
                          onChange={(e) => setServiceForm({ ...serviceForm, cost: parseFloat(e.target.value) || 0 })}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-slate-700 font-semibold mb-1">Diagnosis & Repair Summary</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Replaced faulty power PCB board under warranty"
                          value={serviceForm.diagnosisReport}
                          onChange={(e) => setServiceForm({ ...serviceForm, diagnosisReport: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setIsAddingService(false)}
                        className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg cursor-pointer"
                      >
                        Save Service Record
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-2">
                  {getProductServices(selectedProduct.id).length === 0 ? (
                    <div className="text-center py-6 text-xs text-slate-400">
                      No service records logged yet.
                    </div>
                  ) : (
                    getProductServices(selectedProduct.id).map((s) => (
                      <div
                        key={s.id}
                        className="p-3 rounded-lg border border-slate-200 space-y-1 text-xs hover:bg-slate-50"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">{s.serviceProvider}</span>
                          <span className="font-mono text-slate-500">{s.serviceDate}</span>
                        </div>
                        <p className="text-slate-700">{s.technicianNotes}</p>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2">
                          <span className="capitalize">{s.serviceType}</span>
                          <span>·</span>
                          <span>
                            {s.coveredUnderWarranty
                              ? "Marked as covered under warranty"
                              : `Cost: ${formatCurrencyAmount(s.cost, s.currency)}`}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Modal Footer Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => handleRequestDelete(selectedProduct)}
                disabled={isDeletingProduct}
                className="px-3 py-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Product</span>
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveDetailTab("documents")}
                  className="px-3 py-2 text-xs font-semibold text-[#0B132B] bg-[#FAF9F6] hover:bg-slate-100 border border-[#D8D5CE] rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>Documents ({getProductDocuments(selectedProduct.id).length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedProduct(null)}
                  className="px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectProductForClaim(selectedProduct);
                    setSelectedProduct(null);
                    onNavigate("claim-copilot");
                  }}
                  className="px-4 py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs rounded-lg flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Initiate Claim</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EDIT PRODUCT MODAL */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Edit Product Information
                </h2>
                <div className="text-xs text-slate-500">
                  Update hardware identifiers, purchase records, and warranty coverage dates.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingProductId(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Product Name</label>
                  <input
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900 focus:outline-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Brand</label>
                  <input
                    type="text"
                    required
                    value={editForm.brand}
                    onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900 focus:outline-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Model Number</label>
                  <input
                    type="text"
                    value={editForm.model}
                    onChange={(e) => setEditForm({ ...editForm, model: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900 focus:outline-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Serial Number</label>
                  <input
                    type="text"
                    value={editForm.serialNumber}
                    onChange={(e) => setEditForm({ ...editForm, serialNumber: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={editForm.category}
                    onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Purchase Date</label>
                  <input
                    type="date"
                    value={editForm.purchaseDate}
                    onChange={(e) => setEditForm({ ...editForm, purchaseDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Retailer</label>
                  <input
                    type="text"
                    value={editForm.retailer}
                    onChange={(e) => setEditForm({ ...editForm, retailer: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-blue-600"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Purchase Price</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editForm.purchasePrice}
                    onChange={(e) => setEditForm({ ...editForm, purchasePrice: parseFloat(e.target.value) || 0 })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-blue-600"
                  />
                </div>

                <div>
                  <CurrencySelect
                    value={editForm.currency || "INR"}
                    onChange={(curr) => setEditForm({ ...editForm, currency: curr })}
                    label="Currency (ISO 4217)"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Invoice / Order ID</label>
                  <input
                    type="text"
                    value={editForm.invoiceNumber}
                    onChange={(e) => setEditForm({ ...editForm, invoiceNumber: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-blue-600"
                  />
                </div>
              </div>

              {/* Warranty section in Edit */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div>
                  <div className="font-bold text-slate-900">Warranty Dates & Policy Terms</div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Add or update verified warranty terms for this product. Leave any unknown fields blank; missing coverage or exclusions will never be invented.
                  </p>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Provider</label>
                    <input
                      type="text"
                      value={editForm.provider}
                      onChange={(e) => setEditForm({ ...editForm, provider: e.target.value })}
                      placeholder="e.g. Samsung India Electronics"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Type</label>
                    <select
                      value={editForm.warrantyType}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          warrantyType: e.target.value as WarrantyRecord["warrantyType"],
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 bg-white focus:outline-blue-600"
                    >
                      <option value="manufacturer">Manufacturer</option>
                      <option value="extended">Extended Warranty</option>
                      <option value="retailer">Retailer</option>
                      <option value="commercial">Commercial</option>
                      <option value="seller">Seller</option>
                      <option value="protection_plan">Protection Plan</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Duration (Months)</label>
                    <input
                      type="number"
                      min={0}
                      value={editForm.durationMonths || ""}
                      placeholder="e.g. 12"
                      onChange={(e) => {
                        const raw = e.target.value;
                        const nextMonths = raw === "" ? 0 : Math.max(0, parseInt(raw, 10) || 0);
                        const derivedEnd =
                          nextMonths > 0 && editForm.startDate
                            ? deriveWarrantyExpiryDate(editForm.startDate, nextMonths)
                            : editForm.endDate;
                        setEditForm({
                          ...editForm,
                          durationMonths: nextMonths,
                          endDate: derivedEnd || editForm.endDate,
                        });
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Start Date</label>
                    <input
                      type="date"
                      value={editForm.startDate}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        const derivedEnd =
                          editForm.durationMonths > 0 && nextStart
                            ? deriveWarrantyExpiryDate(nextStart, editForm.durationMonths)
                            : "";
                        setEditForm({
                          ...editForm,
                          startDate: nextStart,
                          ...(derivedEnd ? { endDate: derivedEnd } : {}),
                        });
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Expiry Date</label>
                    <input
                      type="date"
                      value={editForm.endDate}
                      onChange={(e) => setEditForm({ ...editForm, endDate: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Attached Warranty Policy Document</label>
                    <select
                      value={editForm.policyDocumentId}
                      onChange={(e) => setEditForm({ ...editForm, policyDocumentId: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 bg-white focus:outline-blue-600"
                    >
                      <option value="">None attached (manual / invoice only)</option>
                      {getProductDocuments(editingProduct.id)
                        .filter((docItem) => isPolicyDocumentType(docItem.documentType))
                        .map((docItem) => (
                          <option key={docItem.id} value={docItem.id}>
                            {docItem.fileName} ({getDocumentRoleLabel(docItem.documentType)})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Warranty Document Reference (Card / Booklet / Policy ID)
                    </label>
                    <input
                      type="text"
                      value={editForm.warrantyDocumentRef}
                      onChange={(e) => setEditForm({ ...editForm, warrantyDocumentRef: e.target.value })}
                      placeholder="e.g. Samsung Standard 1Y Booklet or policy certificate number"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-blue-600"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">Parts Coverage</label>
                    <input
                      type="text"
                      value={editForm.partsCoverage}
                      onChange={(e) => setEditForm({ ...editForm, partsCoverage: e.target.value })}
                      placeholder="Leave blank if unspecified"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-blue-600"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">Labour Coverage</label>
                    <input
                      type="text"
                      value={editForm.labourCoverage}
                      onChange={(e) => setEditForm({ ...editForm, labourCoverage: e.target.value })}
                      placeholder="Leave blank if unspecified"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-blue-600"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Exclusions (one per line; leave blank if none documented)
                    </label>
                    <textarea
                      rows={2}
                      value={editForm.exclusionsText}
                      onChange={(e) => setEditForm({ ...editForm, exclusionsText: e.target.value })}
                      placeholder="Only enter exclusions explicitly stated in the warranty document"
                      className="w-full p-2.5 rounded-lg border border-slate-300 text-slate-900 focus:outline-blue-600"
                    />
                  </div>
                </div>
              </div>

              {editError && (
                <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingProductId(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-xs rounded-lg shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSavingEdit ? "Saving Changes..." : "Save Changes"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AUTHORITATIVE DELETE PRODUCT CONFIRMATION MODAL */}
      {pendingDeleteProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-product-title"
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 border border-slate-200">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="delete-product-title" className="text-base font-bold text-slate-900">
                    Delete Product Record
                  </h2>
                  <p className="text-xs text-slate-500">Confirm permanent removal from your inventory</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isDeletingProduct && setPendingDeleteProduct(null)}
                disabled={isDeletingProduct}
                className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-40 cursor-pointer"
                aria-label="Close delete confirmation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div className="font-bold text-slate-900 text-sm">{pendingDeleteProduct.name}</div>
              <div className="text-slate-600">
                {pendingDeleteProduct.brand}
                {pendingDeleteProduct.model ? ` · ${pendingDeleteProduct.model}` : ""}
              </div>
              <div className="text-slate-500 font-mono">
                S/N: {pendingDeleteProduct.serialNumber || "Not specified"}
              </div>
            </div>

            <div className="text-xs text-slate-600 space-y-2 leading-relaxed">
              <p>
                Deleting this product removes it and its linked warranty record from your inventory.{" "}
                <strong className="text-slate-800">Claim history and service history are preserved</strong> as historical records.
              </p>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeDocsOnDelete}
                  disabled={isDeletingProduct}
                  onChange={(e) => setRemoveDocsOnDelete(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-rose-600 shrink-0 cursor-pointer"
                />
                <span className="text-xs text-slate-700">
                  Also remove uploaded document records & cloud files linked to this product (preserved by default).
                </span>
              </label>
            </div>

            {deleteError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Deletion did not complete</div>
                  <div className="mt-0.5">{deleteError}</div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setPendingDeleteProduct(null)}
                disabled={isDeletingProduct}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeletingProduct}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 rounded-xl shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                {isDeletingProduct ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deleteError ? "Retry Delete" : "Confirm Delete"}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
