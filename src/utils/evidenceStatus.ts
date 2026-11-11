/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  DocumentExtractionResult,
  FinalAssessment,
} from "../types/warranty.ts";
import { hasExtractedWarrantyInfo } from "./warrantyExtraction.ts";

export type ExtractionEvidenceLevel =
  | "HIGH EVIDENCE"
  | "MEDIUM EVIDENCE"
  | "LOW EVIDENCE"
  | "NOT FOUND";

export interface FieldEvidenceEntry {
  field: string;
  label: string;
  status: ExtractionEvidenceLevel;
  reason: string;
  badgeClass: string;
  quotesCount: number;
}

export interface ClaimEvidenceConfidence {
  level: "HIGH" | "MEDIUM" | "LOW";
  label: "HIGH EVIDENCE" | "MEDIUM EVIDENCE" | "LOW EVIDENCE";
  explanation: string;
  badgeClass: string;
}

const EVIDENCE_BADGE_CLASSES: Record<ExtractionEvidenceLevel, string> = {
  "HIGH EVIDENCE": "bg-emerald-50 text-emerald-800 border-emerald-200",
  "MEDIUM EVIDENCE": "bg-amber-50 text-amber-800 border-amber-200",
  "LOW EVIDENCE": "bg-rose-50 text-rose-800 border-rose-200",
  "NOT FOUND": "bg-slate-100 text-slate-600 border-slate-200",
};

const FIELD_ALIAS_GROUPS: Record<string, string[]> = {
  product_name: ["product_name", "name", "product", "item"],
  brand: ["brand", "manufacturer", "make"],
  model: ["model", "model_number", "sku"],
  serial_number: ["serial_number", "serial", "imei", "sn"],
  price: ["price", "purchase_price", "total", "amount"],
  currency: ["currency", "price", "purchase_price"],
  retailer_name: ["retailer_name", "retailer", "seller", "merchant", "store"],
  purchase_date: ["purchase_date", "invoice_date", "date"],
  invoice_number: ["invoice_number", "invoice_no", "order_id", "receipt_number"],
  warranty_provider: ["warranty_provider", "provider", "warranty"],
  warranty_duration: ["warranty_duration", "duration_months", "warranty_period", "duration"],
  warranty_start_date: ["warranty_start_date", "start_date", "warranty_period"],
  warranty_end_date: ["warranty_end_date", "end_date", "expiry_date", "warranty_period"],
  parts_coverage: ["parts_coverage", "coverage"],
  labour_coverage: ["labour_coverage", "labor_coverage", "service_coverage", "coverage"],
  exclusions: ["exclusions", "exclusion"],
  claim_procedure: ["claim_procedure", "procedure"],
  required_documents: ["required_documents", "documents_required"],
};

function getAliases(fieldKey: string): string[] {
  const lower = fieldKey.toLowerCase();
  return FIELD_ALIAS_GROUPS[lower] || [lower];
}

function normalizeConfidenceNumber(raw?: number): number | undefined {
  if (typeof raw !== "number" || Number.isNaN(raw)) return undefined;
  return raw <= 1 ? raw : raw / 100;
}

function hasNonEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "number") return value > 0;
  if (typeof value === "string") return value.trim().length > 0;
  return Boolean(value);
}

/**
 * Classifies one extracted field strictly from actual extracted value,
 * verbatim document evidence quotes, conflicts, verification flags, and model scores.
 */
