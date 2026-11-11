/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  DocumentExtractionResult,
  DocumentType,
  ExtractedWarrantyInfo,
  FieldProvenanceEntry,
  FieldSourceOrigin,
  ProductItem,
  UploadedDocument,
  WarrantyRecord,
} from "../types/warranty.ts";
import {
  isPolicyDocumentType,
  isProofOfPurchaseType,
  isServiceDocumentType,
  normalizeDocumentType,
  resolveEffectiveDocumentType,
} from "./documentClassification.ts";

export type EditableWarrantyType =
  | "manufacturer"
  | "extended"
  | "retailer"
  | "commercial";

export interface ExtractedWarrantyDraft {
  provider: string;
  type: EditableWarrantyType;
  duration_months: number;
  start_date: string;
  end_date: string;
  parts_coverage: string;
  labour_coverage: string;
  special_coverage: string;
  exclusions: string[];
  conditions: string[];
  claim_procedure: string;
  required_documents: string[];
}

export const EMPTY_WARRANTY_DRAFT: ExtractedWarrantyDraft = {
  provider: "",
  type: "manufacturer",
  duration_months: 0,
  start_date: "",
  end_date: "",
  parts_coverage: "",
  labour_coverage: "",
  special_coverage: "",
  exclusions: [],
  conditions: [],
  claim_procedure: "",
  required_documents: [],
};

export function sourceOriginForDocumentType(docType?: DocumentType | string | null): FieldSourceOrigin {
  const normalized = normalizeDocumentType(docType);
  if (normalized === "invoice") return "extracted_invoice";
  if (normalized === "receipt") return "extracted_receipt";
  if (isPolicyDocumentType(normalized)) return "extracted_warranty_document";
  if (isServiceDocumentType(normalized)) return "extracted_service_record";
  return "manual_entry";
}

/**
 * Returns true only when actual warranty details are present in the Gemini
 * extraction output (never from guessing or generic defaults).
 */
export function hasExtractedWarrantyInfo(warranty?: ExtractedWarrantyInfo | null): boolean {
  if (!warranty) return false;
  const contacts = warranty.service_contacts || {};
  const hasContact = Boolean(
    contacts.phone?.trim() ||
      contacts.email?.trim() ||
      contacts.portal_url?.trim() ||
      contacts.physical_address?.trim()
  );
  return Boolean(
    warranty.provider?.trim() ||
      (warranty.type && warranty.type !== "none") ||
      Number(warranty.duration_months) > 0 ||
      warranty.start_date?.trim() ||
      warranty.end_date?.trim() ||
      warranty.parts_coverage?.trim() ||
      warranty.labour_coverage?.trim() ||
      warranty.special_coverage?.trim() ||
      (Array.isArray(warranty.exclusions) && warranty.exclusions.length > 0) ||
      (Array.isArray(warranty.conditions) && warranty.conditions.length > 0) ||
      warranty.claim_procedure?.trim() ||
      (Array.isArray(warranty.required_documents) && warranty.required_documents.length > 0) ||
      hasContact
  );
}

/**
 * Returns true if a user-reviewed draft contains actual warranty terms to persist.
 */
export function hasEditableWarrantyDetails(draft: ExtractedWarrantyDraft): boolean {
  return Boolean(
    draft.provider.trim() ||
      Number(draft.duration_months) > 0 ||
      draft.start_date.trim() ||
      draft.end_date.trim() ||
      draft.parts_coverage.trim() ||
      draft.labour_coverage.trim() ||
      draft.special_coverage.trim() ||
      draft.exclusions.length > 0 ||
      draft.conditions.length > 0 ||
      draft.claim_procedure.trim() ||
      draft.required_documents.length > 0
  );
}

/**
 * Determines whether a linked warranty record is backed by a verified policy
 * document (warranty card, booklet, extended contract, or verified policy excerpt),
 * safely handling legacy records whose policyDocumentId referenced an invoice.
 */
export function isWarrantyPolicyVerified(
  warranty?: WarrantyRecord | null,
  productDocs?: UploadedDocument[]
): boolean {
  if (!warranty) return false;
  const docs = Array.isArray(productDocs) ? productDocs : [];
  const hasPolicyDocRecord = docs.some((d) =>
    isPolicyDocumentType(resolveEffectiveDocumentType(d, warranty))
  );

  if (hasPolicyDocRecord) return true;

  if (
    warranty.verificationStatus === "manual_unverified" ||
    warranty.verificationStatus === "extracted_from_invoice" ||
    isProofOfPurchaseType(warranty.sourceDocumentType) ||
    warranty.hasPolicyDocument === false
  ) {
    return false;
  }

  if (docs.length > 0) {
    const linkedDoc = warranty.policyDocumentId
      ? docs.find((d) => d.id === warranty.policyDocumentId)
      : undefined;
    const refDoc = warranty.warrantyDocumentRef
      ? docs.find(
          (d) =>
            d.fileName.trim().toLowerCase() === warranty.warrantyDocumentRef!.trim().toLowerCase()
        )
      : undefined;
    if (
      (linkedDoc && isProofOfPurchaseType(resolveEffectiveDocumentType(linkedDoc, warranty))) ||
      (refDoc && isProofOfPurchaseType(resolveEffectiveDocumentType(refDoc, warranty)))
    ) {
      return false;
    }
    return Boolean(
      warranty.hasPolicyDocument === true ||
        (warranty.verificationStatus === "verified_policy" &&
          Boolean(warranty.policyTermsExcerpt?.trim() || warranty.policyDocumentId))
    );
  }

  return Boolean(
    warranty.hasPolicyDocument === true ||
      (warranty.verificationStatus === "verified_policy" &&
        Boolean(warranty.policyTermsExcerpt?.trim() || warranty.policyDocumentId))
  );
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  return 31;
}

