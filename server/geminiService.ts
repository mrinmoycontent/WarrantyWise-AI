/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import dotenv from "dotenv";
import type {
  DocumentExtractionResult,
  DocumentType,
  ClaimCopilotAnalysis,
  ProductItem,
  WarrantyRecord,
  ServiceRecord,
  SafeRecommendedAction,
  EvidenceChecklistItem,
  FinalAssessment,
} from "../src/types/warranty.ts";
import {
  classifySupportingDocuments,
  isPolicyDocumentType,
  isProofOfPurchaseType,
  normalizeDocumentType,
} from "../src/utils/documentClassification.ts";
import { buildProductSpecificRecommendedActions } from "../src/utils/claimSafety.ts";

dotenv.config();

export type ExtractionErrorCode =
  | "MISSING_GEMINI_KEY"
  | "GEMINI_AUTH_ERROR"
  | "GEMINI_QUOTA_EXCEEDED"
  | "GEMINI_MODEL_ERROR"
  | "INVALID_DOCUMENT"
  | "DOCUMENT_TOO_LARGE"
  | "EXTRACTION_RESPONSE_ERROR"
  | "SERVER_ERROR";

export const DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview";

export function getActiveGeminiModel(): string {
  const configured = (process.env.GEMINI_MODEL || "").trim();
  return configured || DEFAULT_GEMINI_MODEL;
}

export function isGeminiConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || "").trim());
}

/** Structured, sanitized service error preserving HTTP status and actionable error code. */
export class ExtractionServiceError extends Error {
  readonly code: ExtractionErrorCode;
  readonly httpStatus: number;
  readonly model?: string;
  readonly upstreamStatus?: number;
  readonly retryable: boolean;

  constructor(
    code: ExtractionErrorCode,
    httpStatus: number,
    message: string,
    options?: { model?: string; upstreamStatus?: number; retryable?: boolean }
  ) {
    super(message);
    this.name = "ExtractionServiceError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.model = options?.model;
    this.upstreamStatus = options?.upstreamStatus;
    this.retryable = Boolean(options?.retryable);
  }
}

let cachedKey = "";
let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;
  if (cachedClient && cachedKey === apiKey) return cachedClient;
  cachedKey = apiKey;
  cachedClient = new GoogleGenAI({ apiKey });
  return cachedClient;
}

function parseUpstreamErrorMetadata(err: unknown): {
  status?: number;
  apiStatus?: string;
  rawMessage: string;
} {
  const errObj = typeof err === "object" && err !== null ? (err as Record<string, unknown>) : {};
  let status = typeof errObj.status === "number" ? errObj.status : undefined;
  let apiStatus = typeof errObj.code === "string" ? errObj.code : undefined;
  const rawMessage = err instanceof Error ? err.message : String(err || "");

  // @google/genai ApiError often embeds a JSON payload in err.message
  const jsonStart = rawMessage.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      if (parsed.error) {
        if (!status && typeof parsed.error.code === "number") status = parsed.error.code;
        if (!apiStatus && typeof parsed.error.status === "string") apiStatus = parsed.error.status;
      }
    } catch {
      // Non-JSON message
    }
  }

  return { status, apiStatus, rawMessage };
}

/** Classifies upstream Gemini/runtime failures without leaking credentials or prompt contents. */
export function classifyGeminiError(err: unknown, model?: string): ExtractionServiceError {
  if (err instanceof ExtractionServiceError) return err;

  const { status, apiStatus, rawMessage } = parseUpstreamErrorMetadata(err);
  const lower = rawMessage.toLowerCase();
  const isAbortOrTimeout =
    (err instanceof Error && err.name === "AbortError") ||
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("aborted");

  if (
    status === 401 ||
    status === 403 ||
    apiStatus === "PERMISSION_DENIED" ||
    apiStatus === "UNAUTHENTICATED" ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid")
  ) {
    return new ExtractionServiceError(
      "GEMINI_AUTH_ERROR",
      502,
      "AI service authentication failed. Verify the server GEMINI_API_KEY and API permissions.",
      { model, upstreamStatus: status, retryable: false }
    );
  }

  if (
    status === 429 ||
    apiStatus === "RESOURCE_EXHAUSTED" ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return new ExtractionServiceError(
      "GEMINI_QUOTA_EXCEEDED",
      429,
      "Gemini AI quota or rate limit was reached. Wait a moment and retry, or enter product details manually.",
      { model, upstreamStatus: status || 429, retryable: true }
    );
  }

  if (
    status === 413 ||
    lower.includes("request entity too large") ||
    lower.includes("payload size") ||
    lower.includes("exceeds the maximum")
  ) {
    return new ExtractionServiceError(
      "DOCUMENT_TOO_LARGE",
      413,
      "The uploaded document is too large for processing. Compress it under 10 MB and retry.",
      { model, upstreamStatus: status || 413, retryable: false }
    );
  }

  if (
    status === 400 &&
    (lower.includes("image") ||
      lower.includes("pdf") ||
      lower.includes("unable to process input") ||
      lower.includes("unsupported mime") ||
      lower.includes("corrupt") ||
      lower.includes("decode") ||
      lower.includes("invalid_argument"))
  ) {
    const isThinkingConfigIssue = lower.includes("thinkinglevel") || lower.includes("thinking");
    if (!isThinkingConfigIssue) {
      return new ExtractionServiceError(
        "INVALID_DOCUMENT",
        400,
        "The uploaded file could not be read as a valid document. Upload a clear PDF, JPG, PNG, or WEBP file.",
        { model, upstreamStatus: 400, retryable: false }
      );
    }
  }

  if (
    isAbortOrTimeout ||
    status === 503 ||
    status === 504 ||
    status === 502 ||
    status === 500 ||
    status === 404 ||
    apiStatus === "UNAVAILABLE" ||
    apiStatus === "NOT_FOUND" ||
    apiStatus === "DEADLINE_EXCEEDED"
  ) {
    const message = isAbortOrTimeout || status === 503 || apiStatus === "UNAVAILABLE"
      ? "The AI model is temporarily overloaded or timed out. Retry shortly or enter the details manually."
      : "The configured Gemini model could not process this request.";
    return new ExtractionServiceError("GEMINI_MODEL_ERROR", 503, message, {
      model,
      upstreamStatus: status || (isAbortOrTimeout ? 504 : 503),
      retryable: true,
    });
  }

  return new ExtractionServiceError(
    "SERVER_ERROR",
    500,
    "An unexpected server error occurred during AI processing. Please retry or enter details manually.",
    { model, upstreamStatus: status, retryable: false }
  );
}

function getCandidateModels(): string[] {
  const primary = getActiveGeminiModel();
  const list = [primary, DEFAULT_GEMINI_MODEL, "gemini-3.1-flash-lite"];
  return Array.from(new Set(list));
}

async function generateWithModelFallback(options: {
  contents: unknown;
  systemInstruction: string;
  responseSchema?: unknown;
  responseMimeType?: string;
  timeoutMs?: number;
  requestId?: string;
  operation: string;
}): Promise<{ text: string; modelUsed: string }> {
  const client = getAiClient();
  if (!client) {
    throw new ExtractionServiceError(
      "MISSING_GEMINI_KEY",
      503,
      "AI extraction is not configured because GEMINI_API_KEY is missing on the server."
    );
  }

  const candidates = getCandidateModels();
  const timeoutMs = options.timeoutMs ?? 30000;
  let lastError: ExtractionServiceError | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const config: Record<string, unknown> = {
        systemInstruction: options.systemInstruction,
        abortSignal: controller.signal,
      };
      if (options.responseMimeType) config.responseMimeType = options.responseMimeType;
      if (options.responseSchema) config.responseSchema = options.responseSchema;
      if (/^gemini-3/.test(model)) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const response = await client.models.generateContent({
        model,
        contents: options.contents as never,
        config: config as never,
      });
      clearTimeout(timer);

      const responseText = (response.text || "").trim();
      if (!responseText) {
        const finishReason = response.candidates?.[0]?.finishReason || "EMPTY";
        throw new ExtractionServiceError(
          "EXTRACTION_RESPONSE_ERROR",
          502,
          `The AI returned an empty response (${finishReason}). Retry with a clearer document or enter details manually.`,
          { model }
        );
      }

      return { text: responseText, modelUsed: model };
    } catch (err: unknown) {
      clearTimeout(timer);
      const classified = classifyGeminiError(err, model);
      lastError = classified;

      console.warn(`[${options.operation}] model attempt failed`, {
        requestId: options.requestId || "n/a",
        model,
        code: classified.code,
        upstreamStatus: classified.upstreamStatus ?? null,
        hasNextFallback: classified.retryable && i < candidates.length - 1,
      });

      if (!classified.retryable) {
        throw classified;
      }
    }
  }

  throw lastError!;
}

