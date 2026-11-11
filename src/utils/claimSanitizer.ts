/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ClaimCopilotAnalysis,
  ClaimRecord,
  DocumentExtractionResult,
  DocumentType,
  EvidenceChecklistItem,
  FinalAssessment,
  ProductItem,
  SafeRecommendedAction,
  ServiceRecord,
  UploadedDocument,
  WarrantyRecord,
} from "../types/warranty.ts";
import {
  classifySupportingDocuments,
  getLinkedDocumentsForProduct,
  isProofOfPurchaseType,
  normalizeDocumentType,
  resolveEffectiveDocumentType,
} from "./documentClassification.ts";
import { buildProductSpecificRecommendedActions } from "./claimSafety.ts";
import {
  deriveWarrantyExpiryDate,
  resolveEffectiveWarrantyDates,
  resolveEffectiveWarranty,
} from "./warrantyExtraction.ts";

export interface ClaimSupportingDocumentInput {
  id?: string;
  fileName: string;
  documentType: DocumentType;
  extractionResult?: DocumentExtractionResult;
  extractedWarrantyExcerpt?: string;
}

export interface ClaimCopilotRequest {
  product: ProductItem;
  warranty?: WarrantyRecord;
  reportedProblem: string;
  problemDate: string;
  symptoms: string[];
  previousRepairs?: string;
  physicalDamage?: string;
  supportingDocuments?: string[];
  supportingDocumentRecords?: ClaimSupportingDocumentInput[];
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  serviceHistory?: ServiceRecord[];
}

export function formatProductTitle(brand?: string | null, name?: string | null): string {
  const cleanName = (name || "").trim();
  const cleanBrand = (brand || "").trim();
  if (!cleanName) return cleanBrand || "Product";
  if (!cleanBrand) return cleanName;
  const lowerName = cleanName.toLowerCase();
  const lowerBrand = cleanBrand.toLowerCase();
  if (
    lowerName === lowerBrand ||
    lowerName.startsWith(`${lowerBrand} `) ||
    lowerName.startsWith(`${lowerBrand}-`) ||
    lowerName.startsWith(`${lowerBrand}/`)
  ) {
    return cleanName;
  }
  return `${cleanBrand} ${cleanName}`;
}

export function parseCalendarUtcMs(dateStr?: string | null): number | null {
  if (!dateStr || !dateStr.trim()) return null;
  const trimmed = dateStr.trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    const ms = Date.UTC(year, month - 1, day);
    const check = new Date(ms);
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return ms;
    }
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

export function deriveExpiryYmd(startDate?: string, durationMonths?: number): string {
  if (!startDate?.trim() || !durationMonths || durationMonths <= 0) return "";
  return deriveWarrantyExpiryDate(startDate, durationMonths);
}

function normalizeTextKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function deduplicateStringsByMeaning(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const cleaned = String(raw || "").trim();
    if (!cleaned) continue;
    const key = normalizeTextKey(cleaned);
    if (!key || seen.has(key)) continue;
    const isDuplicate = Array.from(seen).some(
      (existing) =>
        existing === key ||
        (existing.length > 18 && key.length > 18 && (existing.includes(key) || key.includes(existing)))
    );
    if (isDuplicate) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

const SYMPTOM_STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "is", "are", "was", "were", "in", "on", "at", "for",
  "to", "of", "with", "during", "under", "from", "by", "be", "has", "have", "it",
  "this", "that", "device", "unit", "product", "issue", "problem", "symptom", "use",
]);

function extractSymptomConcepts(text: string): Set<string> {
  const lower = text.toLowerCase();
  const concepts = new Set<string>();
  if (
    /\b(won'?t\s+(turn|power|switch)\s+on|will\s+not\s+(turn|power|switch)\s+on|does\s+not\s+(turn|power|switch)\s+on|not\s+(turning|powering|switching)\s+on|no[\s-]+power|won'?t\s+(boot|start)|not\s+booting|completely\s+dead|no\s+response\s+(on|from)\s+power)\b/.test(
      lower
    )
  ) {
    concepts.add("__power_on__");
  }
  if (/\b(flicker|flickering|flickers|display\s+lines?|screen\s+lines?|green\s+line|vertical\s+line|display\s+glitch)\b/.test(lower)) {
    concepts.add("__display_flicker__");
  }
  if (/\b(battery[\s-]+drains?|battery[\s-]+draining|draining\s+(fast|quickly)|rapid\s+battery\s+drain|battery\s+lasts?\s+(under|less)|battery\s+dies)\b/.test(lower)) {
    concepts.add("__battery_drain__");
  }
  if (/\b(overheat|overheating|overheats|thermal\s+throttl|gets\s+hot|runs\s+hot|excessive\s+heat)\b/.test(lower)) {
    concepts.add("__overheating__");
  }
  if (/\b(shut\s*down|shuts\s+off|shutting\s+off|cuts\s+off|cutting\s+off|random\s+restart|powers\s+off)\b/.test(lower)) {
    concepts.add("__shutdown__");
  }
  if (/\b(charg(e|ing)\s+port|loose\s+(port|connection|cable)|won'?t\s+charge|not\s+charging|intermittent\s+charg)\b/.test(lower)) {
    concepts.add("__charging_port__");
  }
  if (/\b(buzz|buzzing|rattl|whin|grinding|clicking\s+noise|unusual\s+noise|loud\s+noise)\b/.test(lower)) {
    concepts.add("__abnormal_noise__");
  }
  if (/\b(stutter|motor\s+cut|impeller|compressor)\b/.test(lower)) {
    concepts.add("__motor__");
  }
  return concepts;
}

function hasUnrequestedSymptomConcept(text: string, requestConcepts: Set<string>): boolean {
  if (!text.trim()) return false;
  const candidateConcepts = extractSymptomConcepts(text);
  for (const concept of candidateConcepts) {
    if (!requestConcepts.has(concept)) {
      return true;
    }
  }
  return false;
}

function buildTier2DefectDescriptors(
  primaryIssue: string,
  distinctSymptoms: string[]
): { aspectIssueLabel: string; reasoningIssuePhrase: string } {
  const cleanPrimary = primaryIssue.trim().replace(/\.+$/, "");
  const primaryConcepts = extractSymptomConcepts(cleanPrimary);

  let primaryPhrase: string;
  let aspectLabel: string;

  if (!cleanPrimary) {
    primaryPhrase = "the reported issue";
    aspectLabel = "reported issue";
  } else if (primaryConcepts.has("__battery_drain__")) {
    primaryPhrase = "the reported battery-drain symptoms";
    aspectLabel = "battery-drain symptoms";
  } else if (primaryConcepts.has("__power_on__")) {
    primaryPhrase = "the reported no-power defect";
    aspectLabel = "no-power defect";
  } else {
    primaryPhrase = `the reported ${cleanPrimary.toLowerCase()} issue`;
    aspectLabel = cleanPrimary;
  }

  if (distinctSymptoms.length === 0) {
    return {
      aspectIssueLabel: aspectLabel,
      reasoningIssuePhrase: primaryPhrase,
    };
  }

  const distinctJoined = distinctSymptoms.map((s) => s.trim().replace(/\.+$/, "")).filter(Boolean).join(", ");
  return {
    aspectIssueLabel: aspectLabel,
    reasoningIssuePhrase: distinctJoined ? `${primaryPhrase} (${distinctJoined})` : primaryPhrase,
  };
}

function stemSymptomToken(tok: string): string {
  return tok
    .replace(/ing$/, "")
    .replace(/ed$/, "")
    .replace(/es$/, "")
    .replace(/s$/, "");
}

export function areSymptomsSemanticallySame(primaryText: string, candidateText: string): boolean {
  const normA = normalizeTextKey(primaryText);
  const normB = normalizeTextKey(candidateText);
  if (!normA || !normB) return false;
  if (normA === normB || (normB.length >= 6 && normA.includes(normB)) || (normA.length >= 6 && normB.includes(normA))) {
    return true;
  }

  const conceptsA = extractSymptomConcepts(primaryText);
  const conceptsB = extractSymptomConcepts(candidateText);
  for (const c of conceptsB) {
    if (conceptsA.has(c)) return true;
  }

  const tokensA = new Set(
    normA
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !SYMPTOM_STOPWORDS.has(t))
      .map(stemSymptomToken)
  );
  const tokensB = normB
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !SYMPTOM_STOPWORDS.has(t))
    .map(stemSymptomToken);
  if (tokensB.length === 0) return false;
  const matched = tokensB.filter((t) => tokensA.has(t)).length;
  return matched >= 2 && matched / tokensB.length >= 0.55;
}

