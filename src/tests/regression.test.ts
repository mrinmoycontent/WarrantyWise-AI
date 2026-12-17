/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { terminate } from "firebase/firestore";
import { db } from "../services/firebase.ts";
import { createServerApp } from "../../server/app.ts";
import { createApiRouter } from "../../server/apiRouter.ts";
import {
  inspectCameraEnvironment,
  mapCameraErrorDetails,
  requestBestCameraStream,
  stopMediaStreamTracks,
} from "../utils/cameraSupport.ts";
import { PDFDocument } from "pdf-lib";
import { buildClaimReportData, generateClaimReportPdf } from "../utils/claimReportPdf.ts";
import {
  parseLocalDateYmd,
  calculateDaysUntilExpiry,
  resolveExpiryMilestone,
  reconcileWarrantyExpiryNotifications,
} from "../utils/warrantyExpiryAlerts.ts";

if (typeof globalThis.localStorage === "undefined") {
  const store = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) || null,
    setItem: (key: string, val: string) => store.set(key, String(val)),
    removeItem: (key: string) => store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] || null,
    get length() {
      return store.size;
    },
  } as Storage;
}

import {
  deriveWarrantyExpiryDate,
  isLeapYear,
  getDaysInMonth,
  findMatchingExistingProduct,
  isWarrantyPolicyVerified,
  resolveEffectiveWarrantyDates,
  resolveEffectiveWarranty,
} from "../utils/warrantyExtraction.ts";

import {
  deriveExpiryYmd,
  areSymptomsSemanticallySame,
  deduplicateStringsByMeaning,
  normalizeSavedClaimRecord,
  sanitizeClaimAnalysis,
} from "../utils/claimSanitizer.ts";

import {
  classifySupportingDocuments,
  getLinkedDocumentsForProduct,
} from "../utils/documentClassification.ts";

import {
  parseSafeApiResponse,
  ApiClientError,
} from "../services/apiClient.ts";

import {
  clearClaimsAsync,
  getClaims,
  saveClaim,
  getProducts,
  saveProduct,
  deleteDocumentAsync,
  clearSessionBrowserCache,
  getDocuments,
  saveDocument,
  getWarranties,
  saveWarranty,
  setDemoMode,
  getUserProfile,
} from "../services/storageService.ts";

import { maskPersonalDataForAi } from "../../server/piiMinimizer.ts";
import { sanitizeExtractionResult } from "../../server/geminiService.ts";

import type {
  ProductItem,
  ClaimRecord,
  WarrantyRecord,
  UploadedDocument,
  ClaimCopilotAnalysis,
  DocumentExtractionResult,
} from "../types/warranty.ts";

describe("Universal Warranty Date Calculations & Month-End Clamping", () => {
  test("Leap year detection works accurately", () => {
    assert.equal(isLeapYear(2024), true);
    assert.equal(isLeapYear(2020), true);
    assert.equal(isLeapYear(2000), true);
    assert.equal(isLeapYear(2025), false);
    assert.equal(isLeapYear(2026), false);
    assert.equal(isLeapYear(2100), false);
  });

  test("Days in month are accurate for leap and non-leap years", () => {
    assert.equal(getDaysInMonth(2024, 2), 29);
    assert.equal(getDaysInMonth(2025, 2), 28);
    assert.equal(getDaysInMonth(2026, 4), 30);
    assert.equal(getDaysInMonth(2026, 1), 31);
    assert.equal(getDaysInMonth(2026, 8), 31);
    assert.equal(getDaysInMonth(2026, 9), 30);
  });

  test("Inclusive anniversary convention: 2026-10-15 + 12 months = 2027-10-14", () => {
    const end = deriveWarrantyExpiryDate("2026-10-15", 12);
    assert.equal(end, "2027-10-14");
    assert.equal(deriveExpiryYmd("2026-10-15", 12), "2027-10-14");
  });

  test("Leap year handling: 2024-02-29 + 12 months = 2025-02-28", () => {
    const end = deriveWarrantyExpiryDate("2024-02-29", 12);
    assert.equal(end, "2025-02-28");
  });

  test("Month-end clamping: 2024-01-31 + 1 month = 2024-02-29 (leap year)", () => {
    const end = deriveWarrantyExpiryDate("2024-01-31", 1);
    assert.equal(end, "2024-02-29");
  });

  test("Month-end clamping: 2025-01-31 + 1 month = 2025-02-28 (non-leap year)", () => {
    const end = deriveWarrantyExpiryDate("2025-01-31", 1);
    assert.equal(end, "2025-02-28");
  });

  test("Month-end clamping: 2026-08-31 + 1 month = 2026-09-30 (prevents JS Date rollover to Oct 1)", () => {
    const end = deriveWarrantyExpiryDate("2026-08-31", 1);
    assert.equal(end, "2026-09-30");
  });

  test("First of month inclusive convention: 2026-01-01 + 12 months = 2026-12-31", () => {
    const end = deriveWarrantyExpiryDate("2026-01-01", 12);
    assert.equal(end, "2026-12-31");
  });
});

describe("Duplicate Product Prevention & Conservative Matching", () => {
  const existingVault: ProductItem[] = [
    {
      id: "prod_1",
      userId: "user_test",
      name: "Galaxy S24 Ultra",
      brand: "Samsung",
      model: "SM-S928B",
      serialNumber: "R5CW10ABCDE",
      category: "Mobile",
      purchaseDate: "2024-03-15",
      retailer: "Samsung Official Store",
      purchasePrice: 129999,
      currency: "INR",
      invoiceNumber: "INV-2024-8891",
      createdAt: "2024-03-15T10:00:00Z",
      updatedAt: "2024-03-15T10:00:00Z",
      status: "active",
      documentIds: [],
    },
    {
      id: "prod_2",
      userId: "user_test",
      name: "Bravia 4K OLED",
      brand: "Sony",
      model: "XR-65A80L",
      serialNumber: "PENDING-SERIAL",
      category: "TV & Home Entertainment",
      purchaseDate: "2024-06-20",
      retailer: "Croma Electronics",
      purchasePrice: 184990,
      currency: "INR",
      invoiceNumber: "",
      createdAt: "2024-06-20T10:00:00Z",
      updatedAt: "2024-06-20T10:00:00Z",
      status: "active",
      documentIds: [],
    },
  ];

  test("Matches existing product by exact serial number", () => {
    const match = findMatchingExistingProduct(existingVault, {
      serialNumber: "R5CW10ABCDE",
      brand: "Samsung",
    });
    assert.ok(match);
    assert.equal(match.id, "prod_1");
  });

  test("Matches existing product by brand + invoice number", () => {
    const match = findMatchingExistingProduct(existingVault, {
      invoiceNumber: "INV-2024-8891",
      brand: "Samsung",
      serialNumber: "PENDING-SERIAL",
    });
    assert.ok(match);
    assert.equal(match.id, "prod_1");
  });

  test("Matches conservative multi-attribute when serial and invoice are absent", () => {
    const match = findMatchingExistingProduct(existingVault, {
      brand: "Sony",
      model: "XR-65A80L",
      purchaseDate: "2024-06-20",
      serialNumber: "",
      invoiceNumber: "",
    });
    assert.ok(match);
    assert.equal(match.id, "prod_2");
  });

  test("Does not match unrelated products", () => {
    const match = findMatchingExistingProduct(existingVault, {
      brand: "Apple",
      model: "iPhone 16 Pro",
      purchaseDate: "2024-09-20",
    });
    assert.equal(match, undefined);
  });
});

describe("Claim Copilot Product Context & Product Name Resolution", () => {
  test("Never substitutes claim.title for product name when product is unavailable", () => {
    const orphanedClaim: ClaimRecord = {
      id: "claim_orphaned_1",
      productId: "non_existent_prod",
      userId: "user_test",
      title: "Warranty assessment request: Samsung Galaxy S24 Ultra",
      reportedProblem: "Display flickering",
      problemDate: "2026-05-10",
      symptoms: ["Screen flicker"],
      status: "insufficient_information",
      userApproved: false,
      submissionDate: "2026-05-10T10:00:00Z",
      createdAt: "2026-05-10T10:00:00Z",
      updatedAt: "2026-05-10T10:00:00Z",
    };

    const normalized = normalizeSavedClaimRecord(orphanedClaim, { products: [], warranties: [] });
    assert.equal(normalized.hasResolvedProduct, false);
    assert.equal(normalized.product.name, "Product record unavailable");
    assert.notEqual(normalized.product.name, orphanedClaim.title);
  });

  test("Uses productSnapshot from saved claim if active product is missing", () => {
    const snapshotClaim: ClaimRecord = {
      id: "claim_snapshot_1",
      productId: "deleted_prod_1",
      userId: "user_test",
      title: "Warranty assessment request: Dell XPS 15",
      reportedProblem: "Battery swelling",
      problemDate: "2026-07-01",
      symptoms: ["Battery issue"],
      status: "insufficient_information",
      productSnapshot: {
        id: "deleted_prod_1",
        userId: "user_test",
        name: "Dell XPS 15 9530",
        brand: "Dell",
        model: "XPS 9530",
        serialNumber: "8HK30X2",
        category: "Computing",
        purchaseDate: "2023-11-10",
        retailer: "Dell India Online",
        purchasePrice: 219000,
        currency: "INR",
        invoiceNumber: "DEL-9921",
        createdAt: "2023-11-10T10:00:00Z",
        updatedAt: "2023-11-10T10:00:00Z",
        status: "active",
        documentIds: [],
      },
      userApproved: false,
      submissionDate: "2026-07-01T10:00:00Z",
      createdAt: "2026-07-01T10:00:00Z",
      updatedAt: "2026-07-01T10:00:00Z",
    };

    const normalized = normalizeSavedClaimRecord(snapshotClaim, { products: [], warranties: [] });
    assert.equal(normalized.hasResolvedProduct, true);
    assert.equal(normalized.product.name, "Dell XPS 15 9530");
    assert.equal(normalized.product.serialNumber, "8HK30X2");
  });
});