/** Parses JSON from model output, stripping accidental markdown code fences. */
function parseStructuredJson<T>(rawText: string, model: string): T {
  const stripped = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(stripped) as T;
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Parsed value is not a JSON object");
    }
    return parsed;
  } catch {
    throw new ExtractionServiceError(
      "EXTRACTION_RESPONSE_ERROR",
      502,
      "The AI returned malformed JSON for this document. Please retry or enter the details manually.",
      { model }
    );
  }
}

/**
 * Robust extraction schema for Module 1 Document Extraction Engine
 */
const documentExtractionSchema = {
  type: Type.OBJECT,
  properties: {
    document_type: {
      type: Type.STRING,
      enum: [
        "invoice",
        "warranty_card",
        "warranty_booklet",
        "service_record",
        "receipt",
        "extended_contract",
        "unknown",
      ],
      description:
        "Type of document: invoice, warranty_card, warranty_booklet, service_record, receipt, extended_contract, or unknown",
    },
    extraction_status: {
      type: Type.STRING,
      enum: ["success", "partial", "failed", "needs_verification"],
      description: "Extraction quality: success, partial, failed, or needs_verification",
    },
    purchase: {
      type: Type.OBJECT,
      properties: {
        customer_name: { type: Type.STRING, nullable: true, description: "Customer name or null" },
        retailer_name: { type: Type.STRING, nullable: true, description: "Retailer or seller name or null" },
        invoice_number: { type: Type.STRING, nullable: true, description: "Invoice number or null" },
        order_id: { type: Type.STRING, nullable: true, description: "Order ID or transaction reference or null" },
        purchase_date: {
          type: Type.STRING,
          nullable: true,
          description: "Date of purchase in YYYY-MM-DD format if identifiable, or preserve raw text if ambiguous, or null",
        },
        delivery_date: { type: Type.STRING, nullable: true, description: "Delivery date or null" },
        price: { type: Type.NUMBER, nullable: true, description: "Total price paid numeric or null" },
        currency: {
          type: Type.STRING,
          nullable: true,
          description:
            "Standard 3-letter ISO 4217 currency code detected from invoice text or symbols (e.g., INR for ₹ or Rs, USD for US$, EUR for €, GBP for £, CAD for C$, AUD for A$, SGD for S$, AED for AED/Dhs, JPY for ¥). Return null if no currency can be determined.",
        },
      },
      required: ["customer_name", "retailer_name", "invoice_number", "order_id", "purchase_date", "price", "currency"],
    },
    product: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: "Name of the product or empty string if unreadable" },
        brand: { type: Type.STRING, description: "Brand / manufacturer or empty string if unreadable" },
        model: { type: Type.STRING, nullable: true, description: "Model number or name or null" },
        serial_number: { type: Type.STRING, nullable: true, description: "Serial number or IMEI or null" },
        category: {
          type: Type.STRING,
          nullable: true,
          description: "Category (e.g. Electronics, Home Appliances, Computing, Audio) or null",
        },
        quantity: { type: Type.NUMBER, nullable: true, description: "Quantity purchased or null" },
      },
      required: ["name", "brand", "model", "serial_number", "category"],
    },
    warranty: {
      type: Type.OBJECT,
      properties: {
        provider: { type: Type.STRING, nullable: true, description: "Warranty provider or guarantor name or null" },
        type: {
          type: Type.STRING,
          nullable: true,
          enum: ["manufacturer", "extended", "retailer", "commercial", "none"],
          description: "manufacturer, extended, retailer, commercial, none, or null",
        },
        duration_months: { type: Type.NUMBER, nullable: true, description: "Warranty duration in months or null" },
        start_date: { type: Type.STRING, nullable: true, description: "Warranty start date YYYY-MM-DD or null" },
        end_date: { type: Type.STRING, nullable: true, description: "Warranty expiry date YYYY-MM-DD or null" },
        parts_coverage: {
          type: Type.STRING,
          nullable: true,
          description: "Exact parts coverage only when explicitly stated in this document; otherwise null",
        },
        labour_coverage: {
          type: Type.STRING,
          nullable: true,
          description: "Exact labour coverage only when explicitly stated in this document; otherwise null",
        },
        special_coverage: {
          type: Type.STRING,
          nullable: true,
          description: "Any special coverage (e.g. screen, compressor, motor) or null",
        },
        exclusions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            "Only verbatim exclusions explicitly printed in the uploaded document. For invoices and receipts, return an empty array unless an exclusion is explicitly printed there. Never infer common or generic exclusions.",
        },
        conditions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Only conditions explicitly printed in the uploaded document. Never infer standard conditions.",
        },
        claim_procedure: { type: Type.STRING, nullable: true, description: "Instructions on how to file a claim or null" },
        required_documents: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "List of documents required when claiming",
        },
        service_contacts: {
          type: Type.OBJECT,
          properties: {
            phone: { type: Type.STRING, nullable: true, description: "Support phone number or null" },
            email: { type: Type.STRING, nullable: true, description: "Support email or null" },
            portal_url: { type: Type.STRING, nullable: true, description: "Service portal URL or website or null" },
            physical_address: { type: Type.STRING, nullable: true, description: "Authorized service address or null" },
          },
        },
      },
      required: ["provider", "type", "duration_months", "exclusions", "conditions", "required_documents"],
    },
    field_confidence: {
      type: Type.OBJECT,
      description:
        "Confidence scores between 0.0 and 1.0 for extracted fields (e.g. product_name, serial_number, purchase_date, warranty_duration)",
      properties: {
        product_name: { type: Type.NUMBER },
        brand: { type: Type.NUMBER },
        model: { type: Type.NUMBER },
        serial_number: { type: Type.NUMBER },
        purchase_date: { type: Type.NUMBER },
        price: { type: Type.NUMBER },
        warranty_duration: { type: Type.NUMBER },
        exclusions: { type: Type.NUMBER },
      },
    },
    evidence: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          field: { type: Type.STRING, description: "Target field name (e.g. product_name, price, currency, warranty_provider, warranty_duration, warranty_start_date, warranty_end_date, parts_coverage, labour_coverage, exclusions, conditions)" },
          page_number: { type: Type.INTEGER, description: "Page number (1-indexed)" },
          source_quote: { type: Type.STRING, description: "Verbatim text snippet from the document" },
        },
        required: ["field", "page_number", "source_quote"],
      },
      description:
        "Citations of exact snippets supporting every extracted value, including currency symbol/code with price and each printed warranty field (provider, duration, start date, expiry date, coverage, exclusions, conditions).",
    },
    missing_information: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Key expected fields that were missing or not visible in the document",
    },
    conflicts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          field: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: ["field", "description"],
      },
      description: "Contradictory information found in the document",
    },
    verification_required: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          field: { type: Type.STRING },
          reason: { type: Type.STRING },
          suggested_action: { type: Type.STRING },
        },
        required: ["field", "reason", "suggested_action"],
      },
      description: "Fields where confidence is low, blurred, ambiguous, or requires human sign-off",
    },
  },
  required: [
    "document_type",
    "extraction_status",
    "purchase",
    "product",
    "warranty",
    "field_confidence",
    "evidence",
    "missing_information",
    "conflicts",
    "verification_required",
  ],
};

/**
 * Extract warranty and product details from uploaded document image/pdf
 */