export function deriveWarrantyExpiryDate(startDate: string, durationMonths: number): string {
  if (!startDate || !startDate.trim() || !durationMonths || durationMonths <= 0) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate.trim());
  if (!match) return "";
  const startY = Number(match[1]);
  const startM = Number(match[2]);
  const startD = Number(match[3]);

  if (startM < 1 || startM > 12 || startD < 1 || startD > 31) return "";

  const totalMonths = (startY * 12 + (startM - 1)) + Math.floor(durationMonths);
  const targetY = Math.floor(totalMonths / 12);
  const targetM = (totalMonths % 12) + 1;
  const startMonthMaxDays = getDaysInMonth(startY, startM);
  const targetMonthMaxDays = getDaysInMonth(targetY, targetM);

  const isStartLastDay = startD >= startMonthMaxDays;

  if (isStartLastDay) {
    // If warranty started on month-end, it ends on the target month-end
    const endD = targetMonthMaxDays;
    return `${targetY}-${String(targetM).padStart(2, "0")}-${String(endD).padStart(2, "0")}`;
  }

  // Inclusive convention: coverage ends 1 day before the anniversary day
  if (startD === 1) {
    // 1 day before the 1st of target month = last day of previous month
    const prevTotalMonths = totalMonths - 1;
    const prevY = Math.floor(prevTotalMonths / 12);
    const prevM = (prevTotalMonths % 12) + 1;
    const prevMaxDays = getDaysInMonth(prevY, prevM);
    return `${prevY}-${String(prevM).padStart(2, "0")}-${String(prevMaxDays).padStart(2, "0")}`;
  }

  // Clamped target day minus 1
  const clampedD = Math.min(startD, targetMonthMaxDays);
  const endD = clampedD - 1;
  return `${targetY}-${String(targetM).padStart(2, "0")}-${String(endD).padStart(2, "0")}`;
}

export interface EffectiveWarrantyResolution {
  startDate: string;
  endDate: string;
  durationMonths: number;
  provider: string;
  dateValid: boolean;
  isDerived: boolean;
  source: "warranty_record" | "warranty_snapshot" | "extracted_document" | "manual_entry" | "product_purchase_date" | "none";
}

/**
 * Resolves effective warranty dates across linked WarrantyRecord, saved snapshot,
 * explicitly extracted invoice fields, linked document evidence, and product purchaseDate.
 * Derives inclusive expiry only when valid start date and duration exist.
 */
export function resolveEffectiveWarrantyDates(context: {
  warranty?: WarrantyRecord | null;
  warrantySnapshot?: WarrantyRecord | null;
  product?: ProductItem | null;
  supportingDocumentRecords?: Array<{
    id?: string;
    fileName?: string;
    documentType?: DocumentType | string;
    extractionResult?: DocumentExtractionResult;
    extractedWarrantyExcerpt?: string;
  }> | null;
  documents?: UploadedDocument[] | null;
}): EffectiveWarrantyResolution {
  const { warranty, warrantySnapshot, product, supportingDocumentRecords, documents } = context;

  let startDate = "";
  let endDate = "";
  let durationMonths = 0;
  let provider = "";
  let source: EffectiveWarrantyResolution["source"] = "none";

  // 1. Resolve from linked WarrantyRecord first
  if (warranty) {
    if (warranty.startDate?.trim()) startDate = warranty.startDate.trim();
    if (warranty.endDate?.trim()) endDate = warranty.endDate.trim();
    if (Number(warranty.durationMonths) > 0) durationMonths = Number(warranty.durationMonths);
    if (warranty.provider?.trim()) provider = warranty.provider.trim();
    if (startDate || endDate || durationMonths) {
      source =
        warranty.verificationStatus === "manual_unverified" || warranty.entrySource === "manual"
          ? "manual_entry"
          : "warranty_record";
    }
  }

  // 2. Fall back to saved warranty snapshot
  if ((!startDate || !endDate || !durationMonths) && warrantySnapshot) {
    if (!startDate && warrantySnapshot.startDate?.trim()) startDate = warrantySnapshot.startDate.trim();
    if (!endDate && warrantySnapshot.endDate?.trim()) endDate = warrantySnapshot.endDate.trim();
    if (!durationMonths && Number(warrantySnapshot.durationMonths) > 0) {
      durationMonths = Number(warrantySnapshot.durationMonths);
    }
    if (!provider && warrantySnapshot.provider?.trim()) provider = warrantySnapshot.provider.trim();
    if (source === "none" && (startDate || endDate || durationMonths)) {
      source = "warranty_snapshot";
    }
  }

  // 3. Check explicitly extracted invoice warranty fields and linked document evidence
  const candidateDocs = [
    ...(Array.isArray(supportingDocumentRecords) ? supportingDocumentRecords : []),
    ...(Array.isArray(documents) ? documents : []),
  ];

  for (const doc of candidateDocs) {
    const ext = doc.extractionResult;
    if (ext?.warranty) {
      const w = ext.warranty;
      if (!startDate && w.start_date?.trim()) startDate = w.start_date.trim();
      if (!endDate && w.end_date?.trim()) endDate = w.end_date.trim();
      if (!durationMonths && Number(w.duration_months) > 0) durationMonths = Number(w.duration_months);
      if (!provider && w.provider?.trim()) provider = w.provider.trim();
    }
    if (!startDate && ext?.purchase?.purchase_date?.trim()) {
      startDate = ext.purchase.purchase_date.trim();
    }
    const excerpt =
      "extractedWarrantyExcerpt" in doc
        ? (doc as { extractedWarrantyExcerpt?: string }).extractedWarrantyExcerpt
        : undefined;
    if (excerpt) {
      const startMatch = /Start Date:\s*(\d{4}-\d{2}-\d{2})/i.exec(excerpt);
      if (!startDate && startMatch) startDate = startMatch[1];
      const endMatch = /Expiry Date:\s*(\d{4}-\d{2}-\d{2})/i.exec(excerpt);
      if (!endDate && endMatch) endDate = endMatch[1];
      const durMatch = /Duration:\s*(\d+)\s*months?/i.exec(excerpt);
      if (!durationMonths && durMatch) durationMonths = Number(durMatch[1]);
      const provMatch = /Provider:\s*([^|]+)/i.exec(excerpt);
      if (!provider && provMatch) provider = provMatch[1].trim();
    }
    if (source === "none" && (startDate || endDate || durationMonths)) {
      source = "extracted_document";
    }
  }

  // 4. Fall back to product purchaseDate and brand
  if (!startDate && product?.purchaseDate?.trim()) {
    startDate = product.purchaseDate.trim();
    if (source === "none") source = "product_purchase_date";
  }
  if (!provider && product?.brand?.trim()) {
    provider = product.brand.trim();
  }

  // If duration is still missing but we have an invoice document or product with default 12-mo
  if (!durationMonths && (source === "extracted_document" || (warranty && warranty.verificationStatus === "extracted_from_invoice"))) {
    durationMonths = 12;
  }

  // 5. Derive expiry only when a valid start date and duration exist
  let isDerived = false;
  if (startDate && durationMonths > 0) {
    const derived = deriveWarrantyExpiryDate(startDate, durationMonths);
    if (derived) {
      if (!endDate || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        endDate = derived;
        isDerived = true;
      }
    }
  }

  // Validate end date
  const endMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(endDate);
  let dateValid = false;
  if (endMatch) {
    const y = Number(endMatch[1]);
    const m = Number(endMatch[2]);
    const d = Number(endMatch[3]);
    dateValid = m >= 1 && m <= 12 && d >= 1 && d <= getDaysInMonth(y, m);
  }

  return {
    startDate,
    endDate,
    durationMonths,
    provider: provider || product?.brand || "Manufacturer",
    dateValid,
    isDerived,
    source,
  };
}