describe("Claim Letter & Evidence Classification Sanitization", () => {
  const dummyProduct: ProductItem = {
    id: "p_test_1",
    userId: "u1",
    name: "Pixel 9 Pro",
    brand: "Google",
    model: "G2YBB",
    serialNumber: "3A291JEHN0021",
    category: "Mobile",
    purchaseDate: "2024-10-15",
    retailer: "Google Store India",
    purchasePrice: 109999,
    currency: "INR",
    invoiceNumber: "GS-IND-8831",
    createdAt: "2024-10-15T00:00:00Z",
    updatedAt: "2024-10-15T00:00:00Z",
    status: "active",
    documentIds: ["doc_invoice_1"],
  };

  const invoiceDoc: UploadedDocument = {
    id: "doc_invoice_1",
    productId: "p_test_1",
    userId: "u1",
    fileName: "Google_Store_Invoice_8831.pdf",
    fileSize: 102400,
    fileDataUrl: "",
    verifiedByUser: true,
    mimeType: "application/pdf",
    documentType: "invoice",
    uploadedAt: "2024-10-15T00:00:00Z",
  };

  test("Proof of purchase is listed once, and Warranty Policy: Not Provided is shown when policy doc is absent", () => {
    const invoiceWarranty: WarrantyRecord = {
      id: "w_test_1",
      productId: "p_test_1",
      userId: "u1",
      provider: "Google India Pvt Ltd",
      warrantyType: "manufacturer",
      durationMonths: 12,
      startDate: "2024-10-15",
      endDate: "2025-10-14",
      commencementBasis: "purchase_date",
      partsCoverage: "Hardware defects",
      labourCoverage: "Authorised service centre",
      exclusions: [],
      conditions: [],
      claimProcedure: "",
      requiredDocuments: [],
      serviceContacts: {},
      hasPolicyDocument: false,
      verificationStatus: "extracted_from_invoice",
      sourceDocumentId: "doc_invoice_1",
      sourceDocumentName: "Google_Store_Invoice_8831.pdf",
      sourceDocumentType: "invoice",
      createdAt: "2024-10-15T00:00:00Z",
      updatedAt: "2024-10-15T00:00:00Z",
    };

    const analysis = sanitizeClaimAnalysis(
      {
        claim_status: "potentially_covered",
        summary: "Preliminary check",
        warranty_validity: "valid",
        coverage_assessment: {
          confirmed_coverage: [],
          potential_coverage: [],
          potential_exclusions: [],
          unknown_information: [],
        },
        coverage_analysis: {
          covered_aspects: [],
          cited_clauses: [],
          reasoning: "Test",
        },
        exclusion_analysis: {
          potential_exclusions: [],
          cited_exclusions: [],
          risk_rating: "low",
          reasoning: "Test",
        },
        missing_information: [],
        follow_up_questions: [],
        risk_flags: [],
        recommended_actions: [],
        evidence_checklist: [],
        claim_draft: {
          subject: "Test",
          recipient_type: "Test",
          body: "Test",
          evidence_attachments_list: [],
          requested_resolution: "Test",
          legal_basis_summary: "Test",
        },
        requires_human_verification: true,
        verification_notes: "Test",
        final_assessment: {
          status: "potentially_covered",
          overall_reasoning: "Test",
          supporting_clauses: [],
          evidence_gaps: [],
          confidence_score: 0.5,
          uncertainty_factors: [],
          recommended_actions: [],
          requires_human_verification: true,
          human_verification_reasons: [],
        },
      },
      {
        product: dummyProduct,
        warranty: invoiceWarranty,
        reportedProblem: "Device will not power on or charge",
        problemDate: "2025-05-10",
        symptoms: ["No power", "Won't turn on", "Screen stays black"],
        supportingDocuments: [invoiceDoc.id],
        supportingDocumentRecords: [
          {
            id: invoiceDoc.id,
            fileName: invoiceDoc.fileName,
            documentType: "invoice",
          },
        ],
      }
    );

    // Enforce single listing under Proof of purchase
    const body = analysis.claim_draft.body;
    assert.match(body, /- Proof of purchase: Google_Store_Invoice_8831\.pdf/);
    // Enforce Warranty Policy: Not Provided
    assert.match(body, /- Warranty Policy: Not Provided/);
    assert.ok(analysis.claim_draft.evidence_attachments_list.includes("Warranty Policy: Not Provided"));

    // Verify 0 potential exclusions when no policy document exists (does not fabricate generic exclusions)
    assert.equal(analysis.coverage_assessment.potential_exclusions.length, 0);

    // Verify policyVerified returns false when only invoice is present
    const isPolicyVerified = isWarrantyPolicyVerified(invoiceWarranty, [invoiceDoc]);
    assert.equal(isPolicyVerified, false);
  });

  test("Semantic deduplication suppresses duplicate symptom concepts", () => {
    assert.equal(
      areSymptomsSemanticallySame("Device will not power on", "No power"),
      true
    );
    assert.equal(
      areSymptomsSemanticallySame("Screen won't turn on", "Won't power on"),
      true
    );
    assert.equal(
      areSymptomsSemanticallySame("Battery draining fast", "Battery draining quickly"),
      true
    );
    assert.equal(
      areSymptomsSemanticallySame("Screen won't turn on", "Microphone not working"),
      false
    );

    // Test symptom filtering logic as performed by Claim Copilot:
    const primaryIssue = "Device will not power on or charge";
    const rawSymptoms = ["No power", "Won't turn on", "Screen flicker", "Display glitch"];
    const filteredSymptoms: string[] = [];
    for (const s of rawSymptoms) {
      if (areSymptomsSemanticallySame(primaryIssue, s)) continue;
      if (filteredSymptoms.some((existing) => areSymptomsSemanticallySame(existing, s))) continue;
      filteredSymptoms.push(s);
    }
    // "No power" & "Won't turn on" match primary issue; "Display glitch" matches "Screen flicker". Only 1 distinct symptom remains!
    assert.equal(filteredSymptoms.length, 1);
    assert.equal(filteredSymptoms[0], "Screen flicker");
  });
});