export async function extractDocumentWithGemini(
  base64Data: string,
  mimeType: string,
  fileName?: string,
  requestId?: string
): Promise<DocumentExtractionResult> {
  const cleanMime = (mimeType || "image/jpeg").trim().toLowerCase();
  const pureBase64 = (base64Data.includes("base64,")
    ? base64Data.split("base64,")[1]
    : base64Data
  ).replace(/\s+/g, "");

  if (!pureBase64) {
    throw new ExtractionServiceError(
      "INVALID_DOCUMENT",
      400,
      "The uploaded document payload is empty. Please re-select the file and retry."
    );
  }

  const prompt = `You are WarrantyWise AI's literal document extraction engine. Read ONLY the uploaded document. Do not use general product knowledge or remembered manufacturer policies.

DOCUMENT SOURCE RULES:
1. First classify the document strictly as one of: invoice, receipt, warranty_card, warranty_booklet, extended_contract, service_record, or unknown.
   - Purchase invoices, tax invoices, order confirmations, and sales receipts MUST ALWAYS be classified as "invoice" or "receipt" (proof of purchase), NEVER "warranty_card" or "warranty_booklet", even if a warranty period or coverage note is printed on them.
   - Repair bills, workshop job sheets, diagnostic sheets, and service receipts MUST retain "service_record".
   - Only standalone warranty certificates/cards ("warranty_card"), official policy booklets/terms ("warranty_booklet"), or extended warranty contracts ("extended_contract") are warranty documents.
2. An invoice/receipt is proof of purchase. Extract product, seller, invoice number, purchase date, price and currency. If warranty details (such as warranty provider, duration in months, start/expiry dates, coverage, exclusions, conditions, claim procedure, or required documents) ARE explicitly printed on this invoice/receipt, extract ONLY those printed facts and cite their exact verbatim quotes in evidence, while keeping document_type as "invoice" or "receipt". Never invent missing warranty terms, exclusions, coverage clauses, or claim requirements.
3. A warranty card/booklet/extended contract may contain warranty terms. Extract only clauses explicitly visible in that uploaded document.
4. Never infer a 12-month warranty, a warranty provider, coverage percentages, free labour, free replacement, exclusions, claim procedure, required documents or contact details.
5. For EVERY populated warranty field (provider, duration_months, start_date, end_date, parts_coverage, labour_coverage, exclusions, conditions, claim_procedure, required_documents, service_contacts), ALWAYS include a matching verbatim evidence entry citing the exact text snippet printed in the document (use clear field names like warranty_provider, warranty_duration, warranty_start_date, warranty_end_date, parts_coverage, labour_coverage, exclusions, conditions). If parts and labour coverage are stated together in one printed sentence, cite that exact sentence verbatim. Do not invent page numbers.
6. Missing values must be JSON null (never placeholder strings like "NOT_SPECIFIED", "N/A", or "null"), 0/null for numeric duration, or empty arrays as appropriate. Do not fill gaps with plausible values.
7. Preserve ambiguous dates verbatim and flag them for user verification.
8. Detect currency from printed evidence. ₹, Rs. or INR means INR. C$, CAD means CAD; A$, AUD means AUD; S$, SGD means SGD; € means EUR; £ means GBP; AED/Dhs means AED; US$ or explicit USD means USD. A bare $ is ambiguous unless context clearly identifies the currency. Never default to USD. Include the verbatim price+currency text (e.g. "Rs. 79,900.00" or "₹1,49,990") in evidence.
9. Return field-level confidence and exact verbatim evidence quotes. If evidence is absent, mark the field for verification.
10. File name hint is for display only and MUST NOT be used to guess the product or populate fields: ${fileName || "uploaded_document"}.`;

  const { text, modelUsed } = await generateWithModelFallback({
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: cleanMime,
            data: pureBase64,
          },
        },
        {
          text: prompt,
        },
      ],
    },
    systemInstruction:
      "You are a literal document extraction engine, not a warranty expert. Transcribe only what is visible in the supplied file. Never use product knowledge to fill missing invoice or policy fields. Never invent clauses, exclusions, page numbers, retailer details, dates, serial numbers, coverage or warranty duration.",
    responseMimeType: "application/json",
    responseSchema: documentExtractionSchema,
    timeoutMs: 45000,
    requestId,
    operation: "extract-document",
  });

  const parsed = parseStructuredJson<DocumentExtractionResult>(text, modelUsed);
  if (!parsed.product || !parsed.purchase || !parsed.warranty) {
    throw new ExtractionServiceError(
      "EXTRACTION_RESPONSE_ERROR",
      502,
      "The AI returned an incomplete extraction structure. Retry or enter details manually.",
      { model: modelUsed }
    );
  }

  return sanitizeExtractionResult(parsed);
}

/**
 * Module 2: Autonomous Claim Copilot
 */