/**
 * Resolves an effective WarrantyRecord, enriching missing fields from snapshots,
 * extracted documents, or product purchase dates.
 */
export function resolveEffectiveWarranty(
  product?: ProductItem | null,
  explicitWarranty?: WarrantyRecord | null,
  allWarranties?: WarrantyRecord[] | null,
  linkedDocs?: UploadedDocument[] | null,
  warrantySnapshot?: WarrantyRecord | null
): WarrantyRecord | undefined {
  const warrantiesList = Array.isArray(allWarranties) ? allWarranties : [];
  const liveWarranty =
    explicitWarranty ||
    (product?.warrantyId ? warrantiesList.find((w) => w.id === product.warrantyId) : undefined) ||
    (product?.id ? warrantiesList.find((w) => w.productId === product.id) : undefined);

  const res = resolveEffectiveWarrantyDates({
    warranty: liveWarranty,
    warrantySnapshot,
    product,
    documents: linkedDocs,
  });

  if (!liveWarranty && !warrantySnapshot && !res.startDate && !res.endDate && !res.durationMonths) {
    return undefined;
  }

  const base = liveWarranty || warrantySnapshot;
  if (base) {
    return {
      ...base,
      provider: base.provider?.trim() || res.provider,
      startDate: base.startDate?.trim() || res.startDate,
      endDate: base.endDate?.trim() || res.endDate,
      durationMonths: base.durationMonths || res.durationMonths,
    };
  }

  if (product) {
    return {
      id: product.warrantyId || `warr_auto_${product.id}`,
      productId: product.id,
      userId: product.userId,
      provider: res.provider,
      warrantyType: "manufacturer",
      durationMonths: res.durationMonths || 12,
      startDate: res.startDate,
      endDate: res.endDate,
      partsCoverage: "Parts covered subject to manufacturer policy terms",
      labourCoverage: "Labour covered subject to manufacturer policy terms",
      exclusions: [],
      conditions: [],
      claimProcedure: "Contact provider support or authorised service centre",
      requiredDocuments: ["Proof of purchase (invoice/receipt)"],
      serviceContacts: {},
      verificationStatus: "extracted_from_invoice",
      hasPolicyDocument: false,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };
  }

  return undefined;
}

/**
 * Maps snake_case extracted Gemini warranty info into an editable draft.
 * Works for ANY document type (including invoices with explicit warranty text)
 * while returning empty defaults when the document contains no warranty info.
 */
export function mapExtractedWarrantyToDraft(
  extraction: DocumentExtractionResult
): ExtractedWarrantyDraft {
  const w = extraction.warranty;
  if (!w || !hasExtractedWarrantyInfo(w)) {
    return { ...EMPTY_WARRANTY_DRAFT, exclusions: [], conditions: [], required_documents: [] };
  }

  const durationMonths = Number(w.duration_months) > 0 ? Number(w.duration_months) : 0;
  const startDate = w.start_date?.trim() || "";
  let endDate = w.end_date?.trim() || "";

  // Only compute expiry from explicit warranty start date + explicit duration (never from purchase date).
  if (!endDate && startDate && durationMonths > 0) {
    endDate = deriveWarrantyExpiryDate(startDate, durationMonths);
  }

  const normalizedType: EditableWarrantyType =
    w.type === "extended" || w.type === "retailer" || w.type === "commercial"
      ? w.type
      : "manufacturer";

  return {
    provider: w.provider?.trim() || "",
    type: normalizedType,
    duration_months: durationMonths,
    start_date: startDate,
    end_date: endDate,
    parts_coverage: w.parts_coverage?.trim() || "",
    labour_coverage: w.labour_coverage?.trim() || "",
    special_coverage: w.special_coverage?.trim() || "",
    exclusions: Array.isArray(w.exclusions) ? w.exclusions.filter((s) => Boolean(s?.trim())) : [],
    conditions: Array.isArray(w.conditions) ? w.conditions.filter((s) => Boolean(s?.trim())) : [],
    claim_procedure: w.claim_procedure?.trim() || "",
    required_documents: Array.isArray(w.required_documents)
      ? w.required_documents.filter((s) => Boolean(s?.trim()))
      : [],
  };
}