describe("API Client Response Parsing & Error Handling", () => {
  test("Rejects HTML error pages with API_ROUTING_ERROR and does not parse as JSON", async () => {
    const htmlResponse = new Response("<!doctype html><html><body>Error</body></html>", {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });

    await assert.rejects(
      async () => {
        await parseSafeApiResponse(htmlResponse, "Endpoint failed");
      },
      (err: unknown) => {
        assert.ok(err instanceof ApiClientError);
        assert.equal(err.code, "API_ROUTING_ERROR");
        assert.match(err.message, /returned an HTML page instead of JSON/);
        return true;
      }
    );
  });

  test("Parses valid JSON response without error", async () => {
    const jsonResponse = new Response(
      JSON.stringify({
        data: { success: true, count: 42 },
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }
    );

    const result = await parseSafeApiResponse<{ success: boolean; count: number }>(
      jsonResponse,
      "Failed to read"
    );
    assert.deepEqual(result, { success: true, count: 42 });
  });
});

describe("Tier 2 Potential Coverage Sanitization & Disclaimer Deduplication", () => {
  const dummyProduct: ProductItem = {
    id: "p_test_t2",
    userId: "u1",
    name: "Smartphone Handset",
    brand: "BrandX",
    model: "BX-100",
    serialNumber: "SN-998811",
    category: "Mobile",
    purchaseDate: "2024-01-10",
    retailer: "Retail Store",
    purchasePrice: 49999,
    currency: "INR",
    invoiceNumber: "INV-9988",
    createdAt: "2024-01-10T00:00:00Z",
    updatedAt: "2024-01-10T00:00:00Z",
    status: "active",
    documentIds: ["doc_inv_t2"],
  };

  const invoiceDoc: UploadedDocument = {
    id: "doc_inv_t2",
    productId: "p_test_t2",
    userId: "u1",
    fileName: "Tax_Invoice.pdf",
    fileSize: 50000,
    fileDataUrl: "",
    verifiedByUser: true,
    mimeType: "application/pdf",
    documentType: "invoice",
    uploadedAt: "2024-01-10T00:00:00Z",
  };

  const invoiceWarranty: WarrantyRecord = {
    id: "w_test_t2",
    productId: "p_test_t2",
    userId: "u1",
    provider: "BrandX",
    warrantyType: "manufacturer",
    durationMonths: 12,
    startDate: "2024-01-10",
    endDate: "2025-01-09",
    commencementBasis: "purchase_date",
    partsCoverage: "Parts covered",
    labourCoverage: "Labour covered",
    exclusions: [],
    conditions: [],
    claimProcedure: "",
    requiredDocuments: [],
    serviceContacts: {},
    hasPolicyDocument: false,
    verificationStatus: "extracted_from_invoice",
    sourceDocumentId: "doc_inv_t2",
    sourceDocumentName: "Tax_Invoice.pdf",
    sourceDocumentType: "invoice",
    createdAt: "2024-01-10T00:00:00Z",
    updatedAt: "2024-01-10T00:00:00Z",
  };

  test("Replaces unsupported 'No Power is typically a covered manufacturer defect unless caused by physical or liquid damage' assertion", () => {
    const analysis = sanitizeClaimAnalysis(
      {
        claim_status: "potentially_covered",
        summary: "Preliminary review",
        warranty_validity: "valid",
        coverage_assessment: {
          confirmed_coverage: [],
          potential_coverage: [
            {
              aspect: "No Power Defect",
              reasoning: "No Power is typically a covered manufacturer defect unless caused by physical or liquid damage.",
              conditions_needed: "Prerequisites needed",
              supporting_clause: {
                document_name: "Tax_Invoice.pdf",
                exact_supporting_text: "12 months warranty",
                is_verified_clause: false,
                source_type: "uploaded_document",
                relevance: "Invoice warranty statement",
              },
            },
          ],
          potential_exclusions: [],
          unknown_information: [],
        },
        coverage_analysis: { covered_aspects: [], cited_clauses: [], reasoning: "Test" },
        exclusion_analysis: { potential_exclusions: [], cited_exclusions: [], risk_rating: "low", reasoning: "Test" },
        missing_information: [],
        follow_up_questions: [],
        risk_flags: [],
        recommended_actions: [],
        evidence_checklist: [],
        claim_draft: { subject: "Test", recipient_type: "Test", body: "Test", evidence_attachments_list: [], requested_resolution: "Test", legal_basis_summary: "Test" },
        requires_human_verification: true,
        verification_notes: "Test",
        final_assessment: { status: "potentially_covered", overall_reasoning: "Test", supporting_clauses: [], evidence_gaps: [], confidence_score: 0.5, uncertainty_factors: [], recommended_actions: [], requires_human_verification: true, human_verification_reasons: [] },
      },
      {
        product: dummyProduct,
        warranty: invoiceWarranty,
        reportedProblem: "Device will not turn on",
        problemDate: "2024-06-15",
        symptoms: ["No power"],
        supportingDocuments: [invoiceDoc.id],
        supportingDocumentRecords: [{ id: invoiceDoc.id, fileName: invoiceDoc.fileName, documentType: "invoice" }],
      }
    );

    const pc = analysis.coverage_assessment.potential_coverage;
    assert.equal(pc.length, 1);
    assert.equal(
      pc[0].reasoning,
      "The invoice records a 12-month manufacturer warranty period, so the reported no-power defect may be eligible depending on written policy terms, though the invoice alone does not confirm defect coverage or exclusions."
    );
    // Concise non-repetitive prerequisite without repeating the invoice disclaimer or explanation
    assert.equal(
      pc[0].conditions_needed,
      "Provide official written manufacturer warranty terms and complete provider inspection to confirm eligibility."
    );
    assert.ok(!pc[0].conditions_needed.includes("liquid"));
    assert.ok(!pc[0].conditions_needed.includes("physical"));
    assert.ok(!pc[0].conditions_needed.includes("unauthorized"));
  });
});

describe("Deterministic Acceptance Tests — Tier 2 Neutral Condition & Tier 4 Expiry Date Recovery", () => {
  const invoiceDoc: UploadedDocument = {
    id: "doc_inv_det",
    productId: "prod_det_1",
    userId: "user_test",
    fileName: "Tax_Invoice_2026.pdf",
    fileSize: 105000,
    fileDataUrl: "",
    verifiedByUser: true,
    mimeType: "application/pdf",
    documentType: "invoice",
    uploadedAt: "2026-10-15T00:00:00Z",
    extractionResult: {
      document_type: "invoice",
      product_name: "Samsung Galaxy S24",
      brand: "Samsung",
      purchase_date: "2026-10-15",
      warranty: {
        provider: "Samsung",
        duration_months: 12,
        start_date: "2026-10-15",
        end_date: "2027-10-14",
      },
    } as unknown as DocumentExtractionResult,
  };

  const productWithInvoice: ProductItem = {
    id: "prod_det_1",
    userId: "user_test",
    name: "Samsung Galaxy S24",
    brand: "Samsung",
    model: "SM-S921B",
    serialNumber: "SN-S24-DET-01",
    category: "Mobile",
    purchaseDate: "2026-10-15",
    retailer: "Retailer",
    purchasePrice: 79999,
    currency: "INR",
    invoiceNumber: "INV-DET-01",
    createdAt: "2026-10-15T00:00:00Z",
    updatedAt: "2026-10-15T00:00:00Z",
    status: "active",
    documentIds: [invoiceDoc.id],
  };

  const recordedWarranty: WarrantyRecord = {
    id: "warr_det_1",
    productId: "prod_det_1",
    userId: "user_test",
    provider: "Samsung",
    warrantyType: "manufacturer",
    durationMonths: 12,
    startDate: "2026-10-15",
    endDate: "2027-10-14",
    commencementBasis: "purchase_date",
    partsCoverage: "Standard parts coverage",
    labourCoverage: "Standard labour coverage",
    exclusions: [],
    conditions: [],
    claimProcedure: "Contact provider",
    requiredDocuments: ["Invoice"],
    serviceContacts: {},
    hasPolicyDocument: false,
    verificationStatus: "extracted_from_invoice",
    sourceDocumentId: invoiceDoc.id,
    sourceDocumentName: invoiceDoc.fileName,
    sourceDocumentType: "invoice",
    createdAt: "2026-10-15T00:00:00Z",
    updatedAt: "2026-10-15T00:00:00Z",
  };

  test("Invoice-only 12-month warranty with recorded dates & missing policy document produces neutral Tier 2 and no false expiry gap", () => {
    // Model generated dirty analysis with unsupported exclusions and liquid/software assumptions
    const dirtyModelAnalysis: ClaimCopilotAnalysis = {
      claim_status: "potentially_covered",
      summary: "Model summary",
      warranty_validity: "valid",
      coverage_assessment: {
        confirmed_coverage: [],
        potential_coverage: [
          {
            aspect: "No Power Issue",
            reasoning: "No Power is typically a covered manufacturer defect unless caused by physical or liquid damage.",
            conditions_needed: "Device must not have liquid damage, physical impact, or unauthorized software modifications.",
            supporting_clause: {
              document_name: "Tax_Invoice_2026.pdf",
              exact_supporting_text: "12 months warranty",
              is_verified_clause: false,
              source_type: "uploaded_document",
              relevance: "Invoice warranty note",
            },
          },
        ],
        potential_exclusions: [
          {
            exclusion_text: "Liquid damage and unauthorized software modification",
            risk_level: "high",
            why_not_automatic_rejection: "Must verify facts",
            mitigation_or_clarification: "Provide inspection report",
          },
        ],
        unknown_information: [
          {
            item: "Warranty expiry date is not verified",
            impact_on_coverage: "Unknown expiry",
            suggested_clarification: "Check expiry",
          },
        ],
      },
      coverage_analysis: { covered_aspects: [], cited_clauses: [], reasoning: "Test" },
      exclusion_analysis: { potential_exclusions: [], cited_exclusions: [], risk_rating: "low", reasoning: "Test" },
      missing_information: ["Warranty expiry date is not verified"],
      follow_up_questions: [],
      risk_flags: [],
      recommended_actions: [],
      evidence_checklist: [],
      claim_draft: { subject: "Test", recipient_type: "Test", body: "Test", evidence_attachments_list: [], requested_resolution: "Test", legal_basis_summary: "Test" },
      requires_human_verification: true,
      verification_notes: "Test",
      final_assessment: { status: "potentially_covered", overall_reasoning: "Test", supporting_clauses: [], evidence_gaps: [], confidence_score: 0.5, uncertainty_factors: [], recommended_actions: [], requires_human_verification: true, human_verification_reasons: [] },
    };

    const sanitized = sanitizeClaimAnalysis(dirtyModelAnalysis, {
      product: productWithInvoice,
      warranty: recordedWarranty,
      reportedProblem: "Phone will not turn on / No power",
      problemDate: "2027-01-10",
      symptoms: ["No power"],
      supportingDocuments: [invoiceDoc.id],
      supportingDocumentRecords: [{ id: invoiceDoc.id, fileName: invoiceDoc.fileName, documentType: "invoice" }],
    });

    // 1. One neutral Tier 2 condition
    const pc = sanitized.coverage_assessment.potential_coverage;
    assert.equal(pc.length, 1);
    assert.equal(
      pc[0].conditions_needed,
      "Provide official written manufacturer warranty terms and complete provider inspection to confirm eligibility."
    );

    // 2. No unsupported exclusion assumptions
    assert.ok(!pc[0].conditions_needed.includes("liquid"));
    assert.ok(!pc[0].conditions_needed.includes("physical"));
    assert.ok(!pc[0].conditions_needed.includes("unauthorized"));
    assert.ok(!pc[0].reasoning.includes("liquid"));
    assert.ok(!pc[0].reasoning.includes("physical"));
    assert.equal(sanitized.coverage_assessment.potential_exclusions.length, 0);

    // 3. Exactly one missing-policy Tier 4 item
    const unknownItems = sanitized.coverage_assessment.unknown_information;
    assert.equal(unknownItems.length, 1);
    assert.equal(
      unknownItems[0].item,
      "Official warranty policy terms not supplied (only purchase invoice warranty info is available)."
    );

    // 4. No false expiry-date gap
    assert.ok(!unknownItems.some((u) => u.item.toLowerCase().includes("expiry")));
    assert.ok(!sanitized.final_assessment.evidence_gaps.some((g) => g.toLowerCase().includes("expiry")));

    // 5. Correct recorded expiry note
    assert.match(
      unknownItems[0].impact_on_coverage,
      /2027-10-14 — recorded, but not independently verified against official policy terms\./
    );
    assert.match(
      sanitized.claim_draft.body,
      /Recorded warranty expiry date: 2027-10-14 — recorded, but not independently verified against official policy terms\./
    );
  });

  test("Invoice excerpt available when WarrantyRecord is temporarily unresolved", () => {
    // WarrantyRecord is undefined, but invoice document has extracted warranty information
    const dates = resolveEffectiveWarrantyDates({
      warranty: undefined,
      product: productWithInvoice,
      supportingDocumentRecords: [
        {
          id: invoiceDoc.id,
          fileName: invoiceDoc.fileName,
          documentType: "invoice",
          extractedWarrantyExcerpt:
            "Provider: Samsung | Duration: 12 months | Start Date: 2026-10-15 | Expiry Date: 2027-10-14",
        },
      ],
    });

    assert.equal(dates.startDate, "2026-10-15");
    assert.equal(dates.endDate, "2027-10-14");
    assert.equal(dates.durationMonths, 12);
    assert.equal(dates.dateValid, true);

    const effective = resolveEffectiveWarranty(
      productWithInvoice,
      undefined,
      [],
      [invoiceDoc]
    );
    assert.ok(effective);
    assert.equal(effective?.startDate, "2026-10-15");
    assert.equal(effective?.endDate, "2027-10-14");
    assert.equal(effective?.durationMonths, 12);
  });

  test("Saved Claim History with a warranty snapshot recovers resolved dates", () => {
    const historicalClaim: ClaimRecord = {
      id: "claim_hist_1",
      productId: productWithInvoice.id,
      userId: productWithInvoice.userId,
      title: "Warranty assessment request: Samsung Galaxy S24",
      reportedProblem: "Device will not power on",
      problemDate: "2027-01-10",
      symptoms: ["No power"],
      status: "insufficient_information",
      warrantySnapshot: recordedWarranty,
      userApproved: false,
      submissionDate: "2027-01-10T00:00:00Z",
      createdAt: "2027-01-10T00:00:00Z",
      updatedAt: "2027-01-10T00:00:00Z",
    };

    // No live warranty passed in context; only snapshot
    const normalized = normalizeSavedClaimRecord(historicalClaim, {
      product: productWithInvoice,
      warranties: [],
      documents: [invoiceDoc],
    });

    assert.ok(normalized.warranty);
    assert.equal(normalized.warranty?.startDate, "2026-10-15");
    assert.equal(normalized.warranty?.endDate, "2027-10-14");
    assert.equal(normalized.analysis.warranty_validity, "valid");

    // No false expiry gap in unknown_information
    const unknown = normalized.analysis.coverage_assessment.unknown_information;
    assert.ok(!unknown.some((u) => u.item.toLowerCase().includes("expiry")));
  });

  test("Manual warranty date preservation derives inclusive anniversary correctly", () => {
    const manualWarranty: WarrantyRecord = {
      ...recordedWarranty,
      id: "warr_manual_1",
      startDate: "2026-05-01",
      endDate: "",
      durationMonths: 24,
      entrySource: "manual",
      verificationStatus: "manual_unverified",
      hasPolicyDocument: false,
    };

    const res = resolveEffectiveWarrantyDates({
      warranty: manualWarranty,
      product: productWithInvoice,
    });

    assert.equal(res.startDate, "2026-05-01");
    // 2026-05-01 + 24 months = 2028-04-30 (inclusive anniversary)
    assert.equal(res.endDate, "2028-04-30");
    assert.equal(res.dateValid, true);
    assert.equal(res.source, "manual_entry");
  });
});

describe("Samsung Galaxy S24 Regression Fixture & Recorded Expiry Note", () => {
  const samsungProduct: ProductItem = {
    id: "prod_s24_reg",
    userId: "user_test",
    name: "Samsung Galaxy S24 5G (256 GB)",
    brand: "Samsung",
    model: "SM-S921B",
    serialNumber: "TEST-S24-001",
    category: "Mobile",
    purchaseDate: "2026-10-15",
    retailer: "Samsung Official Store",
    purchasePrice: 79999,
    currency: "INR",
    invoiceNumber: "INV-SAM-2026-1015",
    createdAt: "2026-10-15T00:00:00Z",
    updatedAt: "2026-10-15T00:00:00Z",
    status: "active",
    documentIds: ["doc_sam_invoice"],
  };

  const samsungInvoiceDoc: UploadedDocument = {
    id: "doc_sam_invoice",
    productId: "prod_s24_reg",
    userId: "user_test",
    fileName: "Samsung_Official_Invoice.pdf",
    fileSize: 120000,
    fileDataUrl: "",
    verifiedByUser: true,
    mimeType: "application/pdf",
    documentType: "invoice",
    uploadedAt: "2026-10-15T00:00:00Z",
  };

  const samsungWarranty: WarrantyRecord = {
    id: "warr_s24_reg",
    productId: "prod_s24_reg",
    userId: "user_test",
    provider: "Samsung",
    warrantyType: "manufacturer",
    durationMonths: 12,
    startDate: "2026-10-15",
    endDate: "2027-10-14",
    commencementBasis: "purchase_date",
    partsCoverage: "12 Months standard manufacturer warranty",
    labourCoverage: "Authorised Samsung service centres",
    exclusions: [],
    conditions: [],
    claimProcedure: "",
    requiredDocuments: [],
    serviceContacts: { phone: "1800-40-SAMSUNG" },
    hasPolicyDocument: false,
    verificationStatus: "extracted_from_invoice",
    sourceDocumentId: "doc_sam_invoice",
    sourceDocumentName: "Samsung_Official_Invoice.pdf",
    sourceDocumentType: "invoice",
    createdAt: "2026-10-15T00:00:00Z",
    updatedAt: "2026-10-15T00:00:00Z",
  };

  test("Samsung Galaxy S24 dates calculate 2026-10-15 + 12 months = 2027-10-14", () => {
    const derived = deriveWarrantyExpiryDate(samsungWarranty.startDate, samsungWarranty.durationMonths);
    assert.equal(derived, "2027-10-14");
  });

  test("Samsung Galaxy S24 Claim Copilot displays exact recorded expiry note", () => {
    const analysis = sanitizeClaimAnalysis(
      {
        claim_status: "potentially_covered",
        summary: "Samsung assessment check",
        warranty_validity: "valid",
        coverage_assessment: {
          confirmed_coverage: [],
          potential_coverage: [],
          potential_exclusions: [],
          unknown_information: [],
        },
        coverage_analysis: { covered_aspects: [], cited_clauses: [], reasoning: "Test" },
        exclusion_analysis: { potential_exclusions: [], cited_exclusions: [], risk_rating: "low", reasoning: "Test" },
        missing_information: [],
        follow_up_questions: [],
        risk_flags: [],
        recommended_actions: [],
        evidence_checklist: [],
        claim_draft: { subject: "Test", recipient_type: "Test", body: "Test", evidence_attachments_list: [], requested_resolution: "Test", legal_basis_summary: "Test" },
        requires_human_verification: true,
        verification_notes: "Test",
        final_assessment: { status: "potentially_covered", overall_reasoning: "Test", supporting_clauses: [], evidence_gaps: [], confidence_score: 0.5, uncertainty_factors: [], recommended_actions: [], requires_human_verification: true, human_verification_reasons: [] },
      },
      {
        product: samsungProduct,
        warranty: samsungWarranty,
        reportedProblem: "Device will not power on / Screen black",
        problemDate: "2027-02-10",
        symptoms: ["No power"],
        supportingDocuments: [samsungInvoiceDoc.id],
        supportingDocumentRecords: [{ id: samsungInvoiceDoc.id, fileName: samsungInvoiceDoc.fileName, documentType: "invoice" }],
      }
    );

    // Verify unknown information displays the recorded expiry note
    const unknownItems = analysis.coverage_assessment.unknown_information;
    const policyGap = unknownItems.find((u) => u.item.includes("warranty policy"));
    assert.ok(policyGap);
    assert.match(
      policyGap.impact_on_coverage,
      /Warranty expiry date: 2027-10-14 — recorded, but not independently verified against official policy terms\./
    );

    // Verify letter draft contains the note
    assert.match(
      analysis.claim_draft.body,
      /Warranty expiry date: 2027-10-14 — recorded, but not independently verified against official policy terms\./
    );
  });
});

describe("Claims Vault Clear Operation", () => {
  test("clearClaimsAsync clears claims without wiping products or documents", async () => {
    // Seed a product and claim in local storage
    const testProd: ProductItem = {
      id: "prod_clear_test",
      userId: "u_clear",
      name: "Test Laptop",
      brand: "BrandY",
      model: "BY-1",
      serialNumber: "SN-CLEAR-1",
      category: "Computing",
      purchaseDate: "2024-05-01",
      retailer: "Online",
      purchasePrice: 50000,
      currency: "INR",
      invoiceNumber: "INV-C1",
      createdAt: "2024-05-01T00:00:00Z",
      updatedAt: "2024-05-01T00:00:00Z",
      status: "active",
      documentIds: [],
    };
    localStorage.setItem("warrantywise_demo_mode_v2", "true");
    saveProduct(testProd);

    const testClaim: ClaimRecord = {
      id: "claim_clear_test_1",
      productId: "prod_clear_test",
      userId: "u_clear",
      title: "Test Claim 1",
      reportedProblem: "Keypad broken",
      problemDate: "2024-07-01",
      symptoms: ["Keys stuck"],
      status: "insufficient_information",
      userApproved: false,
      submissionDate: "2024-07-01T00:00:00Z",
      createdAt: "2024-07-01T00:00:00Z",
      updatedAt: "2024-07-01T00:00:00Z",
    };
    saveClaim(testClaim);

    assert.ok(getClaims().some((c) => c.id === "claim_clear_test_1"));
    assert.ok(getProducts().some((p) => p.id === "prod_clear_test"));

    // Execute clearClaimsAsync
    const clearedCount = await clearClaimsAsync();
    assert.ok(clearedCount >= 1);
    assert.equal(getClaims().length, 0);

    // Verify product is PRESERVED and not deleted!
    const productsAfter = getProducts();
    assert.ok(productsAfter.some((p) => p.id === "prod_clear_test"));
  });
});

describe("Tier 2 Symptom Hygiene & Single Disclaimer (Scenario A vs Scenario B)", () => {
  const invoiceDoc = {
    id: "doc_hygiene_invoice",
    fileName: "Samsung_S24_Invoice.pdf",
    documentType: "invoice" as const,
  };
  const invoiceWarranty: WarrantyRecord = {
    id: "w_hygiene_1",
    productId: "p_hygiene_1",
    userId: "u_hygiene",
    provider: "Samsung India Electronics Pvt Ltd",
    warrantyType: "manufacturer",
    durationMonths: 12,
    startDate: "2026-10-15",
    endDate: "2027-10-14",
    partsCoverage: "Not specified in invoice",
    labourCoverage: "Not specified in invoice",
    exclusions: [],
    conditions: ["Valid invoice"],
    claimProcedure: "Contact Samsung Authorized Service Center",
    requiredDocuments: ["Proof of purchase"],
    serviceContacts: { email: "support@samsung.example" },
    entrySource: "document_scan",
    verificationStatus: "extracted_from_invoice",
    hasPolicyDocument: false,
    sourceDocumentId: invoiceDoc.id,
    sourceDocumentName: invoiceDoc.fileName,
    sourceDocumentType: "invoice",
    createdAt: "2026-10-15T00:00:00Z",
    updatedAt: "2026-10-15T00:00:00Z",
  };
  const invoiceProduct: ProductItem = {
    id: "p_hygiene_1",
    userId: "u_hygiene",
    name: "Galaxy S24 5G",
    brand: "Samsung",
    model: "SM-S921B",
    serialNumber: "R58X1234567",
    category: "Electronics",
    purchaseDate: "2026-10-15",
    retailer: "Amazon India",
    purchasePrice: 79999,
    currency: "INR",
    invoiceNumber: "INV-2026-S24",
    warrantyId: invoiceWarranty.id,
    createdAt: "2026-10-15T00:00:00Z",
    updatedAt: "2026-10-15T00:00:00Z",
    status: "active",
    documentIds: [invoiceDoc.id],
  };

  const buildDirtyCopilotAnalysis = (staleAspect: string, staleSymptomText: string): ClaimCopilotAnalysis => ({
    claim_status: "potentially_covered",
    summary: `Initial review for ${staleSymptomText}`,
    warranty_validity: "valid",
    coverage_assessment: {
      confirmed_coverage: [
        {
          aspect: staleAspect,
          supporting_clause: {
            document_name: invoiceDoc.fileName,
            page_number: 1,
            exact_supporting_text: `Invoice confirms ${staleSymptomText} replacement`,
            is_verified_clause: false,
            relevance: "Stale confirmed claim",
            source_type: "ai_interpretation",
          },
          reasoning: `${staleSymptomText} is covered.`,
        },
      ],
      potential_coverage: [
        {
          aspect: `Potential Coverage — ${staleAspect}`,
          reasoning: `The invoice records a 12-month manufacturer warranty period. Whether the reported ${staleSymptomText} is covered depends on the manufacturer's official written warranty terms and provider assessment. The invoice does not establish defect eligibility or exclusions.`,
          supporting_clause: {
            document_name: invoiceDoc.fileName,
            page_number: 1,
            exact_supporting_text: "Duration: 12 months",
            is_verified_clause: false,
            relevance: "Invoice only — not an official warranty policy document and does not confirm defect coverage.",
            source_type: "ai_interpretation",
          },
          conditions_needed: `The invoice records a 12-month manufacturer warranty period. Whether the reported ${staleSymptomText} is covered depends on the manufacturer's official written warranty terms and provider assessment. The invoice does not establish defect eligibility or exclusions.`,
        },
        {
          aspect: "Potential Coverage — Duplicate Invoice Entry",
          reasoning: `The invoice records a 12-month manufacturer warranty period for ${staleSymptomText}, though official policy terms are missing.`,
          supporting_clause: {
            document_name: invoiceDoc.fileName,
            page_number: 1,
            exact_supporting_text: "Duration: 12 months",
            is_verified_clause: false,
            relevance: "Duplicate invoice note — not official warranty policy.",
            source_type: "ai_interpretation",
          },
          conditions_needed: "Supply invoice and official warranty policy booklet.",
        },
      ],
      potential_exclusions: [
        {
          exclusion_text: "Physical or Liquid Damage",
          risk_level: "medium",
          why_not_automatic_rejection: "Manufacturer warranty typically excludes physical or liquid damage only if proven by inspection.",
          mitigation_or_clarification: "Provide inspection photos",
        },
      ],
      unknown_information: [],
    },
    coverage_analysis: { covered_aspects: [], cited_clauses: [], reasoning: staleSymptomText },
    exclusion_analysis: { potential_exclusions: [], cited_exclusions: [], risk_rating: "low", reasoning: "Test" },
    missing_information: [
      `Inspection details for ${staleSymptomText}`,
      "Full warranty policy wording not supplied",
    ],
    follow_up_questions: [
      `When did the ${staleSymptomText} issue first begin?`,
      "Do you have the manufacturer warranty booklet or extended plan terms?",
    ],
    risk_flags: [
      {
        severity: "warning",
        flag: `Possible ${staleSymptomText} hardware issue`,
        explanation: `Stale ${staleSymptomText} risk flag from prior evaluation`,
      },
      {
        severity: "info",
        flag: "Policy booklet missing",
        explanation: "No official written warranty policy uploaded yet",
      },
    ],
    recommended_actions: [
      {
        step: 1,
        title: "Gather invoice and warranty card",
        description: "Collect purchase proof and any manufacturer warranty documents.",
        urgency: "standard",
      },
    ],
    evidence_checklist: [],
    claim_draft: {
      subject: `Claim for ${staleSymptomText}`,
      recipient_type: "Samsung Support",
      body: `Stale body mentioning ${staleSymptomText}`,
      evidence_attachments_list: [],
      requested_resolution: "Repair or replacement",
      legal_basis_summary: "Invoice-based period",
    },
    requires_human_verification: true,
    verification_notes: "Review before sending",
    final_assessment: {
      status: "potentially_covered",
      overall_reasoning: staleSymptomText,
      supporting_clauses: [],
      evidence_gaps: [],
      confidence_score: 0.5,
      uncertainty_factors: [],
      recommended_actions: [],
      requires_human_verification: true,
      human_verification_reasons: [],
    },
  });

  const makeSamsungInvoiceRequest = (reportedProblem: string, symptoms: string[]) => ({
    product: invoiceProduct,
    warranty: invoiceWarranty,
    reportedProblem,
    problemDate: "2027-02-10",
    symptoms,
    supportingDocuments: [invoiceDoc.id],
    supportingDocumentRecords: [invoiceDoc],
  });

  test("Scenario A ('Battery draining'): eliminates stale No Power wording, keeps single disclaimer, preserves dates", () => {
    const dirtyNoPowerModelOutput = buildDirtyCopilotAnalysis("No Power Defect", "no-power defect");
    const result = sanitizeClaimAnalysis(
      dirtyNoPowerModelOutput,
      makeSamsungInvoiceRequest("Battery draining", ["Battery drains rapidly overnight", "Overheating during standby"])
    );

    // 4-tier invariants: no confirmed clauses from invoice, no invented exclusions
    assert.equal(result.coverage_assessment.confirmed_coverage.length, 0);
    assert.equal(result.coverage_assessment.potential_exclusions.length, 0);
    assert.ok(result.coverage_assessment.unknown_information.length >= 1);
    assert.notEqual(result.claim_status, "covered");

    const pc = result.coverage_assessment.potential_coverage;
    assert.equal(pc.length, 1);

    // Tier 2 reflects active Battery draining issue, not stale No Power
    assert.match(pc[0].aspect, /battery-drain symptoms/i);
    assert.doesNotMatch(pc[0].aspect, /no[\s-]?power/i);
    assert.match(pc[0].reasoning, /reported battery-drain symptoms/i);
    assert.doesNotMatch(pc[0].reasoning, /no[\s-]?power/i);

    // Explanation & invoice disclaimer appear once (in reasoning), not duplicated across Condition Needed or Citation
    assert.equal(
      pc[0].conditions_needed,
      "Provide official written manufacturer warranty terms and complete provider inspection to confirm eligibility."
    );
    assert.ok(pc[0].supporting_clause);
    assert.equal(
      pc[0].supporting_clause.relevance,
      "Printed purchase-date and warranty-duration summary from invoice."
    );
    const tier2Texts = [pc[0].reasoning, pc[0].conditions_needed, pc[0].supporting_clause.relevance];
    const invoiceLimitationCount = tier2Texts.filter((t) => /invoice.*does not confirm/i.test(t)).length;
    assert.equal(invoiceLimitationCount, 1);

    // Stale No Power removed from follow-ups, risk flags, missing info, and Claim Letter
    assert.ok(result.follow_up_questions.every((q) => !/no[\s-]?power/i.test(q)));
    assert.ok(result.risk_flags.every((r) => !/no[\s-]?power/i.test(`${r.flag} ${r.explanation}`)));
    assert.ok(result.missing_information.every((m) => !/no[\s-]?power/i.test(m)));
    assert.doesNotMatch(result.claim_draft.body, /no[\s-]?power/i);

    // Preserves recorded dates, active issue, and genuinely distinct additional symptom
    assert.match(result.claim_draft.body, /2026-10-15/);
    assert.match(result.claim_draft.body, /2027-10-14/);
    assert.match(result.claim_draft.body, /Primary issue reported:\s+Battery draining/);
    assert.match(result.claim_draft.body, /- Overheating during standby/);
  });

  test("Scenario B ('No power'): refers to no-power defect with no battery-drain bleed or repeated disclaimer", () => {
    const dirtyBatteryModelOutput = buildDirtyCopilotAnalysis("Battery Drain", "battery-drain symptoms");
    const result = sanitizeClaimAnalysis(
      dirtyBatteryModelOutput,
      makeSamsungInvoiceRequest("No power", [])
    );

    assert.equal(result.coverage_assessment.confirmed_coverage.length, 0);
    assert.equal(result.coverage_assessment.potential_exclusions.length, 0);

    const pc = result.coverage_assessment.potential_coverage;
    assert.equal(pc.length, 1);
    assert.match(pc[0].aspect, /no[\s-]?power defect/i);
    assert.doesNotMatch(pc[0].aspect, /battery[\s-]?drain/i);
    assert.match(pc[0].reasoning, /reported no-power defect/i);
    assert.doesNotMatch(pc[0].reasoning, /battery[\s-]?drain/i);
    assert.equal(
      pc[0].conditions_needed,
      "Provide official written manufacturer warranty terms and complete provider inspection to confirm eligibility."
    );
    assert.ok(pc[0].supporting_clause);
    assert.equal(
      pc[0].supporting_clause.relevance,
      "Printed purchase-date and warranty-duration summary from invoice."
    );
    assert.ok(result.follow_up_questions.every((q) => !/battery[\s-]?drain/i.test(q)));
    assert.ok(result.risk_flags.every((r) => !/battery[\s-]?drain/i.test(`${r.flag} ${r.explanation}`)));
    assert.match(result.claim_draft.body, /2026-10-15/);
    assert.match(result.claim_draft.body, /2027-10-14/);
    assert.doesNotMatch(result.claim_draft.body, /battery[\s-]?drain/i);
  });

  test("Sequential evaluation reuse prevents cross-claim symptom leakage and supports arbitrary issues", () => {
    const first = sanitizeClaimAnalysis(
      buildDirtyCopilotAnalysis("No Power Defect", "no-power defect"),
      makeSamsungInvoiceRequest("Battery draining", [])
    );
    // Feed first analysis result directly into second evaluation for No power
    const second = sanitizeClaimAnalysis(first, makeSamsungInvoiceRequest("No power", []));
    assert.match(second.coverage_assessment.potential_coverage[0].reasoning, /reported no-power defect/i);
    assert.doesNotMatch(second.coverage_assessment.potential_coverage[0].reasoning, /battery/i);

    // Feed second analysis directly into a third distinct issue
    const third = sanitizeClaimAnalysis(
      second,
      makeSamsungInvoiceRequest("Camera autofocus rattling", ["Screen flickering on cold boot"])
    );
    const thirdPc = third.coverage_assessment.potential_coverage[0];
    assert.match(thirdPc.aspect, /Camera autofocus rattling/i);
    assert.match(
      thirdPc.reasoning,
      /the reported camera autofocus rattling issue \(Screen flickering on cold boot\)/i
    );
    assert.doesNotMatch(thirdPc.reasoning, /no[\s-]?power|battery/i);
    assert.match(third.claim_draft.body, /Primary issue reported:\s+Camera autofocus rattling/);
    assert.match(third.claim_draft.body, /- Screen flickering on cold boot/);
  });
});

describe("Production Express Server & API Routing Stabilization", () => {
  test("Mounts /api before static SPA fallback and returns JSON across health, 404, and unauth endpoints", async () => {
    const tempDist = fs.mkdtempSync(path.join(os.tmpdir(), "ww-dist-"));
    fs.writeFileSync(path.join(tempDist, "index.html"), "<!doctype html><html><body>SPA</body></html>");
    const app = createServerApp({ distPath: tempDist });
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const port = (server.address() as AddressInfo).port;
      const base = `http://127.0.0.1:${port}`;

      // 1. GET /api/health -> HTTP 200 JSON + Permissions-Policy
      const healthRes = await fetch(`${base}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.match(healthRes.headers.get("content-type") || "", /application\/json/i);
      assert.equal(healthRes.headers.get("permissions-policy"), "camera=(self)");
      assert.equal(healthRes.headers.get("cache-control"), "no-store");
      const healthJson = (await healthRes.json()) as { status: string; service: string };
      assert.equal(healthJson.status, "ok");
      assert.equal(healthJson.service, "WarrantyWise AI Engine");

      // 2. GET /api/non-existent-route -> HTTP 404 JSON (never index.html)
      const missingRes = await fetch(`${base}/api/non-existent-route`);
      assert.equal(missingRes.status, 404);
      assert.match(missingRes.headers.get("content-type") || "", /application\/json/i);
      const missingJson = (await missingRes.json()) as { error: string; code: string };
      assert.match(missingJson.error, /API endpoint not found/);

      // 3. Unauthenticated POST /api/claim-copilot -> HTTP 401 JSON AUTH_ERROR
      const unauthRes = await fetch(`${base}/api/claim-copilot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.equal(unauthRes.status, 401);
      assert.match(unauthRes.headers.get("content-type") || "", /application\/json/i);
      const unauthJson = (await unauthRes.json()) as { code: string };
      assert.equal(unauthJson.code, "AUTH_ERROR");

      // 4. Forged JWT POST /api/claim-copilot -> HTTP 401 JSON AUTH_ERROR
      const forgedRes = await fetch(`${base}/api/claim-copilot`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer aaa.bbb.ccc",
        },
        body: JSON.stringify({}),
      });
      assert.equal(forgedRes.status, 401);
      const forgedJson = (await forgedRes.json()) as { code: string };
      assert.equal(forgedJson.code, "AUTH_ERROR");

      // 5. SPA HTML page serves index.html with camera Permissions-Policy header
      const spaRes = await fetch(`${base}/`);
      assert.equal(spaRes.status, 200);
      assert.match(spaRes.headers.get("content-type") || "", /text\/html/i);
      assert.equal(spaRes.headers.get("permissions-policy"), "camera=(self)");

      // 6. Frontend parseSafeApiResponse rejects HTML 200 & non-JSON 502 without JSON.parse crashes
      const html200 = new Response("<!doctype html><html><body>Fallback</body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      });
      await assert.rejects(
        () => parseSafeApiResponse(html200, "Failed"),
        (err: unknown) => err instanceof ApiClientError && err.code === "API_ROUTING_ERROR"
      );

      const plain502 = new Response("Bad Gateway", {
        status: 502,
        headers: { "Content-Type": "text/plain" },
      });
      await assert.rejects(
        () => parseSafeApiResponse(plain502, "Gateway failed"),
        (err: unknown) => err instanceof ApiClientError && err.status === 502
      );
    } finally {
      server.close();
      fs.rmSync(tempDist, { recursive: true, force: true });
    }
  });

  test("Production package.json, Vite preview middleware, and metadata permissions are properly configured", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    assert.ok(pkg.dependencies?.tsx, "tsx must be in runtime dependencies for production npm start");
    assert.ok(pkg.scripts?.build?.includes("server.ts"), "build script compiles production server");
    assert.ok(pkg.scripts?.start?.includes("server"), "start script launches Express server");

    const viteCfg = fs.readFileSync(path.resolve(process.cwd(), "vite.config.ts"), "utf8");
    assert.match(viteCfg, /configurePreviewServer/);
    assert.match(viteCfg, /configureServer/);

    const metadata = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "metadata.json"), "utf8")) as {
      requestFramePermissions?: string[];
    };
    assert.ok(
      Array.isArray(metadata.requestFramePermissions) && metadata.requestFramePermissions.includes("camera"),
      "metadata.json must request camera frame permission for hosted iframes"
    );
  });
});