const claimCopilotSchema = {
  type: Type.OBJECT,
  properties: {
    claim_status: {
      type: Type.STRING,
      description: "Allowed statuses: potentially_covered, potentially_excluded, expired, insufficient_information, manual_review_required",
    },
    summary: {
      type: Type.STRING,
      description: "Concise summary of the situation, warranty standing, and key finding",
    },
    warranty_validity: {
      type: Type.STRING,
      description: "Allowed: valid, expired, uncertain, insufficient_information",
    },
    coverage_assessment: {
      type: Type.OBJECT,
      properties: {
        confirmed_coverage: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              aspect: { type: Type.STRING },
              supporting_clause: {
                type: Type.OBJECT,
                properties: {
                  document_name: { type: Type.STRING },
                  page_number: { type: Type.INTEGER },
                  exact_supporting_text: { type: Type.STRING },
                  is_verified_clause: { type: Type.BOOLEAN },
                  source_type: { type: Type.STRING, description: "uploaded_document or ai_interpretation" },
                  relevance: { type: Type.STRING },
                },
                required: ["document_name", "exact_supporting_text", "is_verified_clause", "source_type", "relevance"],
              },
              reasoning: { type: Type.STRING },
            },
            required: ["aspect", "supporting_clause", "reasoning"],
          },
        },
        potential_coverage: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              aspect: { type: Type.STRING },
              supporting_clause: {
                type: Type.OBJECT,
                properties: {
                  document_name: { type: Type.STRING },
                  page_number: { type: Type.INTEGER },
                  exact_supporting_text: { type: Type.STRING },
                  is_verified_clause: { type: Type.BOOLEAN },
                  source_type: { type: Type.STRING },
                  relevance: { type: Type.STRING },
                },
                required: ["document_name", "exact_supporting_text", "is_verified_clause", "source_type", "relevance"],
              },
              conditions_needed: { type: Type.STRING },
              reasoning: { type: Type.STRING },
            },
            required: ["aspect", "conditions_needed", "reasoning"],
          },
        },
        potential_exclusions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              exclusion_text: { type: Type.STRING },
              cited_clause: {
                type: Type.OBJECT,
                properties: {
                  document_name: { type: Type.STRING },
                  page_number: { type: Type.INTEGER },
                  exact_supporting_text: { type: Type.STRING },
                  is_verified_clause: { type: Type.BOOLEAN },
                  source_type: { type: Type.STRING },
                  relevance: { type: Type.STRING },
                },
              },
              risk_level: { type: Type.STRING, description: "low, medium, or high" },
              why_not_automatic_rejection: {
                type: Type.STRING,
                description: "Must explain why this potential exclusion does NOT automatically reject the claim, but is an area to clarify.",
              },
              mitigation_or_clarification: { type: Type.STRING },
            },
            required: ["exclusion_text", "risk_level", "why_not_automatic_rejection", "mitigation_or_clarification"],
          },
        },
        unknown_information: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              item: { type: Type.STRING },
              impact_on_coverage: { type: Type.STRING },
              suggested_clarification: { type: Type.STRING },
            },
            required: ["item", "impact_on_coverage", "suggested_clarification"],
          },
        },
      },
      required: ["confirmed_coverage", "potential_coverage", "potential_exclusions", "unknown_information"],
    },
    coverage_analysis: {
      type: Type.OBJECT,
      properties: {
        covered_aspects: { type: Type.ARRAY, items: { type: Type.STRING } },
        cited_clauses: { type: Type.ARRAY, items: { type: Type.STRING } },
        reasoning: { type: Type.STRING },
      },
      required: ["covered_aspects", "cited_clauses", "reasoning"],
    },
    exclusion_analysis: {
      type: Type.OBJECT,
      properties: {
        potential_exclusions: { type: Type.ARRAY, items: { type: Type.STRING } },
        cited_exclusions: { type: Type.ARRAY, items: { type: Type.STRING } },
        risk_rating: { type: Type.STRING, description: "low, medium, or high" },
        reasoning: { type: Type.STRING },
      },
      required: ["potential_exclusions", "cited_exclusions", "risk_rating", "reasoning"],
    },
    missing_information: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Evidence or facts missing to solidify the claim",
    },
    follow_up_questions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Actionable, clear questions to ask the user to clarify ambiguity",
    },
    risk_flags: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          severity: { type: Type.STRING, description: "info, warning, or critical" },
          flag: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
        required: ["severity", "flag", "explanation"],
      },
    },
    recommended_actions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          step: { type: Type.INTEGER },
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          urgency: { type: Type.STRING, description: "immediate, standard, or optional" },
          safety_precaution: { type: Type.STRING, description: "Safe, non-invasive handling instruction tailored to product category and defect" },
          rma_dependent: { type: Type.BOOLEAN, description: "True if action requires waiting for written provider-approved inspection, collection, or return instructions (and any provider-required reference number) before dispatch" },
        },
        required: ["step", "title", "description", "urgency"],
      },
    },
    evidence_checklist: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          item: { type: Type.STRING },
          status: { type: Type.STRING, description: "Must be: provided, missing_and_required, recommended, or not_applicable" },
          reason: { type: Type.STRING },
          required_by_policy: { type: Type.BOOLEAN },
          policy_citation: { type: Type.STRING },
        },
        required: ["item", "status", "reason"],
      },
    },
    claim_draft: {
      type: Type.OBJECT,
      properties: {
        subject: { type: Type.STRING, description: "Formal email/letter subject line" },
        recipient_type: { type: Type.STRING, description: "Manufacturer Support, Retailer Claims, or Extended Warranty Administrator" },
        body: { type: Type.STRING, description: "Complete, assertive, evidence-grounded claim letter body" },
        evidence_attachments_list: { type: Type.ARRAY, items: { type: Type.STRING } },
        requested_resolution: { type: Type.STRING, description: "Repair, replacement, or refund" },
        legal_basis_summary: { type: Type.STRING, description: "Consumer law / warranty clause basis citation" },
      },
      required: ["subject", "recipient_type", "body", "evidence_attachments_list", "requested_resolution", "legal_basis_summary"],
    },
    requires_human_verification: { type: Type.BOOLEAN },
    verification_notes: { type: Type.STRING },
    final_assessment: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING },
        overall_reasoning: { type: Type.STRING },
        supporting_clauses: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              document_name: { type: Type.STRING },
              page_number: { type: Type.INTEGER },
              exact_supporting_text: { type: Type.STRING },
              is_verified_clause: { type: Type.BOOLEAN },
              source_type: { type: Type.STRING },
              relevance: { type: Type.STRING },
            },
            required: ["document_name", "exact_supporting_text", "is_verified_clause", "source_type", "relevance"],
          },
        },
        evidence_gaps: { type: Type.ARRAY, items: { type: Type.STRING } },
        confidence_score: { type: Type.NUMBER },
        uncertainty_factors: { type: Type.ARRAY, items: { type: Type.STRING } },
        recommended_actions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              step: { type: Type.INTEGER },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              urgency: { type: Type.STRING },
              safety_precaution: { type: Type.STRING },
              rma_dependent: { type: Type.BOOLEAN },
            },
            required: ["step", "title", "description", "urgency"],
          },
        },
        requires_human_verification: { type: Type.BOOLEAN },
        human_verification_reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        "status",
        "overall_reasoning",
        "supporting_clauses",
        "evidence_gaps",
        "confidence_score",
        "uncertainty_factors",
        "recommended_actions",
        "requires_human_verification",
        "human_verification_reasons",
      ],
    },
  },
  required: [
    "claim_status",
    "summary",
    "warranty_validity",
    "coverage_assessment",
    "coverage_analysis",
    "exclusion_analysis",
    "missing_information",
    "follow_up_questions",
    "risk_flags",
    "recommended_actions",
    "evidence_checklist",
    "claim_draft",
    "requires_human_verification",
    "final_assessment",
  ],
};

export interface ClaimSupportingDocumentInput {
  id?: string;
  fileName: string;
  documentType: DocumentType;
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

function resolvePolicyAndInvoiceContext(request: ClaimCopilotRequest) {
  const classifiedDocs = classifySupportingDocuments(
    request.supportingDocumentRecords,
    request.supportingDocuments
  );
  const purchaseDocs = classifiedDocs.filter((d) => d.role === "purchase_proof");
  const policyDocs = classifiedDocs.filter((d) => d.role === "warranty_policy");
  const serviceDocs = classifiedDocs.filter((d) => d.role === "service_record");

  const warranty = request.warranty;
  const warrDocType = warranty?.sourceDocumentType
    ? normalizeDocumentType(warranty.sourceDocumentType)
    : undefined;
  const policyIdMatchesPurchaseDoc = Boolean(
    warranty?.policyDocumentId && purchaseDocs.some((d) => d.id === warranty.policyDocumentId)
  );
  const policyRefMatchesPurchaseDoc = Boolean(
    warranty?.warrantyDocumentRef &&
      purchaseDocs.some(
        (d) => d.fileName.toLowerCase() === warranty.warrantyDocumentRef!.trim().toLowerCase()
      )
  );
  const isManualWarranty =
    Boolean(warranty) &&
    (warranty?.verificationStatus === "manual_unverified" ||
      (warranty?.entrySource === "manual" && !warranty?.hasPolicyDocument && policyDocs.length === 0));
  const isInvoiceWarranty =
    Boolean(warranty) &&
    !isManualWarranty &&
    policyDocs.length === 0 &&
    (warranty?.verificationStatus === "extracted_from_invoice" ||
      isProofOfPurchaseType(warrDocType) ||
      policyIdMatchesPurchaseDoc ||
      policyRefMatchesPurchaseDoc ||
      (!warranty?.hasPolicyDocument && purchaseDocs.length > 0 && Boolean(warranty?.sourceDocumentId || warranty?.policyDocumentId)));

  const hasVerifiedPolicyDocument =
    policyDocs.length > 0 ||
    (!policyIdMatchesPurchaseDoc &&
      !policyRefMatchesPurchaseDoc &&
      !isInvoiceWarranty &&
      !isManualWarranty &&
      (Boolean(warranty?.hasPolicyDocument) ||
        Boolean(
          (warranty?.policyTermsExcerpt || "").trim() && !isProofOfPurchaseType(warrDocType)
        )));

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
  };
}

