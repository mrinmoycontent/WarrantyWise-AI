/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import dotenv from "dotenv";
import type {
  DocumentExtractionResult,
  ClaimCopilotAnalysis,
  ProductItem,
  WarrantyRecord,
  ServiceRecord,
  SafeRecommendedAction,
  EvidenceChecklistItem,
  FinalAssessment,
} from "../src/types/warranty.ts";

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
2. An invoice/receipt is primarily proof of purchase. Extract product, seller, invoice number, purchase date, price and currency. If warranty details (such as warranty provider, duration in months, start/expiry dates, coverage, exclusions, conditions, claim procedure, or required documents) ARE explicitly printed on this invoice/receipt, extract ONLY those printed values and cite their exact verbatim quotes in evidence. Do NOT populate or invent warranty fields that are not visibly printed on the invoice/receipt.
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
          safety_precaution: { type: Type.STRING, description: "Safe handling instruction - never advise opening appliance or unsafe electrical testing" },
          rma_dependent: { type: Type.BOOLEAN, description: "True if action requires waiting for provider RMA authorization prior to return shipping" },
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

export interface ClaimCopilotRequest {
  product: ProductItem;
  warranty?: WarrantyRecord;
  reportedProblem: string;
  problemDate: string;
  symptoms: string[];
  previousRepairs?: string;
  physicalDamage?: string;
  supportingDocuments?: string[];
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  serviceHistory?: ServiceRecord[];
}