describe("Camera Permissions, Policy, Constraint Fallbacks & Lifecycle", () => {
  test("Maps NotAllowedError, NotFoundError, NotReadableError, OverconstrainedError, and SecurityError distinctly", () => {
    const notAllowed = mapCameraErrorDetails({ name: "NotAllowedError" });
    assert.equal(notAllowed.code, "NotAllowedError");
    assert.match(notAllowed.message, /permission was denied/i);

    const iframePolicyBlocked = mapCameraErrorDetails(
      { name: "NotAllowedError" },
      { inEmbeddedFrame: true, permissionsPolicyAllowsCamera: false }
    );
    assert.equal(iframePolicyBlocked.code, "PermissionsPolicyError");
    assert.match(iframePolicyBlocked.message, /embedded iframe Permissions Policy/i);

    const notFound = mapCameraErrorDetails({ name: "NotFoundError" });
    assert.equal(notFound.code, "NotFoundError");
    assert.match(notFound.message, /No camera device was detected/i);

    const notReadable = mapCameraErrorDetails({ name: "NotReadableError" });
    assert.equal(notReadable.code, "NotReadableError");
    assert.match(notReadable.message, /busy in another application/i);

    const overconstrained = mapCameraErrorDetails({ name: "OverconstrainedError" });
    assert.equal(overconstrained.code, "OverconstrainedError");
    assert.match(overconstrained.message, /unsupported|resolution|constraints/i);

    const security = mapCameraErrorDetails({ name: "SecurityError" });
    assert.equal(security.code, "SecurityError");
    assert.match(security.message, /HTTPS/i);
  });

  test("Detects insecure contexts, embedded Permissions-Policy blocks, and falls back across constraints", async () => {
    // Simulate embedded iframe with Permissions-Policy blocking camera
    const blockedCheck = inspectCameraEnvironment({
      windowObj: { isSecureContext: true, self: {}, top: {} },
      documentObj: {
        permissionsPolicy: { allowsFeature: (f: string) => f !== "camera" },
      },
      navigatorObj: {
        mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
      },
    });
    assert.equal(blockedCheck.ok, false);
    assert.equal(blockedCheck.errorCode, "PermissionsPolicyError");
    assert.equal(blockedCheck.inEmbeddedFrame, true);
    assert.equal(blockedCheck.permissionsPolicyAllowsCamera, false);

    // Simulate insecure HTTP
    const insecureCheck = inspectCameraEnvironment({
      windowObj: { isSecureContext: false, self: undefined, top: undefined },
      navigatorObj: {
        mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
      },
    });
    assert.equal(insecureCheck.ok, false);
    assert.equal(insecureCheck.errorCode, "SecurityError");

    // Simulate healthy HTTPS top-level browser
    const validCheck = inspectCameraEnvironment({
      windowObj: { isSecureContext: true, self: undefined, top: undefined },
      documentObj: { permissionsPolicy: { allowsFeature: () => true } },
      navigatorObj: {
        mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
      },
    });
    assert.equal(validCheck.ok, true);
    assert.equal(validCheck.inEmbeddedFrame, false);
    assert.equal(validCheck.permissionsPolicyAllowsCamera, true);

    // Constraint fallback sequence: recovers when 1080p fails OverconstrainedError
    let calls = 0;
    const fakeTrackStopped = { value: false };
    const fakeStream = {
      getTracks: () => [
        {
          stop: () => {
            fakeTrackStopped.value = true;
          },
        },
      ],
    } as unknown as MediaStream;

    const stream = await requestBestCameraStream(async (constraints) => {
      calls += 1;
      if (calls === 1) {
        assert.ok(typeof constraints.video === "object");
        throw { name: "OverconstrainedError" };
      }
      return fakeStream;
    });
    assert.equal(calls, 2);
    assert.equal(stream, fakeStream);
    assert.equal(stopMediaStreamTracks(stream), 1);
    assert.equal(fakeTrackStopped.value, true);

    // Fails fast without redundant retries on NotAllowedError
    let deniedAttempts = 0;
    await assert.rejects(
      () =>
        requestBestCameraStream(async () => {
          deniedAttempts += 1;
          throw { name: "NotAllowedError" };
        }),
      (err: unknown) => (err as { name?: string })?.name === "NotAllowedError"
    );
    assert.equal(deniedAttempts, 1);
  });
});