export async function runClaimCopilot(
  request: ClaimCopilotRequest
): Promise<ClaimCopilotAnalysis> {
  const ctx = resolvePolicyAndInvoiceContext(request);
  const warrantySourceLabel = ctx.hasVerifiedPolicyDocument
    ? "Attached / Verified Warranty Policy Document"
    : ctx.isInvoiceWarranty
    ? "Extracted from Proof of Purchase (Invoice/Receipt) — Not a Complete Warranty Policy Handbook"
    : request.warranty
    ? "Customer Manual Entry — Unverified by Uploaded Policy Document"
    : "No Warranty Record Supplied";

  const systemInstruction = `You are WarrantyWise AI Claim Copilot, an evidence-based consumer warranty analysis assistant, not a manufacturer or warranty provider.
STRICT INSTRUCTION SET:
1. POLICY & SOURCE PROVENANCE:
   - Distinguish strictly between proof of purchase (invoice/receipt), official warranty policy documents (warranty card/policy booklet/extended contract), service records, and manual user entry.
   - NEVER treat or cite an invoice or manually entered summary as an official warranty policy handbook.
   - Confirmed Coverage requires a verbatim clause from an uploaded warranty policy document. Potential Coverage requires real uploaded evidence (policy clause or explicit invoice-printed term clearly labeled as proof of purchase).
   - Never declare exclusions absent when no official warranty policy document has been supplied.
   - Use all existing dates (purchaseDate, warranty startDate, warranty endDate); never report existing dates or serial numbers as missing.
2. FOUR-TIER COVERAGE ASSESSMENT:
   - Strictly partition into: confirmed_coverage, potential_coverage, potential_exclusions, unknown_information.
   - NEVER equate a potential exclusion with automatic claim rejection. Consolidate duplicate evidence gaps without repeating items.
3. EVIDENCE CHECKLIST:
   - Classify each item strictly as: 'provided', 'missing_and_required' (ONLY if explicitly mandated in an attached verified warranty policy document), 'recommended' (helpful but not policy-mandated), or 'not_applicable'.
   - Keep 'recommended' and 'missing_and_required' strictly distinct.
4. PRODUCT- & DEFECT-SPECIFIC SAFE ACTIONS:
   - Tailor safety precautions strictly to the product category (${request.product.category || request.product.name}) and reported defect (never apply mains-appliance/breaker precautions to handhelds/laptops).
   - Never make absolute claims that any third-party/unauthorized repair automatically voids coverage; recommend provider-approved procedures and waiting for written inspection, collection, or return instructions (and any provider-required reference number) before dispatch.
5. FINAL ASSESSMENT:
   - Set requires_human_verification: true whenever policy text is absent, potential exclusions require facts, or eligibility needs provider confirmation.`;

  const prompt = `Assess the following warranty claim case:
PRODUCT:
- Name: ${request.product.name}
- Brand: ${request.product.brand}
- Model: ${request.product.model || "Not provided"}
- Serial Number: ${request.product.serialNumber || "Not provided"}
- Category: ${request.product.category || "Not specified"}
- Purchase Date: ${request.product.purchaseDate || "Not provided"}
- Retailer: ${request.product.retailer || "Not provided"}
- Purchase Price: ${request.product.purchasePrice ? `${request.product.purchasePrice} ${request.product.currency || ""}` : "Not provided"}

WARRANTY RECORD (SOURCE: ${warrantySourceLabel}):
- Provider: ${request.warranty?.provider || "Not provided"}
- Type: ${request.warranty?.warrantyType || "Not provided"}
- Duration Months: ${request.warranty?.durationMonths || 0}
- Recorded Start Date: ${request.warranty?.startDate || "Not provided"}
- Recorded Expiry Date: ${request.warranty?.endDate || "Not provided"}
- Parts Coverage: ${request.warranty?.partsCoverage || "Not provided"}
- Labour Coverage: ${request.warranty?.labourCoverage || "Not provided"}
- Documented Exclusions: ${request.warranty?.exclusions?.length ? request.warranty.exclusions.join("; ") : ctx.hasVerifiedPolicyDocument ? "None listed in supplied document" : "Unavailable (no official policy document supplied)"}
- Documented Conditions: ${request.warranty?.conditions?.length ? request.warranty.conditions.join("; ") : "None documented"}
- Official Policy Excerpt: "${ctx.verifiedPolicyText || "No official warranty policy document supplied"}"
- Invoice-Printed Warranty Summary: "${ctx.invoiceWarrantyText || "None"}"

ATTACHED SUPPORTING DOCUMENTS:
- Proof of Purchase Documents: ${ctx.purchaseDocs.length ? ctx.purchaseDocs.map((d) => `${d.fileName} (${d.roleLabel})`).join(", ") : "None"}
- Warranty Policy Documents: ${ctx.policyDocs.length ? ctx.policyDocs.map((d) => `${d.fileName} (${d.roleLabel})`).join(", ") : "None"}
- Service / Diagnostic Records: ${ctx.serviceDocs.length ? ctx.serviceDocs.map((d) => `${d.fileName} (${d.roleLabel})`).join(", ") : "None"}

REPORTED ISSUE:
- Problem Description: ${request.reportedProblem}
- Problem Date: ${request.problemDate}
- Selected Symptoms: ${request.symptoms.join(", ") || "None"}
- Prior Repairs: ${request.previousRepairs || "None reported"}
- Physical Damage / Accidental Drop: ${request.physicalDamage || "None"}
- Service History: ${request.serviceHistory?.length ? JSON.stringify(request.serviceHistory) : "None"}

Generate the complete structured JSON analysis adhering strictly to the 5 mandates above.`;

  const { text, modelUsed } = await generateWithModelFallback({
    contents: prompt,
    systemInstruction,
    responseMimeType: "application/json",
    responseSchema: claimCopilotSchema,
    timeoutMs: 45000,
    operation: "claim-copilot",
  });

  const parsed = parseStructuredJson<ClaimCopilotAnalysis>(text, modelUsed);
  return sanitizeClaimAnalysis(parsed, request);
}

/**
 * Chat continuation with Claim Copilot
 */
export async function chatWithCopilot(
  message: string,
  context: {
    product: ProductItem;
    warranty?: WarrantyRecord;
    currentAnalysis?: ClaimCopilotAnalysis;
    history: Array<{ role: "user" | "assistant"; content: string }>;
  }
): Promise<{ reply: string; updatedAnalysis?: Partial<ClaimCopilotAnalysis> }> {
  const historyText = context.history
    .map((h) => `${h.role === "user" ? "User" : "WarrantyWise Copilot"}: ${h.content}`)
    .join("\n");

  const prompt = `Context:
Product: ${context.product.name} (${context.product.brand} ${context.product.model})
Warranty Status: ${context.product.status} (Provider: ${context.warranty?.provider || "Manufacturer"})
Claim Status: ${context.currentAnalysis?.claim_status || "evaluating"}

Recent Conversation:
${historyText}

User says: "${message}"

Respond as WarrantyWise AI Claim Copilot. Be helpful, professional, evidence-focused, objective, and consumer-advocating while avoiding false guarantees. If the user clarifies a fact (e.g. confirms no water damage, provides a receipt date), incorporate it. Keep response crisp, structured, and empathetic.`;

  try {
    const { text } = await generateWithModelFallback({
      contents: prompt,
      systemInstruction:
        "You are WarrantyWise AI Claim Copilot. Speak directly to the consumer in natural, supportive, objective language. Avoid disclaimers overload, but never guarantee warranty payout.",
      timeoutMs: 30000,
      operation: "chat-copilot",
    });

    return {
      reply: text || "I have analyzed your update. Let's incorporate this into your claim documentation.",
    };
  } catch (err) {
    console.warn("Copilot chat API error:", err instanceof ExtractionServiceError ? err.code : "unknown");
  }

  // Fallback intelligent conversation
  return {
    reply: `I understand. Regarding your ${context.product.name}, having this detail documented strengthens your claim position against provider pushback. I've noted this fact and recommend keeping photos or receipts on hand. Would you like me to adjust the wording of your formal claim draft to reflect this?`,
  };
}