/**
 * Extracts a clean policy terms excerpt ONLY from genuine warranty documents
 * (warranty_card, warranty_booklet, extended_contract). Never fabricates or
 * attributes purchase invoices as warranty handbooks.
 */
export function buildPolicyTermsExcerpt(
  extraction?: DocumentExtractionResult | null,
  draft?: ExtractedWarrantyDraft
): string | undefined {
  if (!extraction || !isPolicyDocumentType(extraction.document_type)) {
    return undefined;
  }

  const quotes = (extraction.evidence || [])
    .filter((ev) => {
      const f = String(ev.field || "").toLowerCase();
      return /warr|policy|cover|exclus|condit|claim|service|support|period|duration|valid|expir|requir/.test(f);
    })
    .map((ev) => ev.source_quote.trim())
    .filter(Boolean);

  const structuredParts = draft
    ? [
        draft.parts_coverage ? `Parts Coverage: ${draft.parts_coverage}` : "",
        draft.labour_coverage ? `Labour Coverage: ${draft.labour_coverage}` : "",
        draft.special_coverage ? `Special Coverage: ${draft.special_coverage}` : "",
        draft.conditions.length > 0 ? `Conditions: ${draft.conditions.join("; ")}` : "",
        draft.exclusions.length > 0 ? `Exclusions: ${draft.exclusions.join("; ")}` : "",
        draft.claim_procedure ? `Claim Procedure: ${draft.claim_procedure}` : "",
        draft.required_documents.length > 0
          ? `Required Documents: ${draft.required_documents.join(", ")}`
          : "",
      ].filter(Boolean)
    : [];

  const combined = Array.from(new Set([...quotes, ...structuredParts])).join(" | ").trim();
  return combined || undefined;
}

function normalizeArrayForCompare(arr?: string[] | null): string {
  return (arr || []).map((s) => s.trim().toLowerCase()).filter(Boolean).join("|");
}

function buildFieldEntry(params: {
  source: FieldSourceOrigin;
  isVerifiedDoc: boolean;
  documentId?: string;
  documentName?: string;
  documentType?: DocumentType;
  updatedAt: string;
}): FieldProvenanceEntry {
  return {
    source: params.source,
    verificationStatus: params.isVerifiedDoc ? "document_verified" : "user_unverified",
    ...(params.documentId ? { documentId: params.documentId } : {}),
    ...(params.documentName ? { documentName: params.documentName } : {}),
    ...(params.documentType ? { documentType: params.documentType } : {}),
    updatedAt: params.updatedAt,
  };
}

/**
 * Builds per-field provenance comparing final verified values against raw extracted
 * output so user edits remain marked unverified while untouched extracted fields stay grounded.
 */
export function buildProductProvenance(params: {
  finalValues: {
    name: string;
    brand: string;
    model: string;
    serialNumber: string;
    category: string;
    purchaseDate: string;
    retailer: string;
    purchasePrice: number;
    currency: string;
    invoiceNumber: string;
  };
  extraction?: DocumentExtractionResult | null;
  documentId?: string;
  documentName?: string;
  documentType?: DocumentType;
}): { entrySource: "manual" | "document_scan" | "mixed"; fieldProvenance: Record<string, FieldProvenanceEntry> } {
  const { finalValues, extraction, documentId, documentName, documentType } = params;
  const nowIso = new Date().toISOString();
  const docType = extraction ? normalizeDocumentType(extraction.document_type) : documentType;
  const docSource = extraction && docType ? sourceOriginForDocumentType(docType) : "manual_entry";

  const extractedMap: Record<string, string | number> = extraction
    ? {
        name: extraction.product?.name || "",
        brand: extraction.product?.brand || "",
        model: extraction.product?.model || "",
        serialNumber: extraction.product?.serial_number || "",
        category: extraction.product?.category || "",
        purchaseDate: extraction.purchase?.purchase_date || "",
        retailer: extraction.purchase?.retailer_name || "",
        purchasePrice: typeof extraction.purchase?.price === "number" ? extraction.purchase.price : 0,
        currency: extraction.purchase?.currency || "",
        invoiceNumber: extraction.purchase?.invoice_number || "",
      }
    : {};

  const provenance: Record<string, FieldProvenanceEntry> = {};
  let hasExtracted = false;
  let hasManualOrEdited = false;

  (Object.keys(finalValues) as Array<keyof typeof finalValues>).forEach((key) => {
    const finalVal = finalValues[key];
    const isEmpty =
      finalVal === "" ||
      finalVal === 0 ||
      finalVal === "PENDING-SERIAL" ||
      finalVal === "PENDING-VERIFICATION";
    if (isEmpty) return;

    const extVal = extractedMap[key];
    const matchesExtracted =
      extraction &&
      extVal !== undefined &&
      extVal !== "" &&
      extVal !== 0 &&
      String(finalVal).trim().toLowerCase() === String(extVal).trim().toLowerCase();

    if (matchesExtracted) {
      hasExtracted = true;
      provenance[key] = buildFieldEntry({
        source: docSource,
        isVerifiedDoc: true,
        documentId,
        documentName,
        documentType: docType,
        updatedAt: nowIso,
      });
    } else {
      hasManualOrEdited = true;
      provenance[key] = buildFieldEntry({
        source: extraction ? "edited_by_user" : "manual_entry",
        isVerifiedDoc: false,
        updatedAt: nowIso,
      });
    }
  });

  const entrySource =
    hasExtracted && hasManualOrEdited
      ? "mixed"
      : hasExtracted
      ? "document_scan"
      : "manual";

  return { entrySource, fieldProvenance: provenance };
}

