/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  DocumentExtractionResult,
  ExtractedWarrantyInfo,
  WarrantyRecord,
} from "../types/warranty.ts";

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

export function deriveWarrantyExpiryDate(startDate: string, durationMonths: number): string {
  if (!startDate || !startDate.trim() || !durationMonths || durationMonths <= 0) return "";
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate.trim());
  if (!ymd) return "";
  const dt = new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])));
  if (Number.isNaN(dt.getTime())) return "";
  dt.setUTCMonth(dt.getUTCMonth() + Math.floor(durationMonths));
  return dt.toISOString().split("T")[0];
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
 * Converts a verified snake_case extraction warranty draft into a camelCase
 * Firestore-compatible WarrantyRecord linked to productId and source document.
 */
export function buildWarrantyRecordFromExtraction(params: {
  warrantyId: string;
  productId: string;
  userId: string;
  draft: ExtractedWarrantyDraft;
  extraction?: DocumentExtractionResult | null;
  documentId?: string;
  documentFileName?: string;
}): WarrantyRecord {
  const { warrantyId, productId, userId, draft, extraction, documentId, documentFileName } = params;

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
    ...(documentId ? { policyDocumentId: documentId } : {}),
    ...(documentFileName ? { warrantyDocumentRef: documentFileName } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