export function isPolicyGapText(text: string): boolean {
  return /\b(warranty policy|policy terms|policy text|policy document|policy wording|warranty booklet|warranty card|warranty terms|warranty document|warranty documentation|warranty coverage terms|written terms|written coverage|terms and conditions|exclusion clauses?|full exclusions?|exclusions?\s+(cannot|could not|not)\s+(be\s+)?(confirm|verif|suppl|provid)|no policy\s+(supplied|provided|attached))\b/i.test(
    text
  );
}

export function resolvePolicyAndInvoiceContext(request: ClaimCopilotRequest) {
  const warranty = request.warranty;
  const classifiedDocs = classifySupportingDocuments(
    request.supportingDocumentRecords,
    request.supportingDocuments,
    warranty
  );
  const purchaseDocs = classifiedDocs.filter((d) => d.role === "purchase_proof");
  const policyDocs = classifiedDocs.filter((d) => d.role === "warranty_policy");
  const serviceDocs = classifiedDocs.filter((d) => d.role === "service_record");

  const warrDocType = warranty?.sourceDocumentType
    ? normalizeDocumentType(warranty.sourceDocumentType)
    : undefined;
  const policyIdMatchesPurchaseDoc = Boolean(
    warranty?.policyDocumentId &&
      (purchaseDocs.some((d) => d.id === warranty.policyDocumentId) ||
        (warranty.sourceDocumentId === warranty.policyDocumentId && isProofOfPurchaseType(warrDocType)))
  );
  const policyRefMatchesPurchaseDoc = Boolean(
    warranty?.warrantyDocumentRef &&
      (purchaseDocs.some(
        (d) => d.fileName.toLowerCase() === warranty.warrantyDocumentRef!.trim().toLowerCase()
      ) ||
        (warranty.sourceDocumentName &&
          warranty.sourceDocumentName.trim().toLowerCase() === warranty.warrantyDocumentRef.trim().toLowerCase() &&
          isProofOfPurchaseType(warrDocType)))
  );
  const isManualWarranty =
    Boolean(warranty) &&
    (warranty?.verificationStatus === "manual_unverified" ||
      (warranty?.entrySource === "manual" && warranty?.hasPolicyDocument !== true && policyDocs.length === 0));
  const isInvoiceWarranty =
    Boolean(warranty) &&
    !isManualWarranty &&
    policyDocs.length === 0 &&
    (warranty?.verificationStatus === "extracted_from_invoice" ||
      isProofOfPurchaseType(warrDocType) ||
      policyIdMatchesPurchaseDoc ||
      policyRefMatchesPurchaseDoc ||
      (warranty?.hasPolicyDocument !== true && purchaseDocs.length > 0));

  // Official verified policy requires either an uploaded policy document or explicit policy verification markers
  // (never infer verified policy from legacy policyTermsExcerpt or invoice-linked policyDocumentId alone).
  const hasVerifiedPolicyDocument =
    policyDocs.length > 0 ||
    (!policyIdMatchesPurchaseDoc &&
      !policyRefMatchesPurchaseDoc &&
      !isInvoiceWarranty &&
      !isManualWarranty &&
      (warranty?.hasPolicyDocument === true ||
        (warranty?.verificationStatus === "verified_policy" &&
          Boolean(warranty?.policyTermsExcerpt?.trim() || warranty?.policyDocumentId))));

  const policyDocExcerpts = policyDocs
    .map((d) => d.extractedWarrantyExcerpt || "")
    .filter(Boolean);
  const verifiedPolicyText = hasVerifiedPolicyDocument
    ? Array.from(
        new Set([
          ...(warranty?.policyTermsExcerpt ? [warranty.policyTermsExcerpt.trim()] : []),
          ...policyDocExcerpts,
        ])
      )
        .filter(Boolean)
        .join(" | ")
    : "";

  const invoiceWarrantyExcerpts = purchaseDocs
    .map((d) => d.extractedWarrantyExcerpt || "")
    .filter(Boolean);
  if (isInvoiceWarranty && warranty) {
    const invoiceFacts = [
      warranty.provider ? `Provider: ${warranty.provider}` : "",
      warranty.durationMonths > 0 ? `Duration: ${warranty.durationMonths} months` : "",
      warranty.startDate ? `Start Date: ${warranty.startDate}` : "",
      warranty.endDate ? `Expiry Date: ${warranty.endDate}` : "",
      warranty.partsCoverage ? `Parts: ${warranty.partsCoverage}` : "",
      warranty.labourCoverage ? `Labour: ${warranty.labourCoverage}` : "",
      warranty.exclusions?.length ? `Exclusions: ${warranty.exclusions.join("; ")}` : "",
      warranty.conditions?.length ? `Conditions: ${warranty.conditions.join("; ")}` : "",
    ].filter(Boolean);
    if (invoiceFacts.length) invoiceWarrantyExcerpts.push(...invoiceFacts);
  }
  const invoiceWarrantyText = Array.from(new Set(invoiceWarrantyExcerpts)).join(" | ").trim();

  return {
    classifiedDocs,
    purchaseDocs,
    policyDocs,
    serviceDocs,
    isManualWarranty,
    isInvoiceWarranty,
    hasVerifiedPolicyDocument,
    verifiedPolicyText,
    invoiceWarrantyText,
    policyRefMatchesPurchaseDoc,
  };
}