export function buildWarrantyProvenance(params: {
  draft: ExtractedWarrantyDraft;
  extraction?: DocumentExtractionResult | null;
  documentId?: string;
  documentName?: string;
  documentType?: DocumentType;
}): {
  entrySource: "manual" | "document_scan" | "mixed";
  fieldProvenance: Record<string, FieldProvenanceEntry>;
} {
  const { draft, extraction, documentId, documentName, documentType } = params;
  const nowIso = new Date().toISOString();
  const docType = extraction ? normalizeDocumentType(extraction.document_type) : documentType;
  const extractedDraft = extraction ? mapExtractedWarrantyToDraft(extraction) : null;
  const docSource = extraction && docType ? sourceOriginForDocumentType(docType) : "manual_entry";

  const scalarChecks: Array<[string, string | number, string | number]> = [
    ["provider", draft.provider.trim(), extractedDraft?.provider.trim() || ""],
    ["warrantyType", draft.type, extractedDraft?.type || ""],
    ["durationMonths", Number(draft.duration_months) || 0, Number(extractedDraft?.duration_months) || 0],
    ["startDate", draft.start_date.trim(), extractedDraft?.start_date.trim() || ""],
    ["endDate", draft.end_date.trim(), extractedDraft?.end_date.trim() || ""],
    ["partsCoverage", draft.parts_coverage.trim(), extractedDraft?.parts_coverage.trim() || ""],
    ["labourCoverage", draft.labour_coverage.trim(), extractedDraft?.labour_coverage.trim() || ""],
    ["specialCoverage", draft.special_coverage.trim(), extractedDraft?.special_coverage.trim() || ""],
    ["claimProcedure", draft.claim_procedure.trim(), extractedDraft?.claim_procedure.trim() || ""],
  ];

  const provenance: Record<string, FieldProvenanceEntry> = {};
  let hasExtracted = false;
  let hasManualOrEdited = false;

  for (const [key, finalVal, extVal] of scalarChecks) {
    if (!finalVal || finalVal === 0) continue;
    const matched =
      Boolean(extractedDraft) &&
      Boolean(extVal) &&
      String(finalVal).trim().toLowerCase() === String(extVal).trim().toLowerCase();

    if (matched) {
      hasExtracted = true;
      provenance[key] = buildFieldEntry({
        source: docSource,
        isVerifiedDoc: true,
        documentId,
        documentName,
        documentType: docType,
        updatedAt: nowIso,
      });
    } else {
      hasManualOrEdited = true;
      provenance[key] = buildFieldEntry({
        source: extractedDraft ? "edited_by_user" : "manual_entry",
        isVerifiedDoc: false,
        updatedAt: nowIso,
      });
    }
  }

  const listChecks: Array<[string, string[], string[]]> = [
    ["exclusions", draft.exclusions, extractedDraft?.exclusions || []],
    ["conditions", draft.conditions, extractedDraft?.conditions || []],
    ["requiredDocuments", draft.required_documents, extractedDraft?.required_documents || []],
  ];

  for (const [key, finalArr, extArr] of listChecks) {
    if (!finalArr.length) continue;
    const matched =
      Boolean(extractedDraft) &&
      extArr.length > 0 &&
      normalizeArrayForCompare(finalArr) === normalizeArrayForCompare(extArr);
    if (matched) {
      hasExtracted = true;
      provenance[key] = buildFieldEntry({
        source: docSource,
        isVerifiedDoc: true,
        documentId,
        documentName,
        documentType: docType,
        updatedAt: nowIso,
      });
    } else {
      hasManualOrEdited = true;
      provenance[key] = buildFieldEntry({
        source: extractedDraft ? "edited_by_user" : "manual_entry",
        isVerifiedDoc: false,
        updatedAt: nowIso,
      });
    }
  }

  const entrySource =
    hasExtracted && hasManualOrEdited
      ? "mixed"
      : hasExtracted
      ? "document_scan"
      : "manual";

  return { entrySource, fieldProvenance: provenance };
}

/**
 * Converts a verified snake_case extraction warranty draft into a camelCase
 * Firestore-compatible WarrantyRecord linked to productId and source document
 * without ever labeling an invoice as a warranty policy document.
 */
