/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { DocumentType } from "../types/warranty.ts";

export interface ClassifiedSupportingDocument {
  id?: string;
  fileName: string;
  documentType: DocumentType;
  role: "purchase_proof" | "warranty_policy" | "service_record" | "other";
  roleLabel: string;
  extractedWarrantyExcerpt?: string;
}

const VALID_DOCUMENT_TYPES: DocumentType[] = [
  "invoice",
  "receipt",
  "warranty_card",
  "warranty_booklet",
  "extended_contract",
  "service_record",
  "unknown",
];

export function normalizeDocumentType(rawType?: string | null): DocumentType {
  const cleaned = String(rawType || "unknown").trim().toLowerCase();
  if ((VALID_DOCUMENT_TYPES as string[]).includes(cleaned)) {
    return cleaned as DocumentType;
  }
  if (cleaned.includes("invoice") || cleaned.includes("bill") || cleaned.includes("tax_invoice")) {
    return "invoice";
  }
  if (cleaned.includes("receipt") || cleaned.includes("cash_memo")) {
    return "receipt";
  }
  if (cleaned.includes("service") || cleaned.includes("repair") || cleaned.includes("diagnostic")) {
    return "service_record";
  }
  if (cleaned.includes("extended")) {
    return "extended_contract";
  }
  if (cleaned.includes("card") || cleaned.includes("certificate")) {
    return "warranty_card";
  }
  if (cleaned.includes("booklet") || cleaned.includes("policy") || cleaned.includes("terms")) {
    return "warranty_booklet";
  }
  return "unknown";
}

export function isProofOfPurchaseType(docType?: DocumentType | string | null): boolean {
  const normalized = normalizeDocumentType(docType);
  return normalized === "invoice" || normalized === "receipt";
}

export function isPolicyDocumentType(docType?: DocumentType | string | null): boolean {
  const normalized = normalizeDocumentType(docType);
  return (
    normalized === "warranty_card" ||
    normalized === "warranty_booklet" ||
    normalized === "extended_contract"
  );
}

export function isServiceDocumentType(docType?: DocumentType | string | null): boolean {
  return normalizeDocumentType(docType) === "service_record";
}

export function getDocumentCategoryRole(
  docType?: DocumentType | string | null
): ClassifiedSupportingDocument["role"] {
  if (isProofOfPurchaseType(docType)) return "purchase_proof";
  if (isPolicyDocumentType(docType)) return "warranty_policy";
  if (isServiceDocumentType(docType)) return "service_record";
  return "other";
}

export function getDocumentRoleLabel(docType?: DocumentType | string | null): string {
  switch (normalizeDocumentType(docType)) {
    case "invoice":
      return "Proof of Purchase (Tax Invoice)";
    case "receipt":
      return "Proof of Purchase (Receipt)";
    case "warranty_card":
      return "Warranty Document (Warranty Card)";
    case "warranty_booklet":
      return "Warranty Document (Policy Booklet)";
    case "extended_contract":
      return "Warranty Document (Extended Contract)";
    case "service_record":
      return "Service / Diagnostic Record";
    default:
      return "Uploaded Document (Unclassified)";
  }
}

/**
 * Classifies either structured document records or string tags like
 * "filename.pdf (invoice)" strictly by explicit documentType first, so an
 * invoice with "warranty" in its filename is never misclassified as a policy.
 */
export function classifySupportingDocuments(
  records?: Array<{
    id?: string;
    fileName?: string;
    documentType?: DocumentType | string;
    extractedWarrantyExcerpt?: string;
  }>,
  stringLabels?: string[]
): ClassifiedSupportingDocument[] {
  const items: ClassifiedSupportingDocument[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (entry: ClassifiedSupportingDocument) => {
    const cleanName = entry.fileName.trim();
    if (!cleanName) return;
    const dedupKey = `${cleanName.toLowerCase()}::${entry.documentType}`;
    const nameOnlyKey = cleanName.toLowerCase();
    // Never list the exact same filename twice across roles or duplicates
    if (seenKeys.has(dedupKey) || seenKeys.has(nameOnlyKey)) return;
    seenKeys.add(dedupKey);
    seenKeys.add(nameOnlyKey);
    items.push({ ...entry, fileName: cleanName });
  };

  if (Array.isArray(records)) {
    for (const rec of records) {
      const fileName = String(rec?.fileName || "").trim();
      if (!fileName) continue;
      const docType = normalizeDocumentType(rec.documentType);
      pushUnique({
        id: rec.id,
        fileName,
        documentType: docType,
        role: getDocumentCategoryRole(docType),
        roleLabel: getDocumentRoleLabel(docType),
        ...(rec.extractedWarrantyExcerpt ? { extractedWarrantyExcerpt: rec.extractedWarrantyExcerpt } : {}),
      });
    }
  }

  if (Array.isArray(stringLabels)) {
    for (const raw of stringLabels) {
      const clean = String(raw || "").trim();
      if (!clean) continue;
      const tagged = /^(.*)\s+\(([^()]+)\)\s*$/.exec(clean);
      const fileName = tagged ? tagged[1].trim() : clean;
      let docType: DocumentType = tagged ? normalizeDocumentType(tagged[2]) : "unknown";
      if (!tagged) {
        if (/\b(invoice|bill|order|receipt)\b/i.test(fileName)) {
          docType = /\breceipt\b/i.test(fileName) ? "receipt" : "invoice";
        } else if (/\b(service|repair|diagnostic|work[\s_-]?order)\b/i.test(fileName)) {
          docType = "service_record";
        } else if (/\b(extended|care[\s_-]?plan|protection)\b/i.test(fileName)) {
          docType = "extended_contract";
        } else if (/\b(warranty[\s_-]?card)\b/i.test(fileName)) {
          docType = "warranty_card";
        } else if (/\b(policy|booklet|terms|warranty)\b/i.test(fileName)) {
          docType = "warranty_booklet";
        }
      }
      pushUnique({
        fileName,
        documentType: docType,
        role: getDocumentCategoryRole(docType),
        roleLabel: getDocumentRoleLabel(docType),
      });
    }
  }

  return items;
}

/**
 * Deduplicates document display names cleanly (case-insensitive) without showing
 * the same filename twice.
 */
export function deduplicateDocumentNames(names: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of names) {
    const clean = String(raw || "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(clean);
  }
  return unique;
}