export function evaluateFieldEvidence(
  fieldKey: string,
  label: string,
  extractedValue: unknown,
  extraction: DocumentExtractionResult
): FieldEvidenceEntry {
  const aliases = getAliases(fieldKey);
  const evidenceItems = Array.isArray(extraction.evidence) ? extraction.evidence : [];
  const conflicts = Array.isArray(extraction.conflicts) ? extraction.conflicts : [];
  const verifications = Array.isArray(extraction.verification_required)
    ? extraction.verification_required
    : [];
  const fieldConfMap = extraction.field_confidence || {};

  const isPresent = hasNonEmptyValue(extractedValue);
  if (!isPresent) {
    return {
      field: fieldKey,
      label,
      status: "NOT FOUND",
      reason:
        fieldKey === "exclusions"
          ? "No exclusions identified in the uploaded document."
          : "Absent or unsupported in the uploaded document.",
      badgeClass: EVIDENCE_BADGE_CLASSES["NOT FOUND"],
      quotesCount: 0,
    };
  }

  const directQuotes = evidenceItems.filter((ev) => {
    const evField = String(ev.field || "").toLowerCase();
    return aliases.some((alias) => evField === alias || evField.includes(alias));
  });

  const valueString = Array.isArray(extractedValue)
    ? String(extractedValue[0] || "").trim().toLowerCase()
    : String(extractedValue ?? "").trim().toLowerCase();

  const matchingValueQuotes =
    valueString.length >= 2
      ? evidenceItems.filter((ev) =>
          String(ev.source_quote || "").toLowerCase().includes(valueString)
        )
      : [];

  const supportingQuotes = directQuotes.length > 0 ? directQuotes : matchingValueQuotes;

  const conflictItem = conflicts.find((c) => {
    const cField = String(c.field || "").toLowerCase();
    return aliases.some((alias) => cField === alias || cField.includes(alias));
  });

  if (conflictItem) {
    return {
      field: fieldKey,
      label,
      status: "LOW EVIDENCE",
      reason: conflictItem.description || "Conflicting evidence detected; verify manually.",
      badgeClass: EVIDENCE_BADGE_CLASSES["LOW EVIDENCE"],
      quotesCount: supportingQuotes.length,
    };
  }

  const verificationItem = verifications.find((v) => {
    const vField = String(v.field || "").toLowerCase();
    return aliases.some((alias) => vField === alias || vField.includes(alias));
  });

  let numericScore: number | undefined;
  for (const alias of aliases) {
    const raw = fieldConfMap[alias];
    if (typeof raw === "number") {
      numericScore = normalizeConfidenceNumber(raw);
      break;
    }
  }

  if (supportingQuotes.length === 0) {
    return {
      field: fieldKey,
      label,
      status: "LOW EVIDENCE",
      reason:
        verificationItem?.reason ||
        "No verbatim quote captured for this field; verify against the original document.",
      badgeClass: EVIDENCE_BADGE_CLASSES["LOW EVIDENCE"],
      quotesCount: 0,
    };
  }

  if (numericScore !== undefined && numericScore < 0.65) {
    return {
      field: fieldKey,
      label,
      status: "LOW EVIDENCE",
      reason:
        verificationItem?.reason ||
        "Unclear or partially legible document evidence; manual check recommended.",
      badgeClass: EVIDENCE_BADGE_CLASSES["LOW EVIDENCE"],
      quotesCount: supportingQuotes.length,
    };
  }

  if (verificationItem || (numericScore !== undefined && numericScore < 0.85)) {
    return {
      field: fieldKey,
      label,
      status: "MEDIUM EVIDENCE",
      reason:
        verificationItem?.reason ||
        "Supporting quote found with minor ambiguity; verify exact value.",
      badgeClass: EVIDENCE_BADGE_CLASSES["MEDIUM EVIDENCE"],
      quotesCount: supportingQuotes.length,
    };
  }

  return {
    field: fieldKey,
    label,
    status: "HIGH EVIDENCE",
    reason: "Supported by clear verbatim evidence in the uploaded document.",
    badgeClass: EVIDENCE_BADGE_CLASSES["HIGH EVIDENCE"],
    quotesCount: supportingQuotes.length,
  };
}

/**
 * Builds the canonical Extraction Evidence Status list separated cleanly into
 * product/invoice fields and (when policy-applicable or needed) warranty fields.
 */