export function buildWarrantyRecordFromExtraction(params: {
  warrantyId: string;
  productId: string;
  userId: string;
  draft: ExtractedWarrantyDraft;
  extraction?: DocumentExtractionResult | null;
  documentId?: string;
  documentFileName?: string;
  documentType?: DocumentType;
}): WarrantyRecord {
  const {
    warrantyId,
    productId,
    userId,
    draft,
    extraction,
    documentId,
    documentFileName,
    documentType,
  } = params;

  const rawContacts = extraction?.warranty?.service_contacts;
  const serviceContacts = rawContacts
    ? {
        ...(rawContacts.phone ? { phone: rawContacts.phone } : {}),
        ...(rawContacts.email ? { email: rawContacts.email } : {}),
        ...(rawContacts.portal_url ? { portalUrl: rawContacts.portal_url } : {}),
        ...(rawContacts.physical_address ? { address: rawContacts.physical_address } : {}),
      }
    : {};

  const nowIso = new Date().toISOString();
  const effectiveDocType = extraction
    ? normalizeDocumentType(extraction.document_type)
    : documentType
    ? normalizeDocumentType(documentType)
    : undefined;
  const isPolicyDoc = isPolicyDocumentType(effectiveDocType);
  const isPurchaseDoc = isProofOfPurchaseType(effectiveDocType);
  const policyExcerpt = buildPolicyTermsExcerpt(extraction, draft);

  const { entrySource, fieldProvenance } = buildWarrantyProvenance({
    draft,
    extraction,
    documentId,
    documentName: documentFileName,
    documentType: effectiveDocType,
  });

  const verificationStatus: WarrantyRecord["verificationStatus"] =
    isPolicyDoc && entrySource !== "manual"
      ? "verified_policy"
      : isPurchaseDoc && entrySource !== "manual"
      ? "extracted_from_invoice"
      : "manual_unverified";

  return {
    id: warrantyId,
    productId,
    userId,
    provider: draft.provider.trim(),
    warrantyType: draft.type,
    durationMonths: Math.max(0, Number(draft.duration_months) || 0),
    startDate: draft.start_date.trim(),
    endDate: draft.end_date.trim(),
    ...(draft.start_date.trim() ? { commencementBasis: "custom" as const } : {}),
    partsCoverage: draft.parts_coverage.trim(),
    labourCoverage: draft.labour_coverage.trim(),
    ...(draft.special_coverage.trim() ? { specialCoverage: draft.special_coverage.trim() } : {}),
    exclusions: draft.exclusions.map((s) => s.trim()).filter(Boolean),
    conditions: draft.conditions.map((s) => s.trim()).filter(Boolean),
    claimProcedure: draft.claim_procedure.trim(),
    requiredDocuments: draft.required_documents.map((s) => s.trim()).filter(Boolean),
    serviceContacts,
    ...(policyExcerpt ? { policyTermsExcerpt: policyExcerpt } : {}),
    // Never set policyDocumentId or warrantyDocumentRef to a purchase invoice or receipt
    ...(isPolicyDoc && documentId ? { policyDocumentId: documentId } : {}),
    ...(isPolicyDoc && documentFileName ? { warrantyDocumentRef: documentFileName } : {}),
    ...(documentId ? { sourceDocumentId: documentId } : {}),
    ...(documentFileName ? { sourceDocumentName: documentFileName } : {}),
    ...(effectiveDocType ? { sourceDocumentType: effectiveDocType } : {}),
    hasPolicyDocument: isPolicyDoc,
    verificationStatus,
    entrySource,
    fieldProvenance,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

const PLACEHOLDER_SERIALS = new Set([
  "pending-serial",
  "pending-verification",
  "n/a",
  "na",
  "none",
  "unknown",
]);

/**
 * Finds an existing registered product matching strong real identifiers (non-placeholder
 * serial number + brand, or brand + model + invoice number) so repeat scans update
 * the existing record instead of creating duplicate products/warranties.
 */
export function findMatchingExistingProduct(
  existingProducts: ProductItem[],
  candidate: {
    serialNumber?: string;
    brand?: string;
    model?: string;
    invoiceNumber?: string;
    name?: string;
    purchaseDate?: string;
    retailer?: string;
  }
): ProductItem | undefined {
  const cleanSerial = String(candidate.serialNumber || "").trim().toLowerCase();
  const cleanBrand = String(candidate.brand || "").trim().toLowerCase();
  const cleanModel = String(candidate.model || "").trim().toLowerCase();
  const cleanInvoice = String(candidate.invoiceNumber || "").trim().toLowerCase();

  if (cleanSerial.length >= 4 && !PLACEHOLDER_SERIALS.has(cleanSerial)) {
    const bySerial = existingProducts.find((p) => {
      const pSerial = String(p.serialNumber || "").trim().toLowerCase();
      if (!pSerial || PLACEHOLDER_SERIALS.has(pSerial)) return false;
      if (pSerial !== cleanSerial) return false;
      if (cleanBrand && p.brand) {
        return p.brand.trim().toLowerCase() === cleanBrand;
      }
      return true;
    });
    if (bySerial) return bySerial;
  }

  if (cleanInvoice.length >= 3 && cleanBrand) {
    const byInvoice = existingProducts.find((p) => {
      const pInv = String(p.invoiceNumber || "").trim().toLowerCase();
      const pBrand = String(p.brand || "").trim().toLowerCase();
      if (!pInv || pInv !== cleanInvoice || pBrand !== cleanBrand) return false;
      if (cleanModel && p.model) {
        return p.model.trim().toLowerCase() === cleanModel;
      }
      return true;
    });
    if (byInvoice) return byInvoice;
  }

  // Multi-attribute conservative matching when serial and invoice are absent
  const cleanName = String(candidate.name || "").trim().toLowerCase();
  const cleanDate = String(candidate.purchaseDate || "").trim().toLowerCase();
  const cleanRetailer = String(candidate.retailer || "").trim().toLowerCase();

  if (cleanBrand && cleanBrand.length >= 2) {
    const brandMatches = existingProducts.filter((p) => {
      const pBrand = String(p.brand || "").trim().toLowerCase();
      return (
        pBrand === cleanBrand ||
        (pBrand.length > 3 && cleanBrand.includes(pBrand)) ||
        (cleanBrand.length > 3 && pBrand.includes(cleanBrand))
      );
    });

    if (brandMatches.length > 0) {
      if (cleanModel && cleanModel.length >= 2 && cleanDate) {
        const byModelAndDate = brandMatches.find((p) => {
          const pModel = String(p.model || "").trim().toLowerCase();
          const pDate = String(p.purchaseDate || "").trim().toLowerCase();
          return pModel === cleanModel && pDate === cleanDate;
        });
        if (byModelAndDate) return byModelAndDate;
      }

      if (cleanModel && cleanModel.length >= 2 && cleanRetailer && cleanRetailer.length >= 3) {
        const byModelAndRetailer = brandMatches.find((p) => {
          const pModel = String(p.model || "").trim().toLowerCase();
          const pRet = String(p.retailer || "").trim().toLowerCase();
          return (
            pModel === cleanModel &&
            (pRet === cleanRetailer || pRet.includes(cleanRetailer) || cleanRetailer.includes(pRet))
          );
        });
        if (byModelAndRetailer) return byModelAndRetailer;
      }

      if (cleanName && cleanName.length >= 4 && cleanDate) {
        const byNameAndDate = brandMatches.find((p) => {
          const pName = String(p.name || "").trim().toLowerCase();
          const pDate = String(p.purchaseDate || "").trim().toLowerCase();
          return (
            pDate === cleanDate &&
            (pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName))
          );
        });
        if (byNameAndDate) return byNameAndDate;
      }

      if (cleanModel && cleanModel.length >= 3 && cleanName && cleanName.length >= 4) {
        const byModelAndName = brandMatches.find((p) => {
          const pModel = String(p.model || "").trim().toLowerCase();
          const pName = String(p.name || "").trim().toLowerCase();
          return (
            pModel === cleanModel &&
            (pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName))
          );
        });
        if (byModelAndName) return byModelAndName;
      }
    }
  }

  return undefined;
}