function formatProductTitle(brand?: string | null, name?: string | null): string {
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

function cleanNullableString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^(null|undefined|n\/a|na|none|not[_\s]?(specified|provided|available|applicable)|unknown)$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Sanitizes and validates extraction results
 */
export function sanitizeExtractionResult(data: DocumentExtractionResult): DocumentExtractionResult {
  const evidence = Array.isArray(data.evidence)
    ? data.evidence.filter((item) => item && typeof item.source_quote === "string" && item.source_quote.trim())
    : [];
  const normalizeWs = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const evidenceText = evidence.map((item) => item.source_quote).join(" ");
  const normalizedEvidence = (fieldNames: string[]) =>
    evidence.filter((item) => {
      const f = String(item.field || "").toLowerCase();
      return fieldNames.some((alias) => f === alias || f.includes(alias));
    });

  const generalWarrantyQuotes = evidence
    .filter((item) => {
      const f = String(item.field || "").toLowerCase();
      const q = String(item.source_quote || "");
      return /warr|policy|cover|exclus|condit|claim|service|support|period|duration|valid|expir/.test(f) ||
        /\b(warrant|guarantee|coverage|valid|expir|exclusion|claim procedure)\b/i.test(q);
    })
    .map((item) => normalizeWs(item.source_quote || ""));

  const getQuotesFor = (fieldNames: string[]) => {
    const specific = normalizedEvidence(fieldNames).map((item) => normalizeWs(item.source_quote || ""));
    return Array.from(new Set([...specific, ...generalWarrantyQuotes]));
  };

  const supportedText = (value: unknown, fieldNames: string[], allowTokenSubsetFromSpecificQuote = false) => {
    const cleaned = cleanNullableString(value);
    if (!cleaned) return null;
    const normCleaned = normalizeWs(cleaned);
    const quotes = getQuotesFor(fieldNames);
    if (quotes.some((quote) => quote.includes(normCleaned))) {
      return cleaned;
    }
    if (allowTokenSubsetFromSpecificQuote) {
      const specificQuotes = normalizedEvidence(fieldNames).map((item) => normalizeWs(item.source_quote || ""));
      const tokens = normCleaned
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      if (
        tokens.length >= 2 &&
        specificQuotes.some((quote) => tokens.every((token) => quote.includes(token)))
      ) {
        return cleaned;
      }
    }
    return null;
  };

  const dateMatchesQuote = (cleaned: string, quotes: string[]): boolean => {
    const norm = normalizeWs(cleaned);
    if (quotes.some((q) => q.includes(norm))) return true;
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleaned);
    if (!isoMatch) return false;
    const [, yyyy, mm, dd] = isoMatch;
    const monthNames = [
      "jan", "feb", "mar", "apr", "may", "jun",
      "jul", "aug", "sep", "oct", "nov", "dec",
    ];
    const mShort = monthNames[Number(mm) - 1] || "";
    const dInt = String(Number(dd));
    const mInt = String(Number(mm));
    return quotes.some((q) => {
      if (!q.includes(yyyy)) return false;
      const hasNumericCombo =
        q.includes(`${yyyy}/${mm}/${dd}`) ||
        q.includes(`${yyyy}.${mm}.${dd}`) ||
        q.includes(`${dd}/${mm}/${yyyy}`) ||
        q.includes(`${dd}-${mm}-${yyyy}`) ||
        q.includes(`${dd}.${mm}.${yyyy}`) ||
        q.includes(`${dInt}/${mInt}/${yyyy}`) ||
        q.includes(`${mInt}/${dInt}/${yyyy}`) ||
        q.includes(`${mm}/${dd}/${yyyy}`);
      const hasTextMonth = Boolean(mShort && q.includes(mShort) && (q.includes(dd) || q.includes(dInt)));
      return hasNumericCombo || hasTextMonth;
    });
  };

  const supportedWarrantyDate = (value: unknown, fieldNames: string[]) => {
    const cleaned = cleanNullableString(value);
    if (!cleaned) return null;
    const quotes = getQuotesFor(fieldNames);
    if (quotes.length === 0) return null;
    return dateMatchesQuote(cleaned, quotes) ? cleaned : null;
  };

  const supportedList = (values: unknown, fieldNames: string[]) => {
    if (!Array.isArray(values)) return [];
    const quotes = getQuotesFor(fieldNames);
    return values.filter((value) => {
      const cleaned = cleanNullableString(value);
      return Boolean(cleaned && quotes.some((quote) => quote.includes(normalizeWs(cleaned))));
    });
  };

  const rawType = String(data.document_type || "unknown").trim().toLowerCase();
  let normalizedType = normalizeDocumentType(rawType);
  const hasInvoiceHeader = /\b(tax invoice|retail invoice|commercial invoice|proforma invoice|invoice no|invoice number|gstin|bill to|subtotal|grand total|total paid|amount payable)\b/i.test(
    evidenceText
  );
  const hasReceiptHeader = /\b(sales receipt|payment receipt|cash memo|pos receipt|receipt no|receipt number)\b/i.test(
    evidenceText
  );
  const hasServiceHeader = /\b(service report|diagnostic report|repair order|work order|job sheet|technician notes|inspection report)\b/i.test(
    evidenceText
  );
  const hasStandalonePolicyHeader = /\b(warranty booklet|official warranty terms|general terms and conditions|extended service contract|extended warranty contract|extended warranty plan|warranty registration card)\b/i.test(
    evidenceText
  );
  const hasPurchaseBillingSignals = Boolean(
    cleanNullableString(data.purchase?.invoice_number) ||
      (typeof data.purchase?.price === "number" && data.purchase.price > 0)
  );

  // Never classify an invoice/receipt as a complete warranty policy simply because it prints warranty info
  if (hasServiceHeader && !hasInvoiceHeader && !hasReceiptHeader) {
    normalizedType = "service_record";
  } else if (
    (normalizedType === "warranty_card" || normalizedType === "warranty_booklet" || normalizedType === "unknown") &&
    !hasStandalonePolicyHeader &&
    (hasInvoiceHeader || (hasPurchaseBillingSignals && !rawType.includes("card") && !rawType.includes("booklet")))
  ) {
    normalizedType = hasReceiptHeader && !hasInvoiceHeader ? "receipt" : "invoice";
  } else if (normalizedType === "unknown" && hasReceiptHeader) {
    normalizedType = "receipt";
  }
  const documentType = normalizedType;

  // Currency must be grounded in a printed symbol/code in a document evidence quote.
  let currency: string | null = null;
  if (/₹|\bINR\b|\bRs\.?\s?[\d,]/i.test(evidenceText)) currency = "INR";
  else if (/C\$|\bCAD\b/i.test(evidenceText)) currency = "CAD";
  else if (/A\$|\bAUD\b/i.test(evidenceText)) currency = "AUD";
  else if (/S\$|\bSGD\b/i.test(evidenceText)) currency = "SGD";
  else if (/€|\bEUR\b/i.test(evidenceText)) currency = "EUR";
  else if (/£|\bGBP\b/i.test(evidenceText)) currency = "GBP";
  else if (/\bAED\b|\bDhs\b/i.test(evidenceText)) currency = "AED";
  else if (/US\$|\bUSD\b/i.test(evidenceText)) currency = "USD";
  else if (/\bJPY\b|¥/i.test(evidenceText)) currency = "JPY";
  else if (/\bCHF\b/i.test(evidenceText)) currency = "CHF";
  else {
    const modelCurrency = cleanNullableString(data.purchase?.currency)?.toUpperCase() || null;
    if (modelCurrency && /^[A-Z]{3}$/.test(modelCurrency) && evidenceText.toUpperCase().includes(modelCurrency)) {
      currency = modelCurrency;
    }
  }

  // Validate explicitly printed warranty details across all document types (including
  // invoices that visibly state warranty provider, duration, dates, coverage, or exclusions).
  const durationQuotes = getQuotesFor(["warranty_duration", "duration_months", "warranty_period", "warranty"]);
  const hasExplicitDurationQuote = durationQuotes.some((quote) =>
    /\b(\d+|one|two|three|four|five|six|twelve|twenty[\s-]?four|thirty[\s-]?six)\s*(?:-|\s)?(month|months|mo|mos|year|years|yr|yrs)\b|\b(month|months|year|years)\b/i.test(
      quote
    )
  );
  const warrantyStart = supportedWarrantyDate(data.warranty?.start_date, [
    "warranty_start_date",
    "start_date",
    "warranty.start_date",
    "warranty_period",
    "warranty_start",
    "commencement",
  ]);
  const warrantyEnd = supportedWarrantyDate(data.warranty?.end_date, [
    "warranty_end_date",
    "end_date",
    "warranty.end_date",
    "expiry_date",
    "warranty_expiry",
    "warranty_period",
    "valid_until",
  ]);
  const duration =
    Number(data.warranty?.duration_months) > 0 &&
    (hasExplicitDurationQuote || Boolean(warrantyStart && warrantyEnd))
      ? Number(data.warranty?.duration_months)
      : 0;

  const hasExplicitWarrantySignal =
    duration > 0 ||
    Boolean(warrantyStart) ||
    Boolean(warrantyEnd) ||
    generalWarrantyQuotes.length > 0;

  const warrantyProvider = hasExplicitWarrantySignal
    ? supportedText(data.warranty?.provider, [
        "provider",
        "warranty_provider",
        "manufacturer",
        "warranty",
        "brand",
      ])
    : null;

  const partsCoverage = hasExplicitWarrantySignal
    ? supportedText(data.warranty?.parts_coverage, ["parts_coverage", "coverage"], true)
    : null;
  const labourCoverage = hasExplicitWarrantySignal
    ? supportedText(data.warranty?.labour_coverage, ["labour_coverage", "labor_coverage", "service_coverage", "coverage"], true)
    : null;
  const specialCoverage = hasExplicitWarrantySignal
    ? supportedText(data.warranty?.special_coverage, ["special_coverage", "coverage"])
    : null;
  const exclusions = hasExplicitWarrantySignal
    ? supportedList(data.warranty?.exclusions, ["exclusions", "exclusion"])
    : [];
  const conditions = hasExplicitWarrantySignal
    ? supportedList(data.warranty?.conditions, ["conditions", "warranty_conditions"])
    : [];
  const claimProcedure = hasExplicitWarrantySignal
    ? supportedText(data.warranty?.claim_procedure, ["claim_procedure", "procedure"])
    : null;
  const requiredDocuments = hasExplicitWarrantySignal
    ? supportedList(data.warranty?.required_documents, ["required_documents", "documents_required"])
    : [];
  const serviceContacts = hasExplicitWarrantySignal
    ? {
        phone: supportedText(data.warranty?.service_contacts?.phone, ["service_phone", "phone", "contact"]),
        email: supportedText(data.warranty?.service_contacts?.email, ["service_email", "email", "contact"]),
        portal_url: supportedText(data.warranty?.service_contacts?.portal_url, ["service_portal", "portal_url", "contact"]),
        physical_address: supportedText(data.warranty?.service_contacts?.physical_address, ["service_address", "physical_address", "contact"]),
      }
    : {};

  const hasAnyWarrantyOutput = Boolean(
    warrantyProvider ||
      duration > 0 ||
      warrantyStart ||
      warrantyEnd ||
      partsCoverage ||
      labourCoverage ||
      specialCoverage ||
      exclusions.length > 0 ||
      conditions.length > 0 ||
      claimProcedure ||
      requiredDocuments.length > 0
  );

  const allowedWarrantyTypes = ["manufacturer", "extended", "retailer", "commercial", "none"];
  const rawWarrType = cleanNullableString(data.warranty?.type)?.toLowerCase() || "";
  const warrantyType =
    hasAnyWarrantyOutput && allowedWarrantyTypes.includes(rawWarrType)
      ? (rawWarrType as DocumentExtractionResult["warranty"]["type"])
      : hasAnyWarrantyOutput && rawWarrType !== "none" && (duration > 0 || Boolean(warrantyStart) || Boolean(warrantyEnd))
      ? "manufacturer"
      : null;

  const allowedStatuses = ["success", "partial", "failed", "needs_verification"];
  const rawStatus = String(data.extraction_status || "needs_verification").toLowerCase();
  const extractionStatus = (allowedStatuses.includes(rawStatus)
    ? rawStatus
    : "needs_verification") as DocumentExtractionResult["extraction_status"];

  return {
    document_type: documentType,
    extraction_status: extractionStatus,
    purchase: {
      customer_name: cleanNullableString(data.purchase?.customer_name),
      retailer_name: cleanNullableString(data.purchase?.retailer_name),
      invoice_number: cleanNullableString(data.purchase?.invoice_number),
      order_id: cleanNullableString(data.purchase?.order_id),
      purchase_date: cleanNullableString(data.purchase?.purchase_date),
      delivery_date: cleanNullableString(data.purchase?.delivery_date),
      price: typeof data.purchase?.price === "number" && !Number.isNaN(data.purchase.price) ? data.purchase.price : null,
      currency,
    },
    product: {
      name: cleanNullableString(data.product?.name) || "",
      brand: cleanNullableString(data.product?.brand) || "",
      model: cleanNullableString(data.product?.model),
      serial_number: cleanNullableString(data.product?.serial_number),
      category: cleanNullableString(data.product?.category),
      quantity: typeof data.product?.quantity === "number" && !Number.isNaN(data.product.quantity) ? data.product.quantity : null,
    },
    warranty: {
      provider: warrantyProvider,
      type: warrantyType,
      duration_months: duration,
      start_date: warrantyStart,
      end_date: warrantyEnd,
      parts_coverage: partsCoverage,
      labour_coverage: labourCoverage,
      special_coverage: specialCoverage,
      exclusions,
      conditions,
      claim_procedure: claimProcedure,
      required_documents: requiredDocuments,
      service_contacts: serviceContacts,
    },
    field_confidence: data.field_confidence || {},
    evidence,
    missing_information: Array.isArray(data.missing_information) ? data.missing_information : [],
    conflicts: Array.isArray(data.conflicts) ? data.conflicts : [],
    verification_required: Array.isArray(data.verification_required) ? data.verification_required : [],
  };
}