export function buildExtractionEvidenceSummary(
  extraction: DocumentExtractionResult
): FieldEvidenceEntry[] {
  const isPolicyDocument = [
    "warranty_card",
    "warranty_booklet",
    "extended_contract",
  ].includes(extraction.document_type);

  const entries: FieldEvidenceEntry[] = [
    evaluateFieldEvidence("product_name", "Product Name", extraction.product?.name, extraction),
    evaluateFieldEvidence("brand", "Brand", extraction.product?.brand, extraction),
    evaluateFieldEvidence("model", "Model Number", extraction.product?.model, extraction),
    evaluateFieldEvidence("serial_number", "Serial Number", extraction.product?.serial_number, extraction),
    evaluateFieldEvidence("price", "Price", extraction.purchase?.price, extraction),
    evaluateFieldEvidence("currency", "Currency", extraction.purchase?.currency, extraction),
    evaluateFieldEvidence("retailer_name", "Retailer / Seller", extraction.purchase?.retailer_name, extraction),
    evaluateFieldEvidence("purchase_date", "Purchase Date", extraction.purchase?.purchase_date, extraction),
    evaluateFieldEvidence("invoice_number", "Invoice Number", extraction.purchase?.invoice_number, extraction),
  ];

  if (isPolicyDocument || hasExtractedWarrantyInfo(extraction.warranty)) {
    entries.push(
      evaluateFieldEvidence("warranty_provider", "Warranty Provider", extraction.warranty?.provider, extraction),
      evaluateFieldEvidence("warranty_duration", "Warranty Duration", extraction.warranty?.duration_months, extraction),
      evaluateFieldEvidence("warranty_start_date", "Coverage Start Date", extraction.warranty?.start_date, extraction),
      evaluateFieldEvidence("warranty_end_date", "Coverage End Date", extraction.warranty?.end_date, extraction),
      evaluateFieldEvidence("parts_coverage", "Parts Coverage", extraction.warranty?.parts_coverage, extraction),
      evaluateFieldEvidence("labour_coverage", "Labour Coverage", extraction.warranty?.labour_coverage, extraction),
      evaluateFieldEvidence("exclusions", "Warranty Exclusions", extraction.warranty?.exclusions, extraction),
      evaluateFieldEvidence("claim_procedure", "Claim Procedure", extraction.warranty?.claim_procedure, extraction),
      evaluateFieldEvidence("required_documents", "Required Documents", extraction.warranty?.required_documents, extraction)
    );
  } else {
    // Explicitly report Exclusions as NOT FOUND for purchase invoices/receipts
    entries.push(
      evaluateFieldEvidence("exclusions", "Warranty Exclusions", [], extraction)
    );
  }

  return entries;
}

/**
 * Classifies Claim Copilot assessment evidence completeness (NOT probability of approval).
 */
export function evaluateClaimEvidenceConfidence(
  finalAssessment?: FinalAssessment
): ClaimEvidenceConfidence {
  if (!finalAssessment) {
    return {
      level: "LOW",
      label: "LOW EVIDENCE",
      explanation:
        "No claim evidence assessment is available yet. Upload policy documents to verify terms.",
      badgeClass: EVIDENCE_BADGE_CLASSES["LOW EVIDENCE"],
    };
  }

  const normalized =
    normalizeConfidenceNumber(finalAssessment.confidence_score) ?? 0.35;
  const clausesCount = Array.isArray(finalAssessment.supporting_clauses)
    ? finalAssessment.supporting_clauses.length
    : 0;
  const gapsCount = Array.isArray(finalAssessment.evidence_gaps)
    ? finalAssessment.evidence_gaps.length
    : 0;

  if (clausesCount > 0 && gapsCount === 0 && normalized >= 0.8) {
    return {
      level: "HIGH",
      label: "HIGH EVIDENCE",
      explanation:
        "Uploaded warranty clauses and core records support this assessment. Claim approval remains solely with the provider.",
      badgeClass: EVIDENCE_BADGE_CLASSES["HIGH EVIDENCE"],
    };
  }

  if ((clausesCount > 0 || normalized >= 0.5) && finalAssessment.status !== "insufficient_information") {
    return {
      level: "MEDIUM",
      label: "MEDIUM EVIDENCE",
      explanation:
        "Supporting records exist, though clarifications or missing policy pages remain. This reflects evidence completeness, not claim approval probability.",
      badgeClass: EVIDENCE_BADGE_CLASSES["MEDIUM EVIDENCE"],
    };
  }

  return {
    level: "LOW",
    label: "LOW EVIDENCE",
    explanation:
      "Key warranty policy text, dates, or diagnostic proof is absent. This reflects uploaded evidence completeness, not claim approval odds.",
    badgeClass: EVIDENCE_BADGE_CLASSES["LOW EVIDENCE"],
  };
}