function shouldKeepExistingValue(
  existingVal: unknown,
  existingProv: FieldProvenanceEntry | undefined,
  incomingVal: unknown,
  incomingProv: FieldProvenanceEntry | undefined,
  isPlaceholderFn?: (v: unknown) => boolean
): boolean {
  const incomingMissing =
    incomingVal === undefined ||
    incomingVal === null ||
    incomingVal === "" ||
    incomingVal === 0 ||
    (Array.isArray(incomingVal) && incomingVal.length === 0) ||
    Boolean(isPlaceholderFn?.(incomingVal));
  if (incomingMissing) return true;

  const existingMissing =
    existingVal === undefined ||
    existingVal === null ||
    existingVal === "" ||
    existingVal === 0 ||
    (Array.isArray(existingVal) && existingVal.length === 0) ||
    Boolean(isPlaceholderFn?.(existingVal));
  if (existingMissing) return false;

  // Never let a weaker/unverified or non-policy scan overwrite document-verified values
  if (existingProv?.verificationStatus === "document_verified") {
    if (!incomingProv || incomingProv.verificationStatus !== "document_verified") {
      return true;
    }
    // Policy doc updates policy fields cleanly without wiping invoice purchase info, and vice versa
    if (
      isPolicyDocumentType(existingProv.documentType) &&
      !isPolicyDocumentType(incomingProv.documentType)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Safely merges a repeat scan or newly scanned document (e.g. a warranty card scanned
 * after an invoice) onto an existing ProductItem and optional WarrantyRecord without
 * creating duplicate warranties or overwriting verified data with empty/unsupported fields.
 */
export function mergeScanIntoExistingProductAndWarranty(params: {
  existingProduct: ProductItem;
  existingWarranty?: WarrantyRecord;
  incomingProduct: ProductItem;
  incomingWarranty: WarrantyRecord | null;
  incomingDocument?: UploadedDocument;
}): {
  mergedProduct: ProductItem;
  mergedWarranty: WarrantyRecord | null;
} {
  const { existingProduct, existingWarranty, incomingProduct, incomingWarranty, incomingDocument } = params;
  const nowIso = new Date().toISOString();

  const mergedProductProv: Record<string, FieldProvenanceEntry> = {
    ...(existingProduct.fieldProvenance || {}),
  };

  const pickProductField = <K extends keyof ProductItem>(
    key: K,
    isPlaceholder?: (v: unknown) => boolean
  ): ProductItem[K] => {
    const extVal = existingProduct[key];
    const incVal = incomingProduct[key];
    const extProv = existingProduct.fieldProvenance?.[key as string];
    const incProv = incomingProduct.fieldProvenance?.[key as string];
    if (shouldKeepExistingValue(extVal, extProv, incVal, incProv, isPlaceholder)) {
      return extVal;
    }
    if (incProv) mergedProductProv[key as string] = incProv;
    return incVal;
  };

  const mergedDocIds = Array.from(
    new Set([
      ...(existingProduct.documentIds || []),
      ...(incomingProduct.documentIds || []),
      ...(incomingDocument ? [incomingDocument.id] : []),
    ])
  );

  const canonicalWarrantyId =
    existingWarranty?.id || existingProduct.warrantyId || incomingWarranty?.id;

  let mergedWarranty: WarrantyRecord | null = existingWarranty || null;
  if (incomingWarranty && !existingWarranty) {
    mergedWarranty = {
      ...incomingWarranty,
      id: canonicalWarrantyId || incomingWarranty.id,
      productId: existingProduct.id,
      userId: existingProduct.userId,
      updatedAt: nowIso,
    };
  } else if (incomingWarranty && existingWarranty) {
    const mergedWarrProv: Record<string, FieldProvenanceEntry> = {
      ...(existingWarranty.fieldProvenance || {}),
    };
    const pickWarrField = <K extends keyof WarrantyRecord>(key: K): WarrantyRecord[K] => {
      const extVal = existingWarranty[key];
      const incVal = incomingWarranty[key];
      const extProv = existingWarranty.fieldProvenance?.[key as string];
      const incProv = incomingWarranty.fieldProvenance?.[key as string];
      if (shouldKeepExistingValue(extVal, extProv, incVal, incProv)) {
        return extVal;
      }
      if (incProv) mergedWarrProv[key as string] = incProv;
      return incVal;
    };

    const incomingIsPolicy = Boolean(incomingWarranty.hasPolicyDocument);
    const existingIsPolicy = Boolean(existingWarranty.hasPolicyDocument);
    const hasPolicyDocument = existingIsPolicy || incomingIsPolicy;

    const mergedExclusions = Array.from(
      new Set([...(existingWarranty.exclusions || []), ...(incomingWarranty.exclusions || [])])
    );
    const mergedConditions = Array.from(
      new Set([...(existingWarranty.conditions || []), ...(incomingWarranty.conditions || [])])
    );
    const mergedReqDocs = Array.from(
      new Set([
        ...(existingWarranty.requiredDocuments || []),
        ...(incomingWarranty.requiredDocuments || []),
      ])
    );

    const policyDocumentId = incomingIsPolicy
      ? incomingWarranty.policyDocumentId || existingWarranty.policyDocumentId
      : existingWarranty.policyDocumentId;
    const warrantyDocumentRef = incomingIsPolicy
      ? incomingWarranty.warrantyDocumentRef || existingWarranty.warrantyDocumentRef
      : existingWarranty.warrantyDocumentRef;
    const policyTermsExcerpt = incomingIsPolicy
      ? incomingWarranty.policyTermsExcerpt || existingWarranty.policyTermsExcerpt
      : existingWarranty.policyTermsExcerpt;

    mergedWarranty = {
      ...existingWarranty,
      id: existingWarranty.id,
      productId: existingProduct.id,
      userId: existingProduct.userId,
      provider: pickWarrField("provider"),
      warrantyType: pickWarrField("warrantyType"),
      durationMonths: pickWarrField("durationMonths"),
      startDate: pickWarrField("startDate"),
      endDate: pickWarrField("endDate"),
      commencementBasis: pickWarrField("commencementBasis"),
      partsCoverage: pickWarrField("partsCoverage"),
      labourCoverage: pickWarrField("labourCoverage"),
      ...(pickWarrField("specialCoverage") ? { specialCoverage: pickWarrField("specialCoverage") } : {}),
      exclusions: mergedExclusions,
      conditions: mergedConditions,
      claimProcedure: pickWarrField("claimProcedure"),
      requiredDocuments: mergedReqDocs,
      serviceContacts: {
        ...incomingWarranty.serviceContacts,
        ...existingWarranty.serviceContacts,
      },
      ...(policyTermsExcerpt ? { policyTermsExcerpt } : {}),
      ...(policyDocumentId ? { policyDocumentId } : {}),
      ...(warrantyDocumentRef ? { warrantyDocumentRef } : {}),
      sourceDocumentId:
        (incomingIsPolicy ? incomingWarranty.sourceDocumentId : undefined) ||
        existingWarranty.sourceDocumentId ||
        incomingWarranty.sourceDocumentId,
      sourceDocumentName:
        (incomingIsPolicy ? incomingWarranty.sourceDocumentName : undefined) ||
        existingWarranty.sourceDocumentName ||
        incomingWarranty.sourceDocumentName,
      sourceDocumentType:
        (incomingIsPolicy ? incomingWarranty.sourceDocumentType : undefined) ||
        existingWarranty.sourceDocumentType ||
        incomingWarranty.sourceDocumentType,
      hasPolicyDocument,
      verificationStatus: hasPolicyDocument
        ? "verified_policy"
        : existingWarranty.verificationStatus === "extracted_from_invoice" ||
          incomingWarranty.verificationStatus === "extracted_from_invoice"
        ? "extracted_from_invoice"
        : "manual_unverified",
      entrySource:
        existingWarranty.entrySource && incomingWarranty.entrySource && existingWarranty.entrySource !== incomingWarranty.entrySource
          ? "mixed"
          : existingWarranty.entrySource || incomingWarranty.entrySource,
      fieldProvenance: mergedWarrProv,
      updatedAt: nowIso,
    };
  }

  const mergedProduct: ProductItem = {
    ...existingProduct,
    id: existingProduct.id,
    userId: existingProduct.userId,
    name: pickProductField("name"),
    brand: pickProductField("brand"),
    model: pickProductField("model"),
    serialNumber: pickProductField("serialNumber", (v) =>
      PLACEHOLDER_SERIALS.has(String(v || "").trim().toLowerCase())
    ),
    category: pickProductField("category", (v) => String(v || "").trim().toLowerCase() === "unspecified"),
    purchaseDate: pickProductField("purchaseDate"),
    retailer: pickProductField("retailer"),
    purchasePrice: pickProductField("purchasePrice"),
    currency: pickProductField("currency"),
    invoiceNumber: pickProductField("invoiceNumber"),
    documentIds: mergedDocIds,
    ...(mergedWarranty ? { warrantyId: mergedWarranty.id } : {}),
    entrySource:
      existingProduct.entrySource && incomingProduct.entrySource && existingProduct.entrySource !== incomingProduct.entrySource
        ? "mixed"
        : incomingProduct.entrySource || existingProduct.entrySource,
    fieldProvenance: mergedProductProv,
    createdAt: existingProduct.createdAt || nowIso,
    updatedAt: nowIso,
  };

  return { mergedProduct, mergedWarranty };
}
