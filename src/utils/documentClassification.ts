/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  DocumentExtractionResult,
  DocumentType,
  ProductItem,
  UploadedDocument,
  WarrantyRecord,
} from "../types/warranty.ts";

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
 * Resolves a document's actual classification strictly from stored metadata and
 * extraction evidence (never from filenames), handling legacy records where an
 * invoice with printed warranty info was previously stored as a warranty_card.
 */
export function resolveEffectiveDocumentType(
  doc?: {
    id?: string;
    documentType?: DocumentType | string | null;
    extractionResult?: DocumentExtractionResult;
  } | null,
  linkedWarranty?: WarrantyRecord | null
): DocumentType {
  if (!doc) return "unknown";
  const storedType = normalizeDocumentType(doc.documentType);
  const extraction = doc.extractionResult;
  const extractedType = extraction?.document_type
    ? normalizeDocumentType(extraction.document_type)
    : undefined;

  if (isProofOfPurchaseType(extractedType)) {
    return extractedType!;
  }

  const evidenceQuotes = Array.isArray(extraction?.evidence)
    ? extraction!.evidence.map((e) => `${e.field || ""} ${e.source_quote || ""}`).join(" ")
    : "";
  const hasInvoiceHeaderInEvidence =
    /\b(tax invoice|retail invoice|commercial invoice|proforma invoice|invoice no|invoice number|gstin|bill to|subtotal|grand total|total paid|amount payable)\b/i.test(
      evidenceQuotes
    );
  const hasReceiptHeaderInEvidence =
    /\b(sales receipt|payment receipt|cash memo|pos receipt|receipt no|receipt number)\b/i.test(
      evidenceQuotes
    );
  const hasDedicatedPolicyHeader =
    /\b(limited warranty|warranty card|warranty certificate|warranty booklet|terms and conditions of warranty|extended service plan|protection plan|what is not covered|warranty exclusions?)\b/i.test(
      evidenceQuotes
    );

  if (hasInvoiceHeaderInEvidence && !hasDedicatedPolicyHeader) {
    return "invoice";
  }
  if (hasReceiptHeaderInEvidence && !hasDedicatedPolicyHeader) {
    return "receipt";
  }

  const warrSourceType = linkedWarranty?.sourceDocumentType
    ? normalizeDocumentType(linkedWarranty.sourceDocumentType)
    : undefined;
  const matchesInvoiceSource =
    Boolean(doc.id) &&
    Boolean(linkedWarranty) &&
    (linkedWarranty?.verificationStatus === "extracted_from_invoice" ||
      isProofOfPurchaseType(warrSourceType)) &&
    (doc.id === linkedWarranty?.sourceDocumentId ||
      doc.id === linkedWarranty?.policyDocumentId);
  if (matchesInvoiceSource) {
    return isProofOfPurchaseType(warrSourceType) ? warrSourceType! : "invoice";
  }

  if (storedType !== "unknown") {
    return storedType;
  }
  if (extractedType && extractedType !== "unknown") {
    return extractedType;
  }
  if (extraction?.purchase?.invoice_number && !hasDedicatedPolicyHeader) {
    return "invoice";
  }
  return "unknown";
}

/**
 * Returns all unique documents linked to a product via productId, product.documentIds,
 * or linked warranty document references.
 */
export function getLinkedDocumentsForProduct(
  documents: UploadedDocument[] | undefined | null,
  product?: Pick<ProductItem, "id" | "documentIds"> | null,
  warranty?: Pick<WarrantyRecord, "sourceDocumentId" | "policyDocumentId"> | null
): UploadedDocument[] {
  if (!Array.isArray(documents) || documents.length === 0) return [];
  const docIdSet = new Set<string>(Array.isArray(product?.documentIds) ? product!.documentIds.filter(Boolean) : []);
  if (warranty?.sourceDocumentId) docIdSet.add(warranty.sourceDocumentId);
  if (warranty?.policyDocumentId) docIdSet.add(warranty.policyDocumentId);

  const seen = new Set<string>();
  const matched: UploadedDocument[] = [];
  for (const d of documents) {
    if (!d) continue;
    const isMatch =
      (Boolean(product?.id) && d.productId === product!.id) ||
      (Boolean(d.id) && docIdSet.has(d.id));
    if (!isMatch) continue;
    const dedupKey = d.id || `${d.fileName.toLowerCase()}::${d.documentType}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    matched.push(d);
  }
  return matched;
}

/**
 * Classifies either structured document records or string tags like
 * "filename.pdf (invoice)" strictly by explicit document metadata, never guessing
 * document types from filenames.
 */
export function classifySupportingDocuments(
  records?: Array<{
    id?: string;
    fileName?: string;
    documentType?: DocumentType | string;
    extractionResult?: DocumentExtractionResult;
    extractedWarrantyExcerpt?: string;
  }>,
  stringLabels?: string[],
  linkedWarranty?: WarrantyRecord | null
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
      const docType = resolveEffectiveDocumentType(rec, linkedWarranty);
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
      // Rely strictly on explicit metadata tags; never classify from filenames
      const docType: DocumentType = tagged ? normalizeDocumentType(tagged[2]) : "unknown";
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