/**
 * Sanitizes and validates claim copilot analysis cleanly across invoices,
 * warranty documents, manual entries, newly generated outputs, and saved claims.
 */
export function sanitizeClaimAnalysis(
  analysis: ClaimCopilotAnalysis,
  request: ClaimCopilotRequest
): ClaimCopilotAnalysis {
  const ctx = resolvePolicyAndInvoiceContext(request);
  const {
    classifiedDocs,
    purchaseDocs,
    policyDocs,
    serviceDocs,
    isManualWarranty,
    hasVerifiedPolicyDocument,
    verifiedPolicyText,
    invoiceWarrantyText,
    policyRefMatchesPurchaseDoc,
  } = ctx;

  const isInvoiceWarranty =
    ctx.isInvoiceWarranty ||
    (!ctx.isManualWarranty && policyDocs.length === 0 && purchaseDocs.length > 0);

  const dateRes = resolveEffectiveWarrantyDates({
    warranty: request.warranty,
    product: request.product,
    supportingDocumentRecords: request.supportingDocumentRecords,
  });

  const effectiveWarranty =
    request.warranty ||
    resolveEffectiveWarranty(
      request.product,
      request.warranty,
      undefined,
      undefined
    );

  const warranty = effectiveWarranty;

  const purchaseFileNamesLower = new Set(purchaseDocs.map((d) => d.fileName.trim().toLowerCase()));
  const attachedFileNamesLower = new Set(classifiedDocs.map((d) => d.fileName.trim().toLowerCase()));
  const validPolicyRef =
    policyDocs.length > 0
      ? policyDocs.map((d) => d.fileName).join(", ")
      : hasVerifiedPolicyDocument &&
        warranty?.warrantyDocumentRef?.trim() &&
        !policyRefMatchesPurchaseDoc &&
        !purchaseFileNamesLower.has(warranty.warrantyDocumentRef.trim().toLowerCase())
      ? warranty.warrantyDocumentRef.trim()
      : "";

  const policySourceName = policyDocs[0]?.fileName || validPolicyRef || "Attached warranty document";
  const purchaseSourceName = purchaseDocs[0]?.fileName || warranty?.sourceDocumentName || "Attached proof of purchase";
  const containsPolicyText = Boolean(hasVerifiedPolicyDocument && verifiedPolicyText);
  const actualExclusions = Array.isArray(warranty?.exclusions) ? warranty!.exclusions.filter(Boolean) : [];

  const recordedStart = dateRes.startDate || warranty?.startDate?.trim() || "";
  const recordedEnd =
    dateRes.endDate ||
    warranty?.endDate?.trim() ||
    deriveExpiryYmd(recordedStart, Number(warranty?.durationMonths) || dateRes.durationMonths || 0);
  const endUtc = parseCalendarUtcMs(recordedEnd);
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dateValid = dateRes.dateValid || endUtc !== null;
  const validity: ClaimCopilotAnalysis["warranty_validity"] = !dateValid
    ? "insufficient_information"
    : endUtc! < todayUtc
    ? "expired"
    : "valid";

  const normalizeWs = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const verifiedPolicyQuote = (quote?: string) =>
    Boolean(quote && containsPolicyText && normalizeWs(verifiedPolicyText).includes(normalizeWs(quote)));
  const verifiedInvoiceQuote = (quote?: string) =>
    Boolean(quote && invoiceWarrantyText && normalizeWs(invoiceWarrantyText).includes(normalizeWs(quote)));

  // Compute deduplicated current claim symptoms upfront so Tier 2 & all sections strictly track active symptoms
  const cleanedPrimaryIssue = String(request.reportedProblem || "").trim();
  const uniqueSymptoms: string[] = [];
  for (const sym of Array.isArray(request.symptoms) ? request.symptoms : []) {
    const cleanSym = String(sym || "").trim();
    if (!cleanSym) continue;
    if (cleanedPrimaryIssue && areSymptomsSemanticallySame(cleanedPrimaryIssue, cleanSym)) {
      continue;
    }
    if (uniqueSymptoms.some((existing) => areSymptomsSemanticallySame(existing, cleanSym))) {
      continue;
    }
    uniqueSymptoms.push(cleanSym);
  }
  const activeSymptomConcepts = extractSymptomConcepts(
    [cleanedPrimaryIssue, ...uniqueSymptoms].filter(Boolean).join(" ")
  );
  const { aspectIssueLabel, reasoningIssuePhrase } = buildTier2DefectDescriptors(
    cleanedPrimaryIssue,
    uniqueSymptoms
  );

  // Tier 1: Confirmed Coverage requires verified warranty policy text
  const verifiedCoverage = containsPolicyText
    ? (analysis.coverage_assessment?.confirmed_coverage || [])
        .filter(
          (item) =>
            verifiedPolicyQuote(item.supporting_clause?.exact_supporting_text) &&
            !hasUnrequestedSymptomConcept(`${item.aspect || ""} ${item.reasoning || ""}`, activeSymptomConcepts)
        )
        .map((item) => ({
          ...item,
          supporting_clause: {
            ...item.supporting_clause,
            document_name: item.supporting_clause?.document_name || policySourceName,
            is_verified_clause: true,
            source_type: "uploaded_document" as const,
          },
        }))
    : [];

  // Tier 2: Potential Coverage requires real supporting uploaded evidence (policy quote OR honest invoice-printed term)
  const durationMonths = Number(warranty?.durationMonths) || dateRes.durationMonths || 12;
  const durLabel = `${durationMonths}-month`;
  const invoiceOnlyConditionPrerequisite =
    "Provide official written manufacturer warranty terms and complete provider inspection to confirm eligibility.";
  const buildInvoiceOnlyReasoning = () =>
    `The invoice records a ${durLabel} manufacturer warranty period, so ${reasoningIssuePhrase} may be eligible depending on written policy terms, though the invoice alone does not confirm defect coverage or exclusions.`;

  const potentialCoverageRaw = (analysis.coverage_assessment?.potential_coverage || [])
    .filter((item) => {
      const q = item.supporting_clause?.exact_supporting_text;
      if (containsPolicyText && verifiedPolicyQuote(q)) {
        return !hasUnrequestedSymptomConcept(
          `${item.aspect || ""} ${item.reasoning || ""} ${item.conditions_needed || ""}`,
          activeSymptomConcepts
        );
      }
      if (!containsPolicyText && isInvoiceWarranty && verifiedInvoiceQuote(q)) return true;
      return false;
    })
    .map((item) => {
      const q = item.supporting_clause?.exact_supporting_text;
      const fromPolicy = containsPolicyText && verifiedPolicyQuote(q);

      if (!fromPolicy) {
        const aspectHasStaleSymptom = hasUnrequestedSymptomConcept(
          item.aspect || "",
          activeSymptomConcepts
        );
        const safeAspect =
          !aspectHasStaleSymptom &&
          item.aspect?.trim() &&
          !/\b(no[\s-]+power|battery[\s-]+drain)\b/i.test(item.aspect)
            ? `Recorded ${durLabel} warranty period (${aspectIssueLabel})`
            : `Recorded ${durLabel} warranty period (${aspectIssueLabel})`;

        return {
          aspect: safeAspect,
          reasoning: buildInvoiceOnlyReasoning(),
          conditions_needed: invoiceOnlyConditionPrerequisite,
          supporting_clause: {
            ...item.supporting_clause!,
            document_name: `${purchaseSourceName} (Proof of Purchase)`,
            is_verified_clause: false,
            source_type: "uploaded_document" as const,
            relevance:
              "Printed purchase-date and warranty-duration summary from invoice.",
          },
        };
      }

      const strippedCondition = (item.conditions_needed || "")
        .replace(
          /\(Printed on proof of purchase only; obtain official warranty policy wording to confirm defect terms\.\)/g,
          ""
        )
        .replace(
          /The invoice does not establish defect eligibility or exclusions\./gi,
          ""
        )
        .trim();

      const conditions_needed =
        strippedCondition &&
        normalizeTextKey(strippedCondition) !== normalizeTextKey(item.reasoning || "")
          ? strippedCondition
          : "Complete provider inspection and verify policy prerequisites.";

      const isUnsupportedAssertion =
        /\b(typically a covered manufacturer defect|unless caused by physical or liquid damage)\b/i.test(
          item.reasoning || ""
        ) ||
        /\b(typically covered.*physical or liquid)\b/i.test(item.reasoning || "") ||
        /\b(liquid\s*damage|physical\s*(damage|impact|drop)|unauthorized\s*(software|modification|rooting))\b/i.test(
          item.reasoning || ""
        );

      const reasoning = isUnsupportedAssertion
        ? `Coverage for ${reasoningIssuePhrase} is subject to the verified warranty policy wording and provider inspection.`
        : item.reasoning;

      return {
        ...item,
        reasoning,
        conditions_needed,
        supporting_clause: {
          ...item.supporting_clause!,
          document_name: item.supporting_clause?.document_name || policySourceName,
          is_verified_clause: true,
          source_type: "uploaded_document" as const,
        },
      };
    });

  // Deduplicate invoice-only Tier 2 cards so explanation and disclaimer appear only once
  const potentialCoverage = !containsPolicyText
    ? potentialCoverageRaw.slice(0, 1)
    : potentialCoverageRaw;

  if (potentialCoverage.length === 0 && !containsPolicyText && isInvoiceWarranty && invoiceWarrantyText && warranty) {
    potentialCoverage.push({
      aspect: `Recorded ${durLabel} warranty period (${aspectIssueLabel})`,
      supporting_clause: {
        document_name: `${purchaseSourceName} (Proof of Purchase — Invoice)`,
        page_number: null,
        exact_supporting_text: invoiceWarrantyText,
        is_verified_clause: false,
        source_type: "uploaded_document",
        relevance: "Printed purchase-date and warranty-duration summary from invoice.",
      },
      conditions_needed: invoiceOnlyConditionPrerequisite,
      reasoning: buildInvoiceOnlyReasoning(),
    });
  }

  // Tier 3: Potential Exclusions
  const potentialExclusions = actualExclusions.map((exclusion) => {
    const modelItem = (analysis.coverage_assessment?.potential_exclusions || []).find(
      (item) => item.exclusion_text?.trim().toLowerCase() === exclusion.trim().toLowerCase()
    );
    const hasPolicyCitation =
      containsPolicyText && verifiedPolicyQuote(modelItem?.cited_clause?.exact_supporting_text);
    const hasInvoiceCitation =
      !hasPolicyCitation &&
      isInvoiceWarranty &&
      verifiedInvoiceQuote(modelItem?.cited_clause?.exact_supporting_text);

    return {
      exclusion_text: exclusion,
      cited_clause: hasPolicyCitation
        ? {
            ...modelItem!.cited_clause!,
            document_name: modelItem!.cited_clause?.document_name || policySourceName,
            is_verified_clause: true,
            source_type: "uploaded_document" as const,
          }
        : hasInvoiceCitation
        ? {
            ...modelItem!.cited_clause!,
            document_name: `${purchaseSourceName} (Proof of Purchase)`,
            is_verified_clause: false,
            source_type: "uploaded_document" as const,
          }
        : undefined,
      risk_level: modelItem?.risk_level || ("low" as const),
      why_not_automatic_rejection: isManualWarranty
        ? "This exclusion was entered manually without an attached policy document. Its applicability depends on official provider terms and the inspection findings."
        : "This is a recorded term from the supplied documentation. Its applicability depends on the factual cause of the defect and provider inspection.",
      mitigation_or_clarification:
        "Ask the provider to clarify whether this clause applies to the reported issue based on written policy terms.",
    };
  });

  // Track existing populated fields so we never report present dates/identifiers as missing
  const hasPurchaseDate = Boolean(request.product.purchaseDate?.trim());
  const hasSerial = Boolean(
    request.product.serialNumber?.trim() &&
      !/^(pending[-_\s]?serial|pending[-_\s]?verification|n\/a|na|none|unknown)$/i.test(
        request.product.serialNumber.trim()
      )
  );
  const hasWarrantyProvider = Boolean(warranty?.provider?.trim());
  const hasStartDate = Boolean(recordedStart);

  const isFalseGapText = (text: string): boolean => {
    const t = text.toLowerCase();
    if (hasPurchaseDate && /\b(purchase date|date of purchase|invoice date)\b/.test(t) && /\b(miss|not provided|unknown|absent|unverified|no purchase date)\b/.test(t)) return true;
    if (hasStartDate && /\b(warranty start|start date|commencement)\b/.test(t) && /\b(miss|not provided|unknown|absent|no start date)\b/.test(t)) return true;
    if (dateValid && /\b(expiry date|end date|warranty expir|coverage end|expiration date)\b/.test(t) && /\b(miss|not provided|unknown|absent|no expiry|not verified|unverified|cannot confirm|cannot be established)\b/.test(t)) return true;
    if (hasSerial && /\b(serial number|imei)\b/.test(t) && /\b(miss|not provided|unknown|absent)\b/.test(t)) return true;
    if (hasWarrantyProvider && /\b(warranty provider)\b/.test(t) && /\b(miss|not provided|unknown|absent)\b/.test(t)) return true;
    return false;
  };

  // Tier 4: Unknown Information (consolidated & deduplicated)
  const rawUnknown = Array.isArray(analysis.coverage_assessment?.unknown_information)
    ? analysis.coverage_assessment.unknown_information
    : [];
  const unknownInformation: ClaimCopilotAnalysis["coverage_assessment"]["unknown_information"] = [];
  const seenUnknownKeys = new Set<string>();

  const pushUnknown = (item: { item: string; impact_on_coverage: string; suggested_clarification: string }) => {
    const title = item.item.trim();
    if (!title || isFalseGapText(title)) return;
    const key = normalizeTextKey(title);
    if (!key || seenUnknownKeys.has(key)) return;
    const isPolicyDup =
      !containsPolicyText &&
      isPolicyGapText(title) &&
      unknownInformation.some((u) => isPolicyGapText(u.item));
    if (isPolicyDup) return;
    seenUnknownKeys.add(key);
    unknownInformation.push(item);
  };

  const recordedExpiryNote =
    !containsPolicyText && dateValid && recordedEnd
      ? ` Warranty expiry date: ${recordedEnd} — recorded, but not independently verified against official policy terms.`
      : "";

  if (!containsPolicyText) {
    if (isManualWarranty) {
      pushUnknown({
        item: "Warranty policy terms not supplied (details entered manually).",
        impact_on_coverage:
          `Manually entered warranty dates or notes are not verified policy evidence. Official coverage clauses and exclusions cannot be confirmed without a policy document.${recordedExpiryNote}`,
        suggested_clarification:
          "Upload the official warranty card or policy booklet, or request written warranty terms from the provider.",
      });
    } else if (isInvoiceWarranty) {
      pushUnknown({
        item: "Official warranty policy terms not supplied (only purchase invoice warranty info is available).",
        impact_on_coverage:
          `A purchase invoice establishes purchase and basic printed terms, but full written coverage clauses and exclusions remain unavailable until policy documentation is provided.${recordedExpiryNote}`,
        suggested_clarification:
          "Upload the manufacturer's warranty card or policy booklet, or request official written terms before dispatch.",
      });
    } else {
      pushUnknown({
        item: "Official warranty policy terms not supplied.",
        impact_on_coverage:
          `Coverage clauses, claim conditions, and applicable exclusions cannot be confirmed without policy terms.${recordedExpiryNote}`,
        suggested_clarification:
          "Upload the manufacturer's warranty card or policy booklet, or obtain the written terms from the provider.",
      });
    }
  }

  if (!dateValid) {
    pushUnknown({
      item: "Warranty expiry date is not verified.",
      impact_on_coverage: "Current warranty date validity cannot be established from recorded dates.",
      suggested_clarification: "Check the warranty card, purchase invoice, or provider support portal for coverage dates.",
    });
  }

  for (const u of rawUnknown) {
    if (u?.item) {
      pushUnknown({
        item: u.item,
        impact_on_coverage: u.impact_on_coverage || "Needed to complete claim evaluation.",
        suggested_clarification: u.suggested_clarification || "Confirm with supporting documentation or the provider.",
      });
    }
  }

  const status: ClaimCopilotAnalysis["claim_status"] =
    validity === "expired"
      ? "expired"
      : !containsPolicyText
      ? "insufficient_information"
      : analysis.claim_status || "manual_review_required";

  // Product-category & defect-specific safe actions (never generic appliance boilerplate)
  const safeActions: SafeRecommendedAction[] = buildProductSpecificRecommendedActions(
    {
      category: request.product.category,
      productName: request.product.name,
      brand: request.product.brand,
      reportedProblem: request.reportedProblem,
      symptoms: request.symptoms,
      physicalDamage: request.physicalDamage,
      hasPolicyDocument: containsPolicyText,
      provider: warranty?.provider || request.product.brand,
    },
    analysis.recommended_actions
  );

  // Evidence Checklist: keep Provided, Missing & Required, Recommended, Not Applicable strictly distinct and consolidated
  const evidenceChecklist: EvidenceChecklistItem[] = [];
  const seenChecklistTopics = new Set<string>();

  const pushChecklist = (entry: EvidenceChecklistItem, topicKey: string) => {
    if (seenChecklistTopics.has(topicKey)) return;
    seenChecklistTopics.add(topicKey);
    evidenceChecklist.push(entry);
  };

  if (purchaseDocs.length > 0) {
    pushChecklist(
      {
        item: `Proof of purchase (${purchaseDocs.map((d) => d.fileName).join(", ")})`,
        status: "provided",
        reason: `Provided as ${purchaseDocs.map((d) => d.roleLabel).join(", ")}. Verifies purchase details${isInvoiceWarranty ? " and explicitly printed invoice summary" : ""} only; not an attached manufacturer warranty policy.`,
        required_by_policy: false,
      },
      "purchase_proof"
    );
  }

  if (containsPolicyText) {
    pushChecklist(
      {
        item: policyDocs.length > 0
          ? `Warranty policy document (${policyDocs.map((d) => d.fileName).join(", ")})`
          : validPolicyRef
          ? `Warranty policy document (${validPolicyRef})`
          : "Warranty policy terms excerpt",
        status: "provided",
        reason: `Supplied as official warranty document evidence (${policySourceName}).`,
        required_by_policy: false,
      },
      "policy_document"
    );
  }

  if (serviceDocs.length > 0) {
    pushChecklist(
      {
        item: `Service / diagnostic record (${serviceDocs.map((d) => d.fileName).join(", ")})`,
        status: "provided",
        reason: "Provided as supporting repair or diagnostic documentation.",
        required_by_policy: false,
      },
      "service_record"
    );
  }

  const resolveRequirementTopic = (text: string): string => {
    const lower = text.toLowerCase();
    if (/\b(invoice|receipt|proof of purchase|bill)\b/.test(lower)) return "purchase_proof";
    if (/\b(warranty card|policy|booklet|certificate)\b/.test(lower)) return "policy_document";
    if (/\b(service|diagnostic|repair)\b/.test(lower)) return "service_record";
    return `req_${normalizeTextKey(text)}`;
  };

  const isAttachedFilenameArtifact = (text: string): boolean => {
    const trimmed = text.trim();
    const lower = trimmed.toLowerCase();
    if (attachedFileNamesLower.has(lower)) return true;
    if (warranty?.sourceDocumentName && warranty.sourceDocumentName.trim().toLowerCase() === lower) return true;
    if (/\.(pdf|jpe?g|png|webp|heic)$/i.test(trimmed)) return true;
    return false;
  };

  if (containsPolicyText && warranty) {
    for (const reqDoc of warranty.requiredDocuments || []) {
      const cleanReq = String(reqDoc || "").trim();
      if (!cleanReq || isAttachedFilenameArtifact(cleanReq)) continue;
      const topic = resolveRequirementTopic(cleanReq);
      if (seenChecklistTopics.has(topic)) continue;
      const hasCitation =
        normalizeWs(verifiedPolicyText).includes(normalizeWs(cleanReq)) || Boolean(warranty.claimProcedure);
      if (hasCitation) {
        pushChecklist(
          {
            item: cleanReq,
            status: "missing_and_required",
            reason: "Explicitly listed as required in the attached warranty policy record.",
            required_by_policy: true,
            policy_citation: cleanReq,
          },
          topic
        );
      }
    }

    for (const modelItem of analysis.evidence_checklist || []) {
      if (modelItem?.status !== "missing_and_required" || !modelItem.policy_citation) continue;
      if (!verifiedPolicyQuote(modelItem.policy_citation)) continue;
      if (isAttachedFilenameArtifact(modelItem.item || "")) continue;
      const topic = resolveRequirementTopic(modelItem.item || "");
      pushChecklist(
        {
          item: modelItem.item,
          status: "missing_and_required",
          reason: modelItem.reason || "Mandated by the attached warranty policy document.",
          required_by_policy: true,
          policy_citation: modelItem.policy_citation,
        },
        topic
      );
    }
  }

  if (!seenChecklistTopics.has("purchase_proof")) {
    pushChecklist(
      {
        item: "Purchase invoice or sales receipt (proof of purchase)",
        status: "recommended",
        reason: "Recommended to prove seller, price, and purchase date.",
        required_by_policy: false,
      },
      "purchase_proof"
    );
  }

  if (!seenChecklistTopics.has("policy_document")) {
    pushChecklist(
      {
        item: policyDocs.length > 0
          ? `Warranty policy document (${policyDocs.map((d) => d.fileName).join(", ")})`
          : "Manufacturer warranty policy document (card, booklet, or written terms)",
        status: "recommended",
        reason:
          policyDocs.length > 0
            ? `Policy document attached (${policySourceName}), though full clause text excerpt is not stored yet.`
            : "Not provided. Recommended to verify official coverage clauses, exclusions, and claim procedures.",
        required_by_policy: false,
      },
      "policy_document"
    );
  }

  if (!seenChecklistTopics.has("service_record")) {
    if (
      request.previousRepairs?.trim() &&
      !/^(none|no|n\/a|na)$/i.test(request.previousRepairs.trim())
    ) {
      pushChecklist(
        {
          item: "Previous repair / service receipt",
          status: "recommended",
          reason: `Prior servicing reported ("${request.previousRepairs.trim()}"); attaching job sheets helps clarify repair continuity.`,
          required_by_policy: false,
        },
        "service_record"
      );
    } else {
      pushChecklist(
        {
          item: "Prior third-party repair receipts",
          status: "not_applicable",
          reason: "No previous repairs reported for this claim.",
          required_by_policy: false,
        },
        "service_record"
      );
    }
  }

  pushChecklist(
    {
      item: "Clear defect photos / video & visible serial number label",
      status: "recommended",
      reason: "Helpful to document external condition and defect symptoms before dispatch.",
      required_by_policy: false,
    },
    "defect_media"
  );

  const displayTitle = formatProductTitle(request.product.brand, request.product.name);
  const warrantyDateNote = containsPolicyText
    ? "from attached warranty document"
    : isInvoiceWarranty
    ? "from purchase invoice"
    : isManualWarranty
    ? "customer manual entry — policy document not attached"
    : "not verified";

  const claimBodyLines: string[] = [
    "Dear Customer Support Team,",
    "",
    "I would like to request a warranty assessment for the following product issue:",
    "",
    `Product: ${displayTitle}`,
    `Brand: ${request.product.brand || "Not provided"}`,
    `Model: ${request.product.model || "Not provided"}`,
    `Serial number: ${request.product.serialNumber || "Not provided"}`,
    `Purchase date: ${request.product.purchaseDate || "Not provided"}`,
    `Retailer: ${request.product.retailer || "Not provided"}`,
    `Recorded warranty start date: ${recordedStart ? `${recordedStart} (${warrantyDateNote})` : "Not provided"}`,
    `Recorded warranty expiry date: ${
      recordedEnd
        ? containsPolicyText
          ? `${recordedEnd} (from attached warranty document)`
          : `${recordedEnd} — recorded, but not independently verified against official policy terms.`
        : "Not provided"
    }`,
    `Issue date: ${request.problemDate || "Not provided"}`,
    "",
    "Primary issue reported:",
    cleanedPrimaryIssue || "Not provided",
  ];

  if (uniqueSymptoms.length > 0) {
    claimBodyLines.push("", "Additional symptoms observed:", ...uniqueSymptoms.map((symptom) => `- ${symptom}`));
  }

  const uniqueAttachmentLabels = [
    ...classifiedDocs.map((d) => `${d.fileName} — ${d.roleLabel}`),
    ...(!containsPolicyText && policyDocs.length === 0 ? ["Warranty Policy: Not Provided"] : []),
  ];
  const policyCitationLines = verifiedCoverage.map((item) => {
    const c = item.supporting_clause;
    const pagePart = c.page_number ? ` (Page ${c.page_number})` : "";
    return `- ${c.document_name}${pagePart}: "${c.exact_supporting_text}"`;
  });

  const uniquePurchaseNames = Array.from(new Set(purchaseDocs.map((d) => d.fileName)));
  claimBodyLines.push("", "Supporting documents referenced:");
  claimBodyLines.push(
    `- Proof of purchase: ${uniquePurchaseNames.length > 0 ? uniquePurchaseNames.join(", ") : "Not Provided"}`
  );
  claimBodyLines.push(
    `- Warranty Policy: ${validPolicyRef ? validPolicyRef : "Not Provided"}`
  );
  if (serviceDocs.length > 0) {
    claimBodyLines.push(`- Service / diagnostic record: ${serviceDocs.map((d) => d.fileName).join(", ")}`);
  }
  if (policyCitationLines.length > 0) {
    claimBodyLines.push("Referenced warranty policy wording:", ...policyCitationLines);
  }

  if (!containsPolicyText) {
    claimBodyLines.push(
      "",
      `Policy document note: No separate official warranty policy booklet or card has been supplied with this request. Any warranty duration or dates referenced above come from purchase records or customer entry.${recordedExpiryNote}`
    );
  }

  claimBodyLines.push(
    "",
    "Please confirm the applicable written warranty terms, advise on provider-approved assessment steps, and send written inspection, collection, or return instructions (along with any reference number required by your service team) before I dispatch the product.",
    "",
    "Regards,",
    "Customer"
  );

  const summary =
    validity === "expired"
      ? `The recorded warranty expiry date is ${recordedEnd}. Any assessment depends on provider review and applicable regional consumer rights.`
      : !containsPolicyText
      ? isInvoiceWarranty
        ? "Purchase and invoice-printed warranty facts have been reviewed, but no official warranty policy document has been supplied. Full defect coverage and exclusions remain unconfirmed."
        : isManualWarranty
        ? "Customer-entered product and warranty details were reviewed, though no official warranty policy document was attached to verify coverage terms or exclusions."
        : "The product and purchase details were reviewed, but no official warranty policy document was supplied. Full coverage eligibility is unknown."
      : "The attached warranty policy terms have been reviewed against the reported defect. This is an evidence-based preliminary assessment, not a provider claim decision.";

  const consolidatedEvidenceGaps = deduplicateStringsByMeaning([
    ...(!containsPolicyText ? ["Official warranty policy document (coverage clauses & exclusions)"] : []),
    ...(!dateValid ? ["Verified warranty expiry date"] : []),
    ...(!hasPurchaseDate ? ["Purchase date"] : []),
  ]);

  const consolidatedUncertaintyFactors = deduplicateStringsByMeaning([
    "AI assessment is not a manufacturer or warranty-provider decision.",
    ...(!containsPolicyText
      ? ["Official warranty policy text was not supplied; exclusions cannot be confirmed absent."]
      : []),
    ...(isManualWarranty ? ["Warranty terms rely on manual entry and are unverified against uploaded documents."] : []),
  ]);

  const consolidatedMissingInfo = deduplicateStringsByMeaning([
    ...unknownInformation.map((u) => u.item),
    ...(Array.isArray(analysis.missing_information)
      ? analysis.missing_information.filter((m) => {
          const s = String(m || "");
          if (isFalseGapText(s)) return false;
          if (hasUnrequestedSymptomConcept(s, activeSymptomConcepts)) return false;
          if (!containsPolicyText && isPolicyGapText(s) && unknownInformation.some((u) => isPolicyGapText(u.item))) {
            return false;
          }
          return true;
        })
      : []),
  ]);

  const finalAssessment: FinalAssessment = {
    status,
    overall_reasoning: summary,
    supporting_clauses: verifiedCoverage.map((item) => item.supporting_clause),
    evidence_gaps: consolidatedEvidenceGaps,
    confidence_score: containsPolicyText && dateValid ? 0.72 : isInvoiceWarranty && dateValid ? 0.5 : 0.35,
    uncertainty_factors: consolidatedUncertaintyFactors,
    recommended_actions: safeActions,
    requires_human_verification: true,
    human_verification_reasons: deduplicateStringsByMeaning([
      "Confirm the applicable written warranty terms and obtain written provider-approved inspection, collection, or return instructions (including any required reference number) before dispatch.",
      ...(!containsPolicyText
        ? ["Attach or obtain the manufacturer warranty policy document to verify defect terms and exclusions."]
        : []),
    ]),
  };

  return {
    claim_status: status,
    summary,
    warranty_validity: validity,
    coverage_assessment: {
      confirmed_coverage: verifiedCoverage,
      potential_coverage: potentialCoverage,
      potential_exclusions: potentialExclusions,
      unknown_information: unknownInformation,
    },
    coverage_analysis: {
      covered_aspects: verifiedCoverage.map((item) => item.aspect),
      cited_clauses: verifiedCoverage.map((item) => item.supporting_clause.exact_supporting_text),
      reasoning: verifiedCoverage.length
        ? "Only clauses matched verbatim against an attached warranty policy document are treated as confirmed coverage."
        : "No confirmed policy coverage clause could be verified from uploaded warranty policy text.",
    },
    exclusion_analysis: {
      potential_exclusions: actualExclusions,
      cited_exclusions: potentialExclusions
        .filter((item) => item.cited_clause)
        .map((item) => item.cited_clause!.exact_supporting_text),
      risk_rating: potentialExclusions.some((item) => item.risk_level === "high")
        ? "high"
        : potentialExclusions.length
        ? "medium"
        : "low",
      reasoning: actualExclusions.length
        ? containsPolicyText
          ? "These exclusions come from the attached warranty record. Their applicability depends on the factual cause of the defect."
          : "These exclusions reflect invoice notes or manual entries without a full attached policy handbook; verify official terms."
        : containsPolicyText
        ? "No applicable exclusion clauses were supplied in the saved warranty policy excerpt."
        : "Exclusions cannot be confirmed as absent because no official warranty policy document has been supplied. Generic exclusions were not invented.",
    },
    missing_information: consolidatedMissingInfo,
    follow_up_questions: deduplicateStringsByMeaning(
      (() => {
        const filtered = Array.isArray(analysis.follow_up_questions)
          ? analysis.follow_up_questions
              .map((q) => String(q || "").trim())
              .filter(
                (q) =>
                  q &&
                  !isFalseGapText(q) &&
                  !hasUnrequestedSymptomConcept(q, activeSymptomConcepts)
              )
          : [];
        return filtered.length
          ? filtered
          : [
              !containsPolicyText
                ? "Do you have the manufacturer's warranty card or policy booklet for this product?"
                : "Has the manufacturer or authorised service centre inspected the product?",
              "Has the defect occurred under normal operating conditions without impact or liquid exposure?",
            ];
      })()
    ),
    risk_flags: Array.isArray(analysis.risk_flags)
      ? analysis.risk_flags.filter(
          (r) =>
            r &&
            !hasUnrequestedSymptomConcept(
              `${r.flag || ""} ${r.explanation || ""}`,
              activeSymptomConcepts
            )
        )
      : [],
    recommended_actions: safeActions,
    evidence_checklist: evidenceChecklist,
    claim_draft: {
      subject: `Warranty assessment request: ${displayTitle}`,
      recipient_type: `${warranty?.provider || request.product.brand || "Manufacturer"} or warranty provider support`,
      body: claimBodyLines.join("\n"),
      evidence_attachments_list: uniqueAttachmentLabels,
      requested_resolution:
        "Please inspect the reported issue and confirm the applicable remedy and written return/collection instructions under warranty.",
      legal_basis_summary: containsPolicyText
        ? "Assessment grounded in uploaded warranty terms; subject to provider inspection."
        : "No official warranty policy text was attached; request asks provider to confirm written terms and inspection options.",
    },
    requires_human_verification: true,
    verification_notes:
      "Review and edit this draft. Dates, documents, and symptoms reflect your saved records and uploaded classifications; confirm all details before sending.",
    final_assessment: finalAssessment,
  };
}