export async function runClaimCopilot(
  request: ClaimCopilotRequest
): Promise<ClaimCopilotAnalysis> {
  const systemInstruction = `You are WarrantyWise AI Claim Copilot, an evidence-based consumer warranty analysis assistant, not a manufacturer or warranty provider.
STRICT INSTRUCTION SET:
1. POLICY EVIDENCE:
   - A filename alone is NOT policy evidence. Only actual warranty document text supplied in the warranty record can support a clause.
   - Every cited warranty clause MUST come from an uploaded and verified warranty document if provided.
   - Include the document name, page number (or null if single page/receipt), and verbatim exact supporting text.
   - NEVER generate fictional section numbers, phantom warranty clauses, or hallucinated provider policies.
   - If no verified document text exists, do not create a citation, section, page number or clause. Put the issue under unknown_information instead.
   - Never generate common warranty terms, exclusions, legal rights, coverage or required documents from general knowledge.
   - If no verified document exists for a statement, set is_verified_clause: false and source_type: 'ai_interpretation' and clearly say it is not policy evidence.
2. COVERAGE ASSESSMENT:
   - Strictly partition coverage into four tiers:
     (a) Confirmed coverage: aspects directly guaranteed by verified policy clauses.
     (b) Potential coverage: eligible aspects that require factual proof or normal-use conditions.
     (c) Potential exclusions: contractual caveats or risk areas.
     (d) Unknown information: gaps in facts or missing diagnostic logs.
   - NEVER equate a potential exclusion with automatic claim rejection. Explain why it is an area for factual clarification rather than an outright disqualifier.
3. EVIDENCE CHECKLIST:
   - Classify each item strictly as one of:
     * 'provided' (already uploaded or provided)
     * 'missing_and_required' (REQUIRED ONLY if explicitly stated in uploaded warranty terms or provider rules)
     * 'recommended' (helpful for proving latency/manufacturing defect, but not legally mandatory)
     * 'not_applicable' (not applicable for this defect/model)
   - Do NOT mark items as 'missing_and_required' unless backed by actual warranty terms or provider instructions.
4. SAFE NEXT ACTIONS:
   - Provide safe, practical steps based on the reported defect.
   - NEVER recommend opening appliances, disassembling chassis, touching exposed wiring, testing high-voltage capacitors, or conducting unauthorized electrical probing (which void warranties and present electrocution/fire hazards).
   - Do NOT recommend shipping or mailing the item until the provider formally authorises the return (RMA) with shipping instructions.
5. FINAL ASSESSMENT:
   - Provide status, overall reasoning, supporting clauses with exact quotes, evidence gaps, numeric confidence score (0.0 to 1.0), and uncertainty factors.
   - Set requires_human_verification: true for any claim where validity is uncertain, potential exclusions carry high risk, or critical documents are absent.`;

  const prompt = `Assess the following warranty claim case:
PRODUCT:
- Name: ${request.product.name}
- Brand: ${request.product.brand}
- Model: ${request.product.model}
- Serial: ${request.product.serialNumber}
- Purchase Date: ${request.product.purchaseDate}
- Retailer: ${request.product.retailer}

WARRANTY CLAUSES & COVERAGE (VERIFIED UPLOADED RECORD):
- Provider: ${request.warranty?.provider || "Not provided"}
- Type: ${request.warranty?.warrantyType || "Not provided"}
- Period: ${request.warranty?.startDate || "Unknown"} to ${request.warranty?.endDate || "Unknown"}
- Parts Coverage: ${request.warranty?.partsCoverage || "Not provided in the saved warranty record"}
- Labour Coverage: ${request.warranty?.labourCoverage || "Not provided in the saved warranty record"}
- Exclusions in Record: ${request.warranty?.exclusions?.length ? request.warranty.exclusions.join("; ") : "None documented"}
- Conditions in Record: ${request.warranty?.conditions?.length ? request.warranty.conditions.join("; ") : "None documented"}
- Official Excerpt: "${request.warranty?.policyTermsExcerpt || "No warranty policy excerpt supplied"}
- Linked Document Files: ${request.supportingDocuments?.length ? request.supportingDocuments.join(", ") : "No linked warranty document supplied"}

REPORTED ISSUE:
- Problem Description: ${request.reportedProblem}
- Problem Date: ${request.problemDate}
- Specific Symptoms: ${request.symptoms.join(", ")}
- Prior Repairs: ${request.previousRepairs || "Not provided"}
- Physical Damage / Accidental Drop: ${request.physicalDamage || "Not provided"}
- Service History: ${request.serviceHistory ? JSON.stringify(request.serviceHistory) : "None"}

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
function sanitizeExtractionResult(data: DocumentExtractionResult): DocumentExtractionResult {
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
  const allowedTypes = [
    "invoice",
    "warranty_card",
    "warranty_booklet",
    "service_record",
    "receipt",
    "extended_contract",
    "unknown",
  ];
  let normalizedRawType = rawType;
  if (!allowedTypes.includes(normalizedRawType)) {
    if (normalizedRawType.includes("invoice")) normalizedRawType = "invoice";
    else if (normalizedRawType.includes("receipt")) normalizedRawType = "receipt";
    else if (normalizedRawType.includes("warranty") && normalizedRawType.includes("card")) normalizedRawType = "warranty_card";
    else if (normalizedRawType.includes("warranty") && (normalizedRawType.includes("booklet") || normalizedRawType.includes("policy") || normalizedRawType.includes("terms"))) normalizedRawType = "warranty_booklet";
    else if (normalizedRawType.includes("extended")) normalizedRawType = "extended_contract";
    else if (normalizedRawType.includes("service")) normalizedRawType = "service_record";
    else normalizedRawType = "unknown";
  }
  const documentType = normalizedRawType as DocumentExtractionResult["document_type"];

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

/**
 * Sanitizes and validates claim copilot analysis
 */
function sanitizeClaimAnalysis(
  analysis: ClaimCopilotAnalysis,
  request: ClaimCopilotRequest
): ClaimCopilotAnalysis {
  const warranty = request.warranty;
  const policyText = String(warranty?.policyTermsExcerpt || "").trim();
  const providedNames = Array.isArray(request.supportingDocuments) ? request.supportingDocuments.filter(Boolean) : [];
  const purchaseDocs = providedNames.filter((name) => /\((invoice|receipt)\)|invoice|receipt/i.test(name));
  const policyDocs = providedNames.filter((name) =>
    /\((warranty_card|warranty_booklet|extended_contract)\)|warranty|policy|booklet/i.test(name)
  );
  const policySourceName = policyDocs[0] || "Supplied warranty record";
  const containsPolicyText = Boolean(policyText);
  const actualExclusions = Array.isArray(warranty?.exclusions) ? warranty!.exclusions.filter(Boolean) : [];
  const warrantyEnd = warranty?.endDate ? new Date(warranty.endDate) : null;
  const dateValid = Boolean(warrantyEnd && !Number.isNaN(warrantyEnd.getTime()));
  const validity: ClaimCopilotAnalysis["warranty_validity"] =
    !dateValid ? "insufficient_information" :
    warrantyEnd!.getTime() < Date.now() ? "expired" : "valid";

  const normalizeWs = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const verifiedQuote = (quote?: string) =>
    Boolean(quote && policyText && normalizeWs(policyText).includes(normalizeWs(quote)));

  const verifiedCoverage = (analysis.coverage_assessment?.confirmed_coverage || [])
    .filter((item) => verifiedQuote(item.supporting_clause?.exact_supporting_text))
    .map((item) => ({
      ...item,
      supporting_clause: {
        ...item.supporting_clause,
        document_name: item.supporting_clause?.document_name || policySourceName,
        is_verified_clause: true,
        source_type: "uploaded_document" as const,
      },
    }));

  const potentialCoverage = (analysis.coverage_assessment?.potential_coverage || [])
    .filter((item) => containsPolicyText && item.supporting_clause && verifiedQuote(item.supporting_clause.exact_supporting_text))
    .map((item) => ({
      ...item,
      supporting_clause: {
        ...item.supporting_clause!,
        document_name: item.supporting_clause?.document_name || policySourceName,
        is_verified_clause: true,
        source_type: "uploaded_document" as const,
      },
    }));

  const potentialExclusions = actualExclusions.map((exclusion) => {
    const modelItem = (analysis.coverage_assessment?.potential_exclusions || [])
      .find((item) => item.exclusion_text?.trim().toLowerCase() === exclusion.trim().toLowerCase());
    return {
      exclusion_text: exclusion,
      cited_clause: containsPolicyText && verifiedQuote(modelItem?.cited_clause?.exact_supporting_text)
        ? {
            ...modelItem!.cited_clause!,
            document_name: modelItem!.cited_clause?.document_name || policySourceName,
            is_verified_clause: true,
            source_type: "uploaded_document" as const,
          }
        : undefined,
      risk_level: modelItem?.risk_level || "low" as const,
      why_not_automatic_rejection: "This is a term recorded in the supplied warranty information. Its application depends on the facts and the provider's assessment.",
      mitigation_or_clarification: "Ask the provider to explain whether this term applies to the reported fault.",
    };
  });

  const unknownInformation = Array.isArray(analysis.coverage_assessment?.unknown_information)
    ? analysis.coverage_assessment.unknown_information
    : [];
  if (!containsPolicyText) {
    unknownInformation.unshift({
      item: "The full warranty policy text has not been supplied.",
      impact_on_coverage: "Coverage and exclusions cannot be confirmed from the purchase invoice or product details alone.",
      suggested_clarification: "Upload the manufacturer's warranty card or policy booklet, or obtain the written terms from the provider.",
    });
  }
  if (!dateValid) {
    unknownInformation.push({
      item: "Warranty expiry date is not verified.",
      impact_on_coverage: "The current warranty validity cannot be established.",
      suggested_clarification: "Check the warranty card or provider's official coverage record.",
    });
  }

  const status: ClaimCopilotAnalysis["claim_status"] =
    validity === "expired" ? "expired" :
    !containsPolicyText ? "insufficient_information" :
    analysis.claim_status || "manual_review_required";

  const safeActions: SafeRecommendedAction[] = [
    {
      step: 1,
      title: "Review the saved product and purchase details",
      description: "Confirm the model, serial number and purchase date against the original invoice.",
      urgency: "immediate",
      safety_precaution: "Do not open or disassemble the product.",
      rma_dependent: false,
    },
    {
      step: 2,
      title: "Obtain the written warranty terms",
      description: "Use the manufacturer's official support channel to obtain the policy for this exact model and region.",
      urgency: "standard",
      safety_precaution: "Use contact details from the manufacturer's official website or your warranty document.",
      rma_dependent: false,
    },
    {
      step: 3,
      title: "Wait for provider instructions before returning the product",
      description: "Ask the provider for written inspection, collection or return instructions before shipping anything.",
      urgency: "standard",
      safety_precaution: "Do not ship the product until the provider confirms the return process.",
      rma_dependent: true,
    },
  ];

  const evidenceChecklist: EvidenceChecklistItem[] = [
    {
      item: "Purchase invoice (proof of purchase)",
      status: purchaseDocs.length > 0 ? "provided" : "recommended",
      reason: purchaseDocs.length > 0
        ? `Attached invoice evidence: ${purchaseDocs.join(", ")}. Confirms purchase details only (not policy coverage clauses).`
        : "Useful to confirm the purchase date, seller and product identity.",
      required_by_policy: false,
    },
    {
      item: "Manufacturer warranty document (policy terms)",
      status: containsPolicyText ? "provided" : "recommended",
      reason: containsPolicyText
        ? `Warranty policy evidence supplied (${policySourceName}).`
        : policyDocs.length > 0
          ? `Warranty document attached (${policyDocs.join(", ")}), though full clause text excerpt is not yet stored.`
          : "Needed to verify written coverage terms, duration, and exclusions.",
      required_by_policy: false,
    },
  ];

  const summary = validity === "expired"
    ? `The recorded warranty end date is ${warranty?.endDate}. The claim requires provider review; this assessment does not determine any separate statutory rights.`
    : !containsPolicyText
      ? "The purchase and product information can be reviewed, but the full warranty policy was not supplied. Claim eligibility is therefore unknown."
      : "The supplied warranty information has been reviewed against the reported issue. This is an evidence-based preliminary assessment, not a provider decision.";

  const cleanedPrimaryIssue = String(request.reportedProblem || "").trim();
  const uniqueSymptoms: string[] = [];
  for (const sym of Array.isArray(request.symptoms) ? request.symptoms : []) {
    const cleanSym = String(sym || "").trim();
    if (!cleanSym) continue;
    if (!uniqueSymptoms.some((existing) => existing.toLowerCase() === cleanSym.toLowerCase())) {
      uniqueSymptoms.push(cleanSym);
    }
  }
  const additionalSymptoms = uniqueSymptoms.filter(
    (sym) => sym.toLowerCase() !== cleanedPrimaryIssue.toLowerCase()
  );

  const policyCitationLines = verifiedCoverage.map((item) => {
    const c = item.supporting_clause;
    const pagePart = c.page_number ? ` (Page ${c.page_number})` : "";
    return `- ${c.document_name}${pagePart}: "${c.exact_supporting_text}"`;
  });

  const displayTitle = formatProductTitle(request.product.brand, request.product.name);

  const claimBodyLines: string[] = [
    "Dear Customer Support Team,",
    "",
    "I would like to request an assessment of the following product issue under any applicable warranty.",
    "",
    `Product: ${displayTitle}`,
    `Brand: ${request.product.brand || "Not provided"}`,
    `Model: ${request.product.model || "Not provided"}`,
    `Serial number: ${request.product.serialNumber || "Not provided"}`,
    `Purchase date: ${request.product.purchaseDate || "Not provided"}`,
    `Retailer: ${request.product.retailer || "Not provided"}`,
    `Issue date: ${request.problemDate || "Not provided"}`,
    "",
    "Primary issue reported:",
    cleanedPrimaryIssue || "Not provided",
  ];

  if (additionalSymptoms.length > 0) {
    claimBodyLines.push("", "Additional symptoms selected:", ...additionalSymptoms.map((symptom) => `- ${symptom}`));
  }

  if (purchaseDocs.length > 0 || policyDocs.length > 0 || policyCitationLines.length > 0) {
    claimBodyLines.push("", "Supporting records referenced:");
    if (purchaseDocs.length > 0) {
      claimBodyLines.push(`- Purchase invoice record: ${purchaseDocs.join(", ")}`);
    }
    if (policyDocs.length > 0) {
      claimBodyLines.push(`- Warranty document record: ${policyDocs.join(", ")}`);
    }
    if (policyCitationLines.length > 0) {
      claimBodyLines.push("Referenced warranty text:", ...policyCitationLines);
    }
  }

  claimBodyLines.push(
    "",
    "Please confirm the applicable warranty terms, whether an inspection is required, and the next steps. I can provide the purchase invoice and any additional evidence requested.",
    "",
    "Please provide written return or collection instructions before I dispatch the product.",
    "",
    "Regards,",
    "Customer"
  );

  const claimBody = claimBodyLines.join("\n");

  const finalAssessment: FinalAssessment = {
    status,
    overall_reasoning: summary,
    supporting_clauses: verifiedCoverage.map((item) => item.supporting_clause),
    evidence_gaps: [
      ...(!containsPolicyText ? ["Full warranty policy document"] : []),
      ...(!dateValid ? ["Verified warranty expiry date"] : []),
    ],
    confidence_score: containsPolicyText && dateValid ? 0.65 : 0.35,
    uncertainty_factors: [
      "AI assessment is not a manufacturer or warranty-provider decision.",
      ...(!containsPolicyText ? ["No full warranty policy text was supplied."] : []),
    ],
    recommended_actions: safeActions,
    requires_human_verification: true,
    human_verification_reasons: ["Confirm the applicable written warranty terms and the provider's claim decision."],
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
        ? "Only clauses whose quoted text matches the supplied warranty policy excerpt are treated as verified."
        : "No verified coverage clause could be established from the supplied source text.",
    },
    exclusion_analysis: {
      potential_exclusions: actualExclusions,
      cited_exclusions: potentialExclusions
        .filter((item) => item.cited_clause)
        .map((item) => item.cited_clause!.exact_supporting_text),
      risk_rating: potentialExclusions.some((item) => item.risk_level === "high") ? "high" : potentialExclusions.length ? "medium" : "low",
      reasoning: actualExclusions.length
        ? "These exclusions were present in the saved warranty record. Their applicability to this fault has not been determined."
        : "No exclusions were supplied. No generic exclusions have been added.",
    },
    missing_information: Array.isArray(analysis.missing_information) ? analysis.missing_information : [],
    follow_up_questions: Array.isArray(analysis.follow_up_questions) ? analysis.follow_up_questions : [
      "Can you provide the warranty card or policy booklet for this exact product?",
      "Has the manufacturer or authorised service centre inspected the product?",
    ],
    risk_flags: Array.isArray(analysis.risk_flags) ? analysis.risk_flags : [],
    recommended_actions: safeActions,
    evidence_checklist: evidenceChecklist,
    claim_draft: {
      subject: `Warranty assessment request: ${displayTitle}`,
      recipient_type: "Manufacturer or warranty provider support",
      body: claimBody,
      evidence_attachments_list: providedNames,
      requested_resolution: "Please inspect the reported issue and advise on the remedy available under the applicable written warranty.",
      legal_basis_summary: "No legal conclusion is made. This draft requests an assessment under the applicable written warranty terms.",
    },
    requires_human_verification: true,
    verification_notes: "Review and edit this draft. It includes only product details and symptoms supplied for this assessment; confirm all details before sending.",
    final_assessment: finalAssessment,
  };
}