function parseCalendarUtcMs(dateStr?: string | null): number | null {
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

function deriveExpiryYmd(startDate?: string, durationMonths?: number): string {
  if (!startDate?.trim() || !durationMonths || durationMonths <= 0) return "";
  const ms = parseCalendarUtcMs(startDate);
  if (ms === null) return "";
  const d = new Date(ms);
  d.setUTCMonth(d.getUTCMonth() + Math.floor(durationMonths));
  return d.toISOString().split("T")[0];
}

function normalizeTextKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function deduplicateStringsByMeaning(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const cleaned = String(raw || "").trim();
    if (!cleaned) continue;
    const key = normalizeTextKey(cleaned);
    if (!key || seen.has(key)) continue;
    const isDuplicate = Array.from(seen).some(
      (existing) => existing === key || (existing.length > 18 && key.length > 18 && (existing.includes(key) || key.includes(existing)))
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
  if (/\b(won'?t\s+turn\s+on|will\s+not\s+turn\s+on|not\s+turning\s+on|won'?t\s+power\s+on|does\s+not\s+turn\s+on|no\s+power|not\s+booting|won'?t\s+boot)\b/.test(lower)) {
    concepts.add("__power_on__");
  }
  if (/\b(flicker|flickering|flickers|display\s+lines?|screen\s+lines?|green\s+line|vertical\s+line|display\s+glitch)\b/.test(lower)) {
    concepts.add("__display_flicker__");
  }
  if (/\b(battery\s+drains?|draining\s+(fast|quickly)|rapid\s+battery\s+drain|battery\s+lasts?\s+(under|less)|battery\s+dies)\b/.test(lower)) {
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

function stemSymptomToken(tok: string): string {
  return tok
    .replace(/ing$/, "")
    .replace(/ed$/, "")
    .replace(/es$/, "")
    .replace(/s$/, "");
}

function areSymptomsSemanticallySame(primaryText: string, candidateText: string): boolean {
  const normA = normalizeTextKey(primaryText);
  const normB = normalizeTextKey(candidateText);
  if (!normA || !normB) return false;
  if (normA === normB || (normB.length >= 6 && normA.includes(normB))) return true;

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

function isPolicyGapText(text: string): boolean {
  return /\b(warranty policy|policy terms|policy text|policy document|warranty booklet|warranty card|warranty terms|written terms|terms and conditions|exclusions?)\b/i.test(
    text
  );
}

/**
 * Sanitizes and validates claim copilot analysis cleanly across invoices, warranty documents, and manual entries.
 */
export function sanitizeClaimAnalysis(
  analysis: ClaimCopilotAnalysis,
  request: ClaimCopilotRequest
): ClaimCopilotAnalysis {
  const ctx = resolvePolicyAndInvoiceContext(request);
  const warranty = request.warranty;
  const {
    classifiedDocs,
    purchaseDocs,
    policyDocs,
    serviceDocs,
    isManualWarranty,
    isInvoiceWarranty,
    hasVerifiedPolicyDocument,
    verifiedPolicyText,
    invoiceWarrantyText,
  } = ctx;

  const policySourceName = policyDocs[0]?.fileName || warranty?.warrantyDocumentRef || "Attached warranty document";
  const purchaseSourceName = purchaseDocs[0]?.fileName || warranty?.sourceDocumentName || "Attached proof of purchase";
  const containsPolicyText = Boolean(hasVerifiedPolicyDocument && verifiedPolicyText);
  const actualExclusions = Array.isArray(warranty?.exclusions) ? warranty!.exclusions.filter(Boolean) : [];

  const recordedStart = warranty?.startDate?.trim() || "";
  const recordedEnd =
    warranty?.endDate?.trim() ||
    deriveExpiryYmd(recordedStart, Number(warranty?.durationMonths) || 0);
  const endUtc = parseCalendarUtcMs(recordedEnd);
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dateValid = endUtc !== null;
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

  // Tier 1: Confirmed Coverage requires verified warranty policy text
  const verifiedCoverage = containsPolicyText
    ? (analysis.coverage_assessment?.confirmed_coverage || [])
        .filter((item) => verifiedPolicyQuote(item.supporting_clause?.exact_supporting_text))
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
  const potentialCoverage = (analysis.coverage_assessment?.potential_coverage || [])
    .filter((item) => {
      const q = item.supporting_clause?.exact_supporting_text;
      if (containsPolicyText && verifiedPolicyQuote(q)) return true;
      if (!containsPolicyText && isInvoiceWarranty && verifiedInvoiceQuote(q)) return true;
      return false;
    })
    .map((item) => {
      const q = item.supporting_clause?.exact_supporting_text;
      const fromPolicy = containsPolicyText && verifiedPolicyQuote(q);
      return {
        ...item,
        conditions_needed: fromPolicy
          ? item.conditions_needed
          : `${item.conditions_needed ? `${item.conditions_needed} ` : ""}(Printed on proof of purchase only; obtain official warranty policy wording to confirm defect terms.)`.trim(),
        supporting_clause: {
          ...item.supporting_clause!,
          document_name: fromPolicy
            ? item.supporting_clause?.document_name || policySourceName
            : `${purchaseSourceName} (Proof of Purchase)`,
          is_verified_clause: fromPolicy,
          source_type: "uploaded_document" as const,
        },
      };
    });

  // Add invoice-printed factual summary into Potential Coverage if invoice extracted coverage/duration and no Potential item exists
  if (potentialCoverage.length === 0 && !containsPolicyText && isInvoiceWarranty && invoiceWarrantyText && warranty) {
    potentialCoverage.push({
      aspect: `Recorded warranty period (${warranty.durationMonths > 0 ? `${warranty.durationMonths} months` : warranty.provider || "from invoice"})`,
      supporting_clause: {
        document_name: `${purchaseSourceName} (Proof of Purchase — Invoice)`,
        page_number: null,
        exact_supporting_text: invoiceWarrantyText,
        is_verified_clause: false,
        source_type: "uploaded_document",
        relevance: "Explicitly printed warranty information on the proof of purchase invoice; not a complete warranty policy handbook.",
      },
      conditions_needed:
        "Supply official manufacturer warranty policy terms to confirm defect eligibility, repair scope, and exclusions.",
      reasoning:
        "The proof of purchase states basic warranty details, which indicate potential eligibility subject to full written policy terms.",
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
    if (dateValid && /\b(expiry date|end date|warranty expir|coverage end)\b/.test(t) && /\b(miss|not provided|unknown|absent|no expiry|not verified)\b/.test(t)) return true;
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

  if (!containsPolicyText) {
    if (isManualWarranty) {
      pushUnknown({
        item: "Warranty policy terms not supplied (details entered manually).",
        impact_on_coverage:
          "Manually entered warranty dates or notes are not verified policy evidence. Official coverage clauses and exclusions cannot be confirmed without a policy document.",
        suggested_clarification:
          "Upload the official warranty card or policy booklet, or request written warranty terms from the provider.",
      });
    } else if (isInvoiceWarranty) {
      pushUnknown({
        item: "Official warranty policy terms not supplied (only purchase invoice warranty info is available).",
        impact_on_coverage:
          "A purchase invoice establishes purchase and basic printed terms, but full written coverage clauses and exclusions remain unavailable until policy documentation is provided.",
        suggested_clarification:
          "Upload the manufacturer's warranty card or policy booklet, or request official written terms before dispatch.",
      });
    } else {
      pushUnknown({
        item: "Official warranty policy terms not supplied.",
        impact_on_coverage:
          "Coverage clauses, claim conditions, and applicable exclusions cannot be confirmed without policy terms.",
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

  // 1. Mark genuinely supplied documents first as 'provided'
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

  // 2. Evaluate policy-mandated requirements next (only when backed by verified policy text)
  const resolveRequirementTopic = (text: string): string => {
    const lower = text.toLowerCase();
    if (/\b(invoice|receipt|proof of purchase|bill)\b/.test(lower)) return "purchase_proof";
    if (/\b(warranty card|policy|booklet|certificate)\b/.test(lower)) return "policy_document";
    if (/\b(service|diagnostic|repair)\b/.test(lower)) return "service_record";
    return `req_${normalizeTextKey(text)}`;
  };

  if (containsPolicyText && warranty) {
    for (const reqDoc of warranty.requiredDocuments || []) {
      const cleanReq = String(reqDoc || "").trim();
      if (!cleanReq) continue;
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

  // 3. Add non-duplicated 'recommended' / 'not_applicable' guidance only for remaining topics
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
            ? `Policy document filename attached (${policySourceName}), though full clause text excerpt is not stored yet.`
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

  // Deduplicate symptoms semantically against reportedProblem and against other selected symptoms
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
    `Recorded warranty expiry date: ${recordedEnd ? `${recordedEnd} (${warrantyDateNote})` : "Not provided"}`,
    `Issue date: ${request.problemDate || "Not provided"}`,
    "",
    "Primary issue reported:",
    cleanedPrimaryIssue || "Not provided",
  ];

  if (uniqueSymptoms.length > 0) {
    claimBodyLines.push("", "Additional symptoms observed:", ...uniqueSymptoms.map((symptom) => `- ${symptom}`));
  }

  const uniqueAttachmentLabels = classifiedDocs.map((d) => `${d.fileName} — ${d.roleLabel}`);
  const policyCitationLines = verifiedCoverage.map((item) => {
    const c = item.supporting_clause;
    const pagePart = c.page_number ? ` (Page ${c.page_number})` : "";
    return `- ${c.document_name}${pagePart}: "${c.exact_supporting_text}"`;
  });

  claimBodyLines.push("", "Supporting documents referenced:");
  claimBodyLines.push(
    `- Proof of purchase: ${purchaseDocs.length > 0 ? purchaseDocs.map((d) => d.fileName).join(", ") : "Not Provided"}`
  );
  claimBodyLines.push(
    `- Warranty policy document: ${policyDocs.length > 0 ? policyDocs.map((d) => d.fileName).join(", ") : "Not Provided"}`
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
      "Policy document note: No separate official warranty policy booklet or card has been supplied with this request. Any warranty duration or dates referenced above come from purchase records or customer entry."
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
      ...(!containsPolicyText ? ["Attach or obtain the manufacturer warranty policy document to verify defect terms and exclusions."] : []),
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
      Array.isArray(analysis.follow_up_questions) && analysis.follow_up_questions.length
        ? analysis.follow_up_questions.filter((q) => !isFalseGapText(String(q || "")))
        : [
            !containsPolicyText
              ? "Do you have the manufacturer's warranty card or policy booklet for this product?"
              : "Has the manufacturer or authorised service centre inspected the product?",
            "Has the defect occurred under normal operating conditions without impact or liquid exposure?",
          ]
    ),
    risk_flags: Array.isArray(analysis.risk_flags) ? analysis.risk_flags : [],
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