function buildEmptyAnalysisShell(claim: ClaimRecord): ClaimCopilotAnalysis {
  return {
    claim_status: claim.copilotAnalysis?.claim_status || "insufficient_information",
    summary: claim.copilotAnalysis?.summary || "",
    warranty_validity: claim.copilotAnalysis?.warranty_validity || "insufficient_information",
    coverage_assessment: claim.copilotAnalysis?.coverage_assessment || {
      confirmed_coverage: [],
      potential_coverage: [],
      potential_exclusions: [],
      unknown_information: [],
    },
    coverage_analysis: claim.copilotAnalysis?.coverage_analysis || {
      covered_aspects: [],
      cited_clauses: [],
      reasoning: "",
    },
    exclusion_analysis: claim.copilotAnalysis?.exclusion_analysis || {
      potential_exclusions: [],
      cited_exclusions: [],
      risk_rating: "low",
      reasoning: "",
    },
    missing_information: claim.copilotAnalysis?.missing_information || [],
    follow_up_questions: claim.copilotAnalysis?.follow_up_questions || [],
    risk_flags: claim.copilotAnalysis?.risk_flags || [],
    recommended_actions: claim.copilotAnalysis?.recommended_actions || [],
    evidence_checklist: claim.copilotAnalysis?.evidence_checklist || [],
    claim_draft: {
      subject: claim.claimDraft?.subject || claim.title,
      recipient_type: claim.claimDraft?.recipient_type || "Manufacturer support",
      body: claim.claimDraft?.body || "",
      evidence_attachments_list: claim.claimDraft?.evidence_attachments_list || [],
      requested_resolution: claim.claimDraft?.requested_resolution || "",
      legal_basis_summary: claim.claimDraft?.legal_basis_summary || "",
    },
    requires_human_verification: true,
    verification_notes: "",
    final_assessment: claim.copilotAnalysis?.final_assessment || {
      status: "insufficient_information",
      overall_reasoning: "",
      supporting_clauses: [],
      evidence_gaps: [],
      confidence_score: 0.35,
      uncertainty_factors: [],
      recommended_actions: [],
      requires_human_verification: true,
      human_verification_reasons: [],
    },
  };
}

