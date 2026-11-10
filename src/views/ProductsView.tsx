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
} from "lucide-react";
import { StatusBadge } from "../components/StatusBadge.tsx";
import {
  deleteProduct,
  saveProduct,
  saveWarranty,
  saveDocument,
  saveServiceRecord,
  deleteProductAsync,
  saveProductAsync,
  saveWarrantyAsync,
  saveDocumentAsync,
  saveServiceRecordAsync,
  isDemoModeActive,
} from "../services/storageService.ts";
import { uploadDocumentToStorage } from "../services/storageUploadService.ts";
import { CurrencySelect } from "../components/CurrencySelect.tsx";
import { validateDocumentUploadFile, normalizeDocumentMimeType } from "../utils/documentFiles.ts";
import { formatCurrencyAmount } from "../utils/currencies.ts";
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
  onNavigate: (view: NavView) => void;
  onSelectProductForClaim: (product: ProductItem) => void;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  products,
  warranties,
  documents,
  claims = [],
  services = [],
  onNavigate,
  onSelectProductForClaim,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedProduct, setSelectedProduct] = useState<ProductItem | null>(null);
  const [activeDetailTab, setActiveDetailTab] = useState<
    "specs" | "warranty" | "documents" | "claims" | "service"
  >("specs");

  // Edit Product Modal State
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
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
    // Warranty info
    provider: "",
    startDate: "",
    endDate: "",
    partsCoverage: "",
    labourCoverage: "",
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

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

  const handleDelete = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!confirm("Are you sure you want to remove this product and all associated warranty records?")) {
      return;
    }
    setActionError(null);
    try {
      await deleteProductAsync(id);
      if (selectedProduct?.id === id) setSelectedProduct(null);
      if (editingProduct?.id === id) setEditingProduct(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete product. Please try again.");
    }
  };

  const getWarranty = (productId: string) => {
    return warranties.find((w) => w.productId === productId);
  };

  const getProductDocuments = (productId: string) => {
    return documents.filter((d) => d.productId === productId);
  };

  const getProductClaims = (productId: string) => {
    return claims.filter((c) => c.productId === productId);
  };

  const getProductServices = (productId: string) => {
    return services.filter((s) => s.productId === productId);
  };

  // Open Edit Modal
  const handleOpenEdit = (p: ProductItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const warr = getWarranty(p.id);
    setEditError(null);
    setEditingProduct(p);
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
      startDate: warr?.startDate || "",
      endDate: warr?.endDate || "",
      partsCoverage: warr?.partsCoverage || "",
      labourCoverage: warr?.labourCoverage || "",
    });
  };

  // Save Edit
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct || isSavingEdit) return;
    setIsSavingEdit(true);
    setEditError(null);

    const updatedProduct: ProductItem = {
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
      updatedAt: new Date().toISOString(),
    };

    try {
      await saveProductAsync(updatedProduct);

      // Also update warranty if exists
      const existingWarr = getWarranty(editingProduct.id);
      if (existingWarr) {
        const updatedWarr: WarrantyRecord = {
          ...existingWarr,
          provider: editForm.provider.trim(),
          startDate: editForm.startDate,
          endDate: editForm.endDate,
          partsCoverage: editForm.partsCoverage,
          labourCoverage: editForm.labourCoverage,
          updatedAt: new Date().toISOString(),
        };
        await saveWarrantyAsync(updatedWarr);
      }

      if (selectedProduct?.id === editingProduct.id) {
        setSelectedProduct(updatedProduct);
      }
      setEditingProduct(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not save changes. Please try again.");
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
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredProducts.map((p) => {
                const warr = getWarranty(p.id);
                const docs = getProductDocuments(p.id);
                const pClaims = getProductClaims(p.id);

                return (
                  <div
                    key={p.id}
                    onClick={() => {
                      setSelectedProduct(p);
                      setActiveDetailTab("specs");
                    }}
                    className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between group"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider font-mono truncate max-w-[150px]">
                          {p.category}
                        </span>
                        <StatusBadge status={p.status} size="sm" />
                      </div>

                      <h3 className="font-bold text-sm text-slate-900 line-clamp-1 group-hover:text-blue-600 transition-colors">
                        {p.name}
                      </h3>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {p.brand} {p.model}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Serial No:</span>
                          <span className="font-mono text-slate-800">{p.serialNumber}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Purchased:</span>
                          <span className="font-mono text-slate-800">{p.purchaseDate}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Retailer:</span>
                          <span className="text-slate-800 truncate max-w-[160px]">{p.retailer}</span>
                        </div>
                        {warr?.endDate ? (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Coverage End:</span>
                            <span className="font-mono font-semibold text-slate-900">{warr.endDate}</span>
                          </div>
                        ) : (
                          <div className="flex justify-between text-purple-700 font-medium">
                            <span>Status:</span>
                            <span>Pending Date Verification</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="flex items-center gap-1">
                          <FileText className="w-3.5 h-3.5" />
                          <span>{docs.length} Doc(s)</span>
                        </span>
                        {pClaims.length > 0 && (
                          <span className="flex items-center gap-1 text-blue-600 font-semibold">
                            · {pClaims.length} Claim
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={(e) => handleOpenEdit(p, e)}
                          className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
                          title="Edit product information"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProductForClaim(p);
                            onNavigate("claim-copilot");
                          }}
                          className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 transition-colors cursor-pointer"
                        >
                          Copilot
                        </button>
                        <button
                          onClick={(e) => handleDelete(p.id, e)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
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
          )}
        </>
      )}

      {/* COMPREHENSIVE PRODUCT DETAIL MODAL (Requirement 3) */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-3 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge status={selectedProduct.status} size="sm" />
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
            {activeDetailTab === "specs" && (
              <div className="space-y-4">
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
            )}

            {/* Tab 2: Warranty Terms */}
            {activeDetailTab === "warranty" && (
              <div className="space-y-4">
                {getWarranty(selectedProduct.id) ? (
                  <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 text-xs space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="font-bold text-blue-950 text-sm">
                        {getWarranty(selectedProduct.id)?.provider} Warranty
                      </div>
                      <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-blue-100 text-blue-800">
                        {getWarranty(selectedProduct.id)?.warrantyType}
                      </span>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3 text-slate-700 pt-1">
                      <div>
                        <strong>Commencement Date:</strong>{" "}
                        <span className="font-mono">{getWarranty(selectedProduct.id)?.startDate || "Pending verification"}</span>
                      </div>
                      <div>
                        <strong>Coverage Expiry Date:</strong>{" "}
                        <span className="font-mono font-bold text-slate-900">{getWarranty(selectedProduct.id)?.endDate || "Pending verification"}</span>
                      </div>
                      <div className="sm:col-span-2">
                        <strong>Parts Coverage:</strong> {getWarranty(selectedProduct.id)?.partsCoverage || "Not specified"}
                      </div>
                      <div className="sm:col-span-2">
                        <strong>Labor Coverage:</strong> {getWarranty(selectedProduct.id)?.labourCoverage || "Not specified"}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-blue-200">
                      <div className="flex items-center justify-between mb-1">
                        <div className="font-semibold text-rose-800">Key Exclusion Clauses:</div>
                        {(getWarranty(selectedProduct.id)?.exclusions?.length || 0) === 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                            NOT FOUND
                          </span>
                        )}
                      </div>
                      {(getWarranty(selectedProduct.id)?.exclusions?.length || 0) === 0 ? (
                        <p className="text-xs text-slate-500 italic">
                          No exclusions identified in the saved warranty document.
                        </p>
                      ) : (
                        <ul className="list-disc pl-4 space-y-0.5 text-slate-600 text-xs">
                          {getWarranty(selectedProduct.id)?.exclusions.map((ex, i) => (
                            <li key={i}>{ex}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No warranty record linked. Click "Edit Product" to add warranty details.
                  </div>
                )}
              </div>
            )}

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
                          <option value="receipt">Sales Receipt</option>
                          <option value="invoice">Formal Tax Invoice</option>
                          <option value="warranty_card">Warranty Card / Certificate</option>
                          <option value="service_record">Service / Repair Invoice</option>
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
                        className="p-3 rounded-lg border border-slate-200 flex items-center justify-between text-xs hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-2.5">
                          <FileText className="w-4 h-4 text-blue-600" />
                          <div>
                            <span className="font-semibold text-slate-900">{doc.fileName}</span>
                            <div className="text-[10px] text-slate-400">
                              Uploaded {doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleDateString() : "Recently"}
                            </div>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700">
                          {doc.documentType}
                        </span>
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
                onClick={() => handleDelete(selectedProduct.id)}
                className="px-3 py-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Product</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSelectedProduct(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    onSelectProductForClaim(selectedProduct);
                    setSelectedProduct(null);
                    onNavigate("claim-copilot");
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Launch Claim Copilot</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EDIT PRODUCT MODAL (Requirement 3) */}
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
                onClick={() => setEditingProduct(null)}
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
              <div className="pt-3 border-t border-slate-200">
                <div className="font-bold text-slate-900 mb-2">Warranty Dates & Protection Terms</div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Warranty Commencement Date</label>
                    <input
                      type="date"
                      value={editForm.startDate}
                      onChange={(e) => setEditForm({ ...editForm, startDate: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-blue-600"
                    />
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      Only matches purchase date if supported by warranty policy terms.
                    </div>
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
                  onClick={() => setEditingProduct(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-xs rounded-lg shadow-sm cursor-pointer"
                >
                  {isSavingEdit ? "Saving Changes..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