describe("Security, Privacy, PII Minimisation & Document/Session Isolation", () => {
  test("maskPersonalDataForAi redacts emails, Indian phones, PAN/Aadhaar IDs, cards, and addresses while retaining warranty facts", () => {
    const rawText = [
      "Customer Name: Rahul Sharma",
      "Email: rahul.sharma@example.com, Phone: +91 98765 43210",
      "PAN: ABCDE1234F, Aadhaar: 2345 6789 0123",
      "Card: 4111 2222 3333 4444",
      "Shipping Address: 221B Residency Road, Bengaluru 560001",
      "Product: Samsung Galaxy S24 5G (SM-S921B), S/N: TEST-S24-001, Invoice INV-2026-S24",
      "Purchase Date: 2026-10-15, Duration: 12 months, Battery draining overnight",
    ].join(" | ");

    const masked = maskPersonalDataForAi(rawText);
    assert.doesNotMatch(masked, /rahul\.sharma@example\.com/);
    assert.doesNotMatch(masked, /98765\s*43210/);
    assert.doesNotMatch(masked, /ABCDE1234F/);
    assert.doesNotMatch(masked, /2345\s*6789\s*0123/);
    assert.doesNotMatch(masked, /4111\s*2222\s*3333\s*4444/);
    assert.doesNotMatch(masked, /221B Residency Road/);
    assert.doesNotMatch(masked, /Rahul Sharma/);

    // Preserves essential product & claim context
    assert.match(masked, /SM-S921B/);
    assert.match(masked, /TEST-S24-001/);
    assert.match(masked, /INV-2026-S24/);
    assert.match(masked, /2026-10-15/);
    assert.match(masked, /12 months/);
    assert.match(masked, /Battery draining overnight/);
  });

  test("sanitizeExtractionResult discards persisted customer_name PII while preserving invoice facts", () => {
    const sanitized = sanitizeExtractionResult({
      document_type: "invoice",
      extraction_status: "success",
      purchase: {
        customer_name: "Priya Nair",
        retailer_name: "Croma Retail",
        invoice_number: "CRM-8842",
        order_id: "ORD-991",
        purchase_date: "2026-10-15",
        delivery_date: null,
        price: 65000,
        currency: "INR",
      },
      product: {
        name: "Galaxy S24 5G",
        brand: "Samsung",
        model: "SM-S921B",
        serial_number: "SN-S24-9901",
        category: "Smartphones",
        quantity: 1,
      },
      warranty: {
        provider: "Samsung",
        type: "manufacturer",
        duration_months: 12,
        start_date: "2026-10-15",
        end_date: "2027-10-14",
        parts_coverage: null,
        labour_coverage: null,
        special_coverage: null,
        exclusions: [],
        conditions: [],
        claim_procedure: null,
        required_documents: [],
        service_contacts: {},
      },
      field_confidence: {},
      evidence: [
        { field: "price", page_number: 1, source_quote: "Total ₹65,000" },
        { field: "warranty_duration", page_number: 1, source_quote: "Samsung 12 months warranty 2026-10-15 to 2027-10-14" },
      ],
      missing_information: [],
      conflicts: [],
      verification_required: [],
    });

    assert.equal(sanitized.purchase.customer_name, null);
    assert.equal(sanitized.purchase.currency, "INR");
    assert.equal(sanitized.purchase.invoice_number, "CRM-8842");
    assert.equal(sanitized.warranty.duration_months, 12);
  });

  test("Session cache cleanup & document deletion unlink product/warranty pointers cleanly", async () => {
    // 1. Session cache wipe isolates previous user data cleanly
    localStorage.setItem("warrantywise_user_v2", JSON.stringify({ consentAiProcessing: true }));
    localStorage.setItem("warrantywise_products_v2_uid_alpha", JSON.stringify([{ id: "p_alpha" }]));
    clearSessionBrowserCache("uid_alpha");
    assert.equal(localStorage.getItem("warrantywise_user_v2"), null);
    assert.equal(localStorage.getItem("warrantywise_products_v2_uid_alpha"), null);
    assert.equal(getUserProfile().consentAiProcessing, false);

    // 2. Unauthenticated real-mode document delete rejects honestly
    setDemoMode(false);
    await assert.rejects(() => deleteDocumentAsync("doc_unauth_1"), /Authentication required/i);

    // 3. Demo mode document deletion removes document and updates linking on product & warranty
    setDemoMode(true);
    saveProduct({
      id: "prod_docdel_1",
      userId: "usr_demo_presentation",
      name: "Monitor Pro",
      brand: "Dell",
      model: "U2723QE",
      serialNumber: "DL-9988",
      category: "Monitors",
      purchaseDate: "2026-01-15",
      retailer: "Dell Online",
      purchasePrice: 48000,
      currency: "INR",
      invoiceNumber: "INV-DL-1",
      warrantyId: "warr_docdel_1",
      documentIds: ["doc_policy_del_1"],
      createdAt: "2026-01-15T00:00:00Z",
      updatedAt: "2026-01-15T00:00:00Z",
      status: "active",
    });
    saveWarranty({
      id: "warr_docdel_1",
      productId: "prod_docdel_1",
      userId: "usr_demo_presentation",
      provider: "Dell India",
      warrantyType: "manufacturer",
      durationMonths: 36,
      startDate: "2026-01-15",
      endDate: "2029-01-14",
      partsCoverage: "Panel covered",
      labourCoverage: "On-site",
      exclusions: [],
      conditions: [],
      claimProcedure: "",
      requiredDocuments: [],
      serviceContacts: {},
      policyDocumentId: "doc_policy_del_1",
      hasPolicyDocument: true,
      verificationStatus: "verified_policy",
      createdAt: "2026-01-15T00:00:00Z",
      updatedAt: "2026-01-15T00:00:00Z",
    });
    saveDocument({
      id: "doc_policy_del_1",
      userId: "usr_demo_presentation",
      productId: "prod_docdel_1",
      fileName: "Dell_Warranty_Booklet.pdf",
      fileSize: 12000,
      mimeType: "application/pdf",
      fileDataUrl: "",
      documentType: "warranty_booklet",
      uploadedAt: "2026-01-15T00:00:00Z",
      verifiedByUser: true,
    });

    await deleteDocumentAsync("doc_policy_del_1");
    assert.ok(!getDocuments().some((d) => d.id === "doc_policy_del_1"));
    const prodAfter = getProducts().find((p) => p.id === "prod_docdel_1");
    assert.ok(prodAfter && !prodAfter.documentIds.includes("doc_policy_del_1"));
    const warrAfter = getWarranties().find((w) => w.id === "warr_docdel_1");
    assert.ok(warrAfter && !warrAfter.policyDocumentId && warrAfter.hasPolicyDocument === false);
    setDemoMode(false);
  });

  test("Express app sets hardened security headers without breaking API JSON routing", async () => {
    const tempDist = fs.mkdtempSync(path.join(os.tmpdir(), "ww-hdr-"));
    fs.writeFileSync(path.join(tempDist, "index.html"), "<!doctype html><html><body>OK</body></html>");
    const app = createServerApp({ distPath: tempDist });
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const port = (server.address() as AddressInfo).port;
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("x-powered-by"), null);
      assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
      assert.equal(res.headers.get("cross-origin-opener-policy"), "same-origin-allow-popups");
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("permissions-policy"), "camera=(self)");
      assert.equal(res.headers.get("content-security-policy"), "base-uri 'self'; object-src 'none';");
    } finally {
      server.close();
      fs.rmSync(tempDist, { recursive: true, force: true });
    }
  });

  test("Customer-facing legal disclosures omit artificial placeholders and acquisition notes", () => {
    const privacyViewSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/views/PrivacyDocsView.tsx"),
      "utf8"
    );
    const forbidden = [
      /Grievance Officer & Privacy Contact/i,
      /TO BE COMPLETED BY OPERATOR/i,
      /privacy@operator-domain\.example/i,
      /Registered Business Address Placeholder/i,
      /Operator Disclosure Note/i,
      /Pre-Sale MVP/i,
      /acquiring operator/i,
    ];
    for (const pattern of forbidden) {
      assert.doesNotMatch(privacyViewSource, pattern, `Unexpected placeholder text matched ${pattern}`);
    }
  });

  test("Unauthenticated /api/extract-document and /api/chat-copilot reject cleanly with 401 JSON", async () => {
    const tempDist = fs.mkdtempSync(path.join(os.tmpdir(), "ww-auth-"));
    fs.writeFileSync(path.join(tempDist, "index.html"), "<!doctype html><html><body>OK</body></html>");
    const app = createServerApp({ distPath: tempDist });
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const port = (server.address() as AddressInfo).port;
      for (const route of ["/api/extract-document", "/api/chat-copilot"]) {
        const res = await fetch(`http://127.0.0.1:${port}${route}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        assert.equal(res.status, 401);
        assert.match(res.headers.get("content-type") || "", /application\/json/i);
        const json = (await res.json()) as { code: string };
        assert.equal(json.code, "AUTH_ERROR");
      }
    } finally {
      server.close();
      fs.rmSync(tempDist, { recursive: true, force: true });
    }
  });
});

describe("Claim Report PDF Export & User Isolation", () => {
  test("Builds honest Claim Report payload and prevents foreign-user record exposure", () => {
    const report = buildClaimReportData({
      ownerUserId: "uid_alice",
      product: {
        id: "p_a",
        userId: "uid_alice",
        name: "Galaxy S24",
        brand: "Samsung",
        model: "SM-S921B",
        serialNumber: "SN-ALICE-01",
        category: "Smartphones",
        purchaseDate: "2026-10-15",
        retailer: "Samsung Store",
        purchasePrice: 65000,
        currency: "INR",
        invoiceNumber: "INV-ALICE-01",
        status: "active",
        documentIds: ["d_own", "d_foreign"],
        createdAt: "2026-10-15T10:00:00Z",
        updatedAt: "2026-10-15T10:00:00Z",
      },
      warranty: undefined,
      documents: [
        {
          id: "d_own",
          userId: "uid_alice",
          productId: "p_a",
          fileName: "Samsung_Invoice.pdf",
          fileSize: 120000,
          mimeType: "application/pdf",
          fileDataUrl: "",
          documentType: "invoice",
          uploadedAt: "2026-10-15T10:05:00Z",
          verifiedByUser: true,
        },
        {
          id: "d_foreign",
          userId: "uid_bob",
          productId: "p_a",
          fileName: "Bob_Private_Receipt.pdf",
          fileSize: 90000,
          mimeType: "application/pdf",
          fileDataUrl: "",
          documentType: "invoice",
          uploadedAt: "2026-10-16T10:05:00Z",
          verifiedByUser: true,
        },
      ],
      claim: {
        id: "clm_1",
        productId: "p_a",
        userId: "uid_alice",
        title: "Battery drain defect",
        reportedProblem: "Severe overnight battery drain",
        problemDate: "2026-12-01",
        symptoms: ["Battery draining"],
        status: "submitted",
        userApproved: true,
        createdAt: "2026-12-02T09:00:00Z",
        updatedAt: "2026-12-02T09:00:00Z",
      },
      draftOverride: {
        subject: "Warranty Service Request",
        recipient_type: "Samsung Support",
        body: "Please review my Galaxy S24 battery defect under ₹65,000 purchase.",
        requested_resolution: "Inspection and repair",
      },
      generatedAt: new Date("2026-12-17T08:00:00Z"),
    });

    assert.equal(report.productNameAndBrand, "Samsung Galaxy S24");
    assert.equal(report.warrantyProvider, "Not specified");
    assert.equal(report.supportingDocuments.length, 1);
    assert.equal(report.supportingDocuments[0].fileName, "Samsung_Invoice.pdf");
    assert.ok(report.coverageSummary.some((s) => /No linked warranty record/i.test(s)));
  });

  test("Generates multi-page valid A4 PDF cleanly with INR currency sanitization", async () => {
    const longLetter = Array.from({ length: 48 }, (_, idx) =>
      `Paragraph ${idx + 1}: Customer requests formal warranty inspection for device priced at ₹65,000 under invoice INV-2026.`
    ).join("\n\n");

    const report = buildClaimReportData({
      ownerUserId: "uid_alice",
      product: {
        id: "p_pdf",
        userId: "uid_alice",
        name: "MacBook Pro 14",
        brand: "Apple",
        model: "A2992",
        serialNumber: "C02XYZ999",
        category: "Laptops",
        purchaseDate: "2026-01-15",
        retailer: "Apple Authorized",
        purchasePrice: 169900,
        currency: "INR",
        invoiceNumber: "INV-MAC-01",
        status: "active",
        documentIds: [],
        createdAt: "2026-01-15T00:00:00Z",
        updatedAt: "2026-01-15T00:00:00Z",
      },
      warranty: {
        id: "w_pdf",
        productId: "p_pdf",
        userId: "uid_alice",
        provider: "Apple India",
        warrantyType: "manufacturer",
        durationMonths: 12,
        startDate: "2026-01-15",
        endDate: "2027-01-14",
        partsCoverage: "Hardware components",
        labourCoverage: "Authorized service labour",
        exclusions: ["Liquid submersion"],
        conditions: [],
        claimProcedure: "Contact authorized centre",
        requiredDocuments: ["Original Tax Invoice"],
        serviceContacts: { portalUrl: "support.apple.com" },
        hasPolicyDocument: true,
        verificationStatus: "verified_policy",
        createdAt: "2026-01-15T00:00:00Z",
        updatedAt: "2026-01-15T00:00:00Z",
      },
      draftOverride: {
        subject: "Warranty Claim — Apple MacBook Pro 14",
        recipient_type: "Apple Authorized Service",
        body: longLetter,
        requested_resolution: "Repair or replacement",
      },
    });

    const bytes = await generateClaimReportPdf(report);
    const header = Buffer.from(bytes.slice(0, 5)).toString("ascii");
    assert.equal(header, "%PDF-");
    const parsed = await PDFDocument.load(bytes);
    assert.ok(parsed.getPageCount() >= 2, `Expected multi-page pagination, got ${parsed.getPageCount()} pages`);
  });
});

describe("Deterministic Warranty Expiry Alerts (30d/15d/7d/On-Expiry/Expired)", () => {
  test("Parses valid calendar dates and rejects invalid leap/month-end dates", () => {
    assert.ok(parseLocalDateYmd("2028-02-29") !== null, "Leap day 2028-02-29 is valid");
    assert.equal(parseLocalDateYmd("2025-02-29"), null, "Non-leap Feb 29 rejected");
    assert.equal(parseLocalDateYmd("2026-04-31"), null, "April 31 rejected");
    assert.equal(parseLocalDateYmd(""), null);
    assert.equal(parseLocalDateYmd("not-a-date"), null);
  });

  test("Handles 30d, 15d, 7d, On-Expiry, Expired, month-end, year-end, leap-year and local time boundaries", () => {
    // Year-end crossing: Ref Dec 17 23:45 local -> Expiry Jan 1 (15 days)
    const lateNightDec17 = new Date(2026, 11, 17, 23, 45, 0);
    assert.equal(calculateDaysUntilExpiry("2027-01-01", lateNightDec17), 15);
    assert.equal(resolveExpiryMilestone(15), "15d");

    // 30-day milestone across Jan->Feb leap boundary (2028 is leap year: Jan has 31 days)
    const jan30Leap = new Date(2028, 0, 30, 8, 0, 0);
    assert.equal(calculateDaysUntilExpiry("2028-02-29", jan30Leap), 30);
    assert.equal(resolveExpiryMilestone(30), "30d");

    // 7-day milestone & On-expiry & Already-expired
    const dec24 = new Date(2026, 11, 24, 9, 0, 0);
    assert.equal(resolveExpiryMilestone(calculateDaysUntilExpiry("2026-12-31", dec24)), "7d");
    assert.equal(resolveExpiryMilestone(calculateDaysUntilExpiry("2026-12-24", dec24)), "0d");
    assert.equal(resolveExpiryMilestone(calculateDaysUntilExpiry("2026-12-23", dec24)), "expired");
    assert.equal(resolveExpiryMilestone(calculateDaysUntilExpiry("2027-01-25", dec24)), null);
  });

  test("Deduplicates repeated checks, preserves read state, and cleans stale alerts when endDate changes", async () => {
    const prod: import("../types/warranty.ts").ProductItem = {
      id: "prod_exp_1",
      userId: "usr_a",
      warrantyId: "warr_exp_1",
      name: "OLED TV",
      brand: "LG",
      model: "C4",
      serialNumber: "LG-C4-1",
      category: "Appliances",
      purchaseDate: "2026-01-01",
      retailer: "Store",
      purchasePrice: 90000,
      currency: "INR",
      invoiceNumber: "INV-LG-01",
      status: "expiring_soon",
      documentIds: [],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    const warr: import("../types/warranty.ts").WarrantyRecord = {
      id: "warr_exp_1",
      productId: "prod_exp_1",
      userId: "usr_a",
      provider: "LG Electronics",
      warrantyType: "manufacturer",
      durationMonths: 12,
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      partsCoverage: "",
      labourCoverage: "",
      exclusions: [],
      conditions: [],
      claimProcedure: "",
      requiredDocuments: [],
      serviceContacts: {},
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    const refDec24 = new Date(2026, 11, 24, 12, 0, 0);

    // 1. First pass creates exactly 1 7d alert
    const first = reconcileWarrantyExpiryNotifications({
      userId: "usr_a",
      products: [prod],
      warranties: [warr],
      existingNotifications: [],
      referenceDate: refDec24,
    });
    assert.equal(first.upserts.length, 1);
    assert.equal(first.upserts[0].id, "exp_alert_prod_exp_1_2026-12-31_7d");

    // 2. Repeated check after user marks it read produces ZERO duplicates & preserves read: true
    const markedRead = first.nextNotifications.map((n) => ({ ...n, read: true }));
    const second = reconcileWarrantyExpiryNotifications({
      userId: "usr_a",
      products: [prod],
      warranties: [warr],
      existingNotifications: markedRead,
      referenceDate: new Date(2026, 11, 25, 12, 0, 0),
    });
    assert.equal(second.upserts.length, 0);
    assert.equal(second.deletedIds.length, 0);
    assert.equal(second.nextNotifications[0].read, true);

    // 3. Updating warranty endDate to 2027-06-30 deletes the stale 2026-12-31 alert
    const updatedWarr = { ...warr, endDate: "2027-06-30" };
    const third = reconcileWarrantyExpiryNotifications({
      userId: "usr_a",
      products: [prod],
      warranties: [updatedWarr],
      existingNotifications: markedRead,
      referenceDate: refDec24,
    });
    assert.deepEqual(third.deletedIds, ["exp_alert_prod_exp_1_2026-12-31_7d"]);
    assert.equal(third.upserts.length, 0);
    assert.equal(third.nextNotifications.length, 0);
  });
});

describe("Server-Side AI Consent Enforcement & Firebase Rules Config", () => {
  const PNG_1X1_BASE64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

  async function withConsentTestServer(options: {
    firestoreMock: (url: string, init?: RequestInit) => Promise<Response>;
    validToken?: boolean;
  }) {
    const tempDist = fs.mkdtempSync(path.join(os.tmpdir(), "ww-consent-"));
    fs.writeFileSync(path.join(tempDist, "index.html"), "<!doctype html><html><body>OK</body></html>");

    let handlerCalls = { extract: 0, copilot: 0, chat: 0 };
    const verifiedStubAuth: import("express").RequestHandler = (_req, res, next) => {
      if (options.validToken === false) {
        res.status(401).json({ error: "Invalid token", code: "AUTH_ERROR" });
        return;
      }
      res.locals.firebaseUid = "uid_consent_tester";
      res.locals.firebaseIdToken = "verified-firebase-id-token";
      next();
    };

    const customRouter = createApiRouter({
      verifyFirebaseUserFn: verifiedStubAuth,
      fetchFn: options.firestoreMock as typeof fetch,
      extractDocumentFn: async () => {
        handlerCalls.extract += 1;
        return {
          document_type: "invoice",
          extraction_status: "success",
          purchase: {
            customer_name: null,
            retailer_name: "Test Store",
            invoice_number: "INV-1",
            order_id: null,
            purchase_date: "2026-10-01",
            delivery_date: null,
            price: 1000,
            currency: "INR",
          },
          product: { name: "Widget", brand: "Acme", model: "W1", serial_number: "SN1", category: "Electronics", quantity: 1 },
          warranty: {
            provider: null,
            type: null,
            duration_months: null,
            start_date: null,
            end_date: null,
            parts_coverage: null,
            labour_coverage: null,
            special_coverage: null,
            exclusions: [],
            conditions: [],
            claim_procedure: null,
            required_documents: [],
            service_contacts: { phone: null, email: null, portal_url: null, address: null },
          },
          field_confidence: {},
          evidence: [],
          missing_information: [],
          conflicts: [],
          verification_required: [],
        };
      },
      runClaimCopilotFn: async () => {
        handlerCalls.copilot += 1;
        return {
          claim_status: "insufficient_information",
          summary: "Stubbed for consent middleware test",
          warranty_validity: "uncertain",
          coverage_assessment: {
            confirmed_coverage: [],
            potential_coverage: [],
            potential_exclusions: [],
            unknown_information: [],
          },
          coverage_analysis: { covered_aspects: [], cited_clauses: [], reasoning: "" },
          exclusion_analysis: { potential_exclusions: [], cited_exclusions: [], risk_rating: "low", reasoning: "" },
          missing_information: [],
          follow_up_questions: [],
          risk_flags: [],
          recommended_actions: [],
          evidence_checklist: [],
          claim_draft: {
            subject: "Test",
            recipient_type: "Test",
            body: "Test body",
            evidence_attachments_list: [],
            requested_resolution: "Test",
            legal_basis_summary: "Test",
          },
          requires_human_verification: true,
          final_assessment: {
            status: "insufficient_information",
            overall_reasoning: "Test",
            supporting_clauses: [],
            evidence_gaps: [],
            confidence_score: 0.5,
            uncertainty_factors: [],
            recommended_actions: [],
            requires_human_verification: true,
            human_verification_reasons: [],
          },
        };
      },
      chatWithCopilotFn: async () => {
        handlerCalls.chat += 1;
        return { reply: "Stubbed chat reply" };
      },
    });

    const app = createServerApp({ distPath: tempDist, apiRouterOverride: customRouter });
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });

    const cleanup = () => {
      server.close();
      fs.rmSync(tempDist, { recursive: true, force: true });
    };

    const port = (server.address() as AddressInfo).port;
    return { baseUrl: `http://127.0.0.1:${port}`, handlerCalls, cleanup };
  }

  function aiBodies() {
    return {
      "/api/extract-document": {
        documentBase64: `data:image/png;base64,${PNG_1X1_BASE64}`,
        mimeType: "image/png",
        fileName: "test.png",
        consentAiProcessing: true, // Untrusted body field must never bypass Firestore
      },
      "/api/claim-copilot": {
        product: { id: "p1", name: "Phone", brand: "Acme", model: "M1" },
        reportedProblem: "No power",
        symptoms: ["No power"],
        consentAiProcessing: true,
      },
      "/api/chat-copilot": {
        message: "What next?",
        context: { product: { id: "p1", name: "Phone", brand: "Acme", model: "M1" }, history: [] },
        consentAiProcessing: true,
      },
    } as Record<string, Record<string, unknown>>;
  }

  test("Consent true allows all three AI routes and hits expected named Firestore database REST URL", async () => {
    const requestedUrls: string[] = [];
    const seenAuthHeaders: string[] = [];
    const { baseUrl, handlerCalls, cleanup } = await withConsentTestServer({
      firestoreMock: async (url, init) => {
        requestedUrls.push(url);
        const hdrs = (init?.headers || {}) as Record<string, string>;
        seenAuthHeaders.push(hdrs.Authorization || "");
        return new Response(
          JSON.stringify({ fields: { consentAiProcessing: { booleanValue: true } } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });

    try {
      const payloads = aiBodies();
      for (const route of ["/api/extract-document", "/api/claim-copilot", "/api/chat-copilot"]) {
        const res = await fetch(`${baseUrl}${route}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloads[route]),
        });
        assert.equal(res.status, 200, `Expected 200 on ${route}`);
      }
      assert.deepEqual(handlerCalls, { extract: 1, copilot: 1, chat: 1 });
      assert.equal(requestedUrls.length, 3);
      for (const u of requestedUrls) {
        assert.ok(
          u.includes("/projects/project-bee60241-86c9-44fa-aee/databases/ai-studio-warrantywiseai-df59ab7b-c19e-462a-b6dc-ff3150828e71/documents/users/uid_consent_tester"),
          `Unexpected Firestore REST URL: ${u}`
        );
      }
      for (const authHdr of seenAuthHeaders) {
        assert.equal(authHdr, "Bearer verified-firebase-id-token");
      }
    } finally {
      cleanup();
    }
  });

  test("Consent false rejects all three AI routes with HTTP 403 even if body has consentAiProcessing: true", async () => {
    const { baseUrl, handlerCalls, cleanup } = await withConsentTestServer({
      firestoreMock: async () =>
        new Response(
          JSON.stringify({ fields: { consentAiProcessing: { booleanValue: false } } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        ),
    });

    try {
      const payloads = aiBodies();
      for (const route of ["/api/extract-document", "/api/claim-copilot", "/api/chat-copilot"]) {
        const res = await fetch(`${baseUrl}${route}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloads[route]),
        });
        assert.equal(res.status, 403, `Expected 403 on ${route}`);
        const json = (await res.json()) as { code: string };
        assert.equal(json.code, "AI_CONSENT_REQUIRED");
      }
      assert.deepEqual(handlerCalls, { extract: 0, copilot: 0, chat: 0 });
    } finally {
      cleanup();
    }
  });

  test("Missing consent field or missing profile fails closed with HTTP 403, and /api/health still returns 200", async () => {
    let mode: "missing_field" | "missing_profile" = "missing_field";
    const { baseUrl, handlerCalls, cleanup } = await withConsentTestServer({
      firestoreMock: async () => {
        if (mode === "missing_field") {
          return new Response(
            JSON.stringify({ fields: { id: { stringValue: "uid_consent_tester" } } }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ error: { code: 404, status: "NOT_FOUND" } }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      },
    });

    try {
      const payloads = aiBodies();
      const r1 = await fetch(`${baseUrl}/api/claim-copilot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloads["/api/claim-copilot"]),
      });
      assert.equal(r1.status, 403);

      mode = "missing_profile";
      const r2 = await fetch(`${baseUrl}/api/extract-document`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloads["/api/extract-document"]),
      });
      assert.equal(r2.status, 403);

      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.deepEqual(handlerCalls, { extract: 0, copilot: 0, chat: 0 });
    } finally {
      cleanup();
    }
  });

  test("Firestore unavailable returns safe HTTP 503 and toggling consent off blocks immediately without caching", async () => {
    let state: "on" | "off" | "down" = "down";
    const { baseUrl, handlerCalls, cleanup } = await withConsentTestServer({
      firestoreMock: async () => {
        if (state === "down") {
          throw new Error("Simulated Firestore network outage");
        }
        return new Response(
          JSON.stringify({ fields: { consentAiProcessing: { booleanValue: state === "on" } } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });

    try {
      const payloads = aiBodies();

      // 1. Firestore outage -> 503
      const downRes = await fetch(`${baseUrl}/api/chat-copilot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloads["/api/chat-copilot"]),
      });
      assert.equal(downRes.status, 503);
      assert.deepEqual(handlerCalls, { extract: 0, copilot: 0, chat: 0 });

      // 2. Consent ON -> 200
      state = "on";
      const onRes = await fetch(`${baseUrl}/api/chat-copilot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloads["/api/chat-copilot"]),
      });
      assert.equal(onRes.status, 200);
      assert.equal(handlerCalls.chat, 1);

      // 3. Turned OFF -> immediate 403 on next request (never cached)
      state = "off";
      const offRes = await fetch(`${baseUrl}/api/chat-copilot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloads["/api/chat-copilot"]),
      });
      assert.equal(offRes.status, 403);
      assert.equal(handlerCalls.chat, 1);
    } finally {
      cleanup();
    }
  });

  test("Invalid token preserves HTTP 401 before consent check across default Express router", async () => {
    const tempDist = fs.mkdtempSync(path.join(os.tmpdir(), "ww-invtok-"));
    fs.writeFileSync(path.join(tempDist, "index.html"), "<!doctype html><html><body>OK</body></html>");
    const app = createServerApp({ distPath: tempDist });
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const port = (server.address() as AddressInfo).port;
      for (const route of ["/api/extract-document", "/api/claim-copilot", "/api/chat-copilot"]) {
        const res = await fetch(`http://127.0.0.1:${port}${route}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer invalid.jwt.token",
          },
          body: JSON.stringify({ consentAiProcessing: true }),
        });
        assert.equal(res.status, 401, `Expected 401 for invalid token on ${route}`);
      }
      const health = await fetch(`http://127.0.0.1:${port}/api/health`);
      assert.equal(health.status, 200);
    } finally {
      server.close();
      fs.rmSync(tempDist, { recursive: true, force: true });
    }
  });

  test("firebase.json configures named Firestore database array and storage.rules accurately", () => {
    const fbJsonPath = path.resolve(process.cwd(), "firebase.json");
    const appletCfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    const fbConfig = JSON.parse(fs.readFileSync(fbJsonPath, "utf8")) as {
      firestore?: Array<{ database: string; rules: string }>;
      storage?: { rules: string };
    };
    const appletCfg = JSON.parse(fs.readFileSync(appletCfgPath, "utf8")) as {
      projectId: string;
      firestoreDatabaseId: string;
    };

    assert.equal(appletCfg.projectId, "project-bee60241-86c9-44fa-aee");
    assert.equal(
      appletCfg.firestoreDatabaseId,
      "ai-studio-warrantywiseai-df59ab7b-c19e-462a-b6dc-ff3150828e71"
    );
    assert.ok(Array.isArray(fbConfig.firestore), "firestore must use CLI array syntax for named database");
    assert.equal(fbConfig.firestore.length, 1);
    assert.equal(fbConfig.firestore[0].database, appletCfg.firestoreDatabaseId);
    assert.equal(fbConfig.firestore[0].rules, "firestore.rules");
    assert.equal(fbConfig.storage?.rules, "storage.rules");

    assert.ok(fs.existsSync(path.resolve(process.cwd(), fbConfig.firestore[0].rules)));
    assert.ok(fs.existsSync(path.resolve(process.cwd(), fbConfig.storage.rules)));
  });
});

after(async () => {
  try {
    await terminate(db);
  } catch {
    // Ignore
  }
  // Allow Node event loop to exit cleanly
  setTimeout(() => process.exit(0), 50);
});