function resolveProductForSavedClaim(
  claim: ClaimRecord,
  liveProduct?: ProductItem
): { product: ProductItem; hasResolvedProduct: boolean } {
  const snapshot = claim.productSnapshot;
  if (liveProduct && snapshot) {
    return {
      hasResolvedProduct: true,
      product: {
        ...snapshot,
        ...liveProduct,
        name: liveProduct.name?.trim() || snapshot.name?.trim() || "Product record unavailable",
        brand: liveProduct.brand?.trim() || snapshot.brand?.trim() || "",
        model: liveProduct.model?.trim() || snapshot.model?.trim() || "",
        serialNumber: liveProduct.serialNumber?.trim() || snapshot.serialNumber?.trim() || "",
        category: liveProduct.category?.trim() || snapshot.category?.trim() || "Electronics",
        purchaseDate: liveProduct.purchaseDate?.trim() || snapshot.purchaseDate?.trim() || "",
        retailer: liveProduct.retailer?.trim() || snapshot.retailer?.trim() || "",
        invoiceNumber: liveProduct.invoiceNumber?.trim() || snapshot.invoiceNumber?.trim() || "",
        warrantyId: liveProduct.warrantyId || snapshot.warrantyId,
        documentIds: Array.from(
          new Set([...(snapshot.documentIds || []), ...(liveProduct.documentIds || [])].filter(Boolean))
        ),
      },
    };
  }
  if (liveProduct) {
    return { product: liveProduct, hasResolvedProduct: true };
  }
  if (snapshot) {
    return { product: snapshot, hasResolvedProduct: true };
  }

  // Never fall back to claim.title (which is a claim subject such as "Warranty assessment request: ...")
  return {
    hasResolvedProduct: false,
    product: {
      id: claim.productId,
      userId: claim.userId,
      name: "Product record unavailable",
      brand: "",
      model: "",
      serialNumber: "",
      category: "Electronics",
      purchaseDate: "",
      retailer: "",
      purchasePrice: 0,
      currency: "INR",
      invoiceNumber: "",
      createdAt: claim.createdAt,
      updatedAt: claim.updatedAt,
      status: "pending_verification",
      documentIds: [],
    },
  };
}

function resolveWarrantyForSavedClaim(
  claim: ClaimRecord,
  product: ProductItem,
  explicitWarranty?: WarrantyRecord,
  warranties: WarrantyRecord[] = [],
  documents: UploadedDocument[] = []
): WarrantyRecord | undefined {
  return resolveEffectiveWarranty(
    product,
    explicitWarranty,
    warranties,
    documents,
    claim.warrantySnapshot
  );
}

/**
 * Normalizes a persisted ClaimRecord (including legacy Firestore or demo claims)
 * against current product, warranty, and document metadata (or saved snapshots)
 * for Claim History rendering.
 */
export function normalizeSavedClaimRecord(
  claim: ClaimRecord,
  context: {
    product?: ProductItem;
    products?: ProductItem[];
    warranty?: WarrantyRecord;
    warranties?: WarrantyRecord[];
    documents?: UploadedDocument[];
  }
): {
  analysis: ClaimCopilotAnalysis;
  claimDraft: NonNullable<ClaimRecord["claimDraft"]>;
  linkedDocs: UploadedDocument[];
  product: ProductItem;
  warranty?: WarrantyRecord;
  hasResolvedProduct: boolean;
} {
  const liveProduct =
    context.product || (context.products || []).find((p) => p.id === claim.productId);
  const { product, hasResolvedProduct } = resolveProductForSavedClaim(claim, liveProduct);
  const warranty = resolveWarrantyForSavedClaim(
    claim,
    product,
    context.warranty,
    context.warranties || [],
    context.documents || []
  );

  const linkedDocs = getLinkedDocumentsForProduct(
    context.documents || [],
    product,
    warranty
  );

  const sanitized = sanitizeClaimAnalysis(buildEmptyAnalysisShell(claim), {
    product,
    warranty,
    reportedProblem: claim.reportedProblem,
    problemDate: claim.problemDate,
    symptoms: Array.isArray(claim.symptoms) ? claim.symptoms : [],
    previousRepairs: claim.previousRepairs,
    physicalDamage: claim.physicalDamage,
    supportingDocumentRecords: linkedDocs.map((d) => ({
      id: d.id,
      fileName: d.fileName,
      documentType: resolveEffectiveDocumentType(d, warranty),
      extractionResult: d.extractionResult,
    })),
  });

  return {
    analysis: sanitized,
    claimDraft: sanitized.claim_draft,
    linkedDocs,
    product,
    warranty,
    hasResolvedProduct,
  };
}
