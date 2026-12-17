/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth } from "./firebase.ts";
import type {
  DocumentExtractionResult,
  DocumentType,
  ClaimCopilotAnalysis,
  ProductItem,
  WarrantyRecord,
  ServiceRecord,
} from "../types/warranty.ts";

export type ApiErrorCode =
  | "MISSING_GEMINI_KEY"
  | "GEMINI_AUTH_ERROR"
  | "GEMINI_QUOTA_EXCEEDED"
  | "GEMINI_MODEL_ERROR"
  | "INVALID_DOCUMENT"
  | "DOCUMENT_TOO_LARGE"
  | "EXTRACTION_RESPONSE_ERROR"
  | "API_ROUTING_ERROR"
  | "AI_CONSENT_REQUIRED"
  | "AUTH_ERROR"
  | "SERVER_ERROR";

export class ApiClientError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly requestId?: string;

  constructor(message: string, code: ApiErrorCode, status: number, requestId?: string) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

function inferCodeFromStatus(status: number): ApiErrorCode {
  if (status === 401) return "AUTH_ERROR";
  if (status === 403) return "AI_CONSENT_REQUIRED";
  if (status === 413) return "DOCUMENT_TOO_LARGE";
  if (status === 400 || status === 415) return "INVALID_DOCUMENT";
  if (status === 429) return "GEMINI_QUOTA_EXCEEDED";
  if (status === 502 || status === 503 || status === 504) return "GEMINI_MODEL_ERROR";
  return "SERVER_ERROR";
}

async function authenticatedJsonHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ApiClientError(
      "Please sign in before using document scanning or Claim Copilot.",
      "AUTH_ERROR",
      401
    );
  }
  const idToken = await currentUser.getIdToken(forceRefresh);
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${idToken}`,
  };
}

/**
 * Safely reads an API HTTP response without attempting to parse HTML error pages or
 * SPA fallback documents as JSON.
 */
export async function parseSafeApiResponse<T>(
  res: Response,
  fallbackMessage: string,
  unwrapData = true
): Promise<T> {
  if (res.type === "opaqueredirect" || res.status === 0) {
    throw new ApiClientError(
      "API request was blocked or redirected unexpectedly. Verify the Express /api backend is reachable.",
      "API_ROUTING_ERROR",
      res.status || 502
    );
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trim();
  const looksLikeHtml =
    contentType.includes("text/html") || /^\s*(?:<!doctype|<html)\b/i.test(rawText);

  if (looksLikeHtml) {
    throw new ApiClientError(
      `API routing error: the server returned an HTML page instead of JSON (HTTP ${res.status || 200}). Verify the Express /api backend is running.`,
      "API_ROUTING_ERROR",
      res.status || 502
    );
  }

  if (!trimmed) {
    throw new ApiClientError(
      `${fallbackMessage} (${res.status || "empty response"})`,
      inferCodeFromStatus(res.status),
      res.status || 502
    );
  }

  const isJsonContentType = contentType.includes("json");
  const looksLikeJsonObjectOrArray = trimmed.startsWith("{") || trimmed.startsWith("[");
  if (!isJsonContentType && !looksLikeJsonObjectOrArray) {
    throw new ApiClientError(
      !res.ok
        ? `${fallbackMessage} (HTTP ${res.status}, unexpected ${contentType || "non-JSON"} response).`
        : `API returned a non-JSON response (${contentType || "unknown content type"}, HTTP ${res.status}).`,
      !res.ok ? inferCodeFromStatus(res.status) : "API_ROUTING_ERROR",
      res.status || 502
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ApiClientError(
      `API returned a non-JSON response (${contentType || "unknown content type"}, HTTP ${res.status}).`,
      isJsonContentType ? "EXTRACTION_RESPONSE_ERROR" : "API_ROUTING_ERROR",
      res.status || 502
    );
  }

  const parsedObj =
    typeof parsed === "object" && parsed !== null
      ? (parsed as {
          error?: string;
          code?: ApiErrorCode;
          requestId?: string;
          data?: T;
        })
      : undefined;

  if (!res.ok) {
    const code = parsedObj?.code || inferCodeFromStatus(res.status);
    const message = parsedObj?.error || `${fallbackMessage} (${res.status})`;
    throw new ApiClientError(message, code, res.status, parsedObj?.requestId);
  }

  if (unwrapData) {
    if (!parsedObj || parsedObj.data === undefined) {
      throw new ApiClientError(
        `${fallbackMessage}: response missing structured data payload.`,
        "EXTRACTION_RESPONSE_ERROR",
        res.status,
        parsedObj?.requestId
      );
    }
    return parsedObj.data;
  }

  return parsed as T;
}

async function postAuthenticatedJson<T>(url: string, body: unknown, fallbackMessage: string): Promise<T> {
  const sendRequest = async (forceRefresh: boolean) => {
    const headers = await authenticatedJsonHeaders(forceRefresh);
    return fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  };

  let res: Response;
  try {
    res = await sendRequest(false);
    if (res.status === 401 && auth.currentUser) {
      res = await sendRequest(true);
    }
  } catch (err) {
    if (err instanceof ApiClientError) throw err;
    throw new ApiClientError(
      "Could not reach the WarrantyWise AI server. Check your connection and try again.",
      "SERVER_ERROR",
      0
    );
  }

  return parseSafeApiResponse<T>(res, fallbackMessage, true);
}

/** Converts an extraction error into clear, actionable guidance for the UI without losing context. */
export function formatExtractionError(err: unknown): string {
  if (err instanceof ApiClientError) {
    const ref = err.requestId ? ` [Ref: ${err.requestId}]` : "";
    switch (err.code) {
      case "MISSING_GEMINI_KEY":
        return `AI scanning unavailable: server GEMINI_API_KEY is missing. Enter details manually.${ref}`;
      case "GEMINI_AUTH_ERROR":
        return `AI authentication error: verify the server Gemini API key and permissions. Enter details manually.${ref}`;
      case "GEMINI_QUOTA_EXCEEDED":
        return `AI quota or rate limit reached. Please wait a minute and retry, or enter product details manually.${ref}`;
      case "GEMINI_MODEL_ERROR":
        return `${err.message}${ref}`;
      case "INVALID_DOCUMENT":
        return `${err.message}${ref}`;
      case "DOCUMENT_TOO_LARGE":
        return `Document exceeds the 10 MB size limit. Upload a smaller or compressed PDF/image.${ref}`;
      case "EXTRACTION_RESPONSE_ERROR":
        return `AI response could not be parsed cleanly. Retry with a clearer scan or enter details manually.${ref}`;
      case "API_ROUTING_ERROR":
        return `${err.message}${ref}`;
      case "AUTH_ERROR":
        return `${err.message}${ref}`;
      case "AI_CONSENT_REQUIRED":
        return `${err.message}${ref}`;
      case "SERVER_ERROR":
      default:
        return `${err.message}${ref}`;
    }
  }
  return err instanceof Error
    ? err.message
    : "Document extraction failed. Please retry or enter details manually.";
}

export interface HealthResponse {
  status: string;
  service: string;
  geminiConfigured: boolean;
  model: string;
  timestamp: string;
}

export async function checkServerHealth(): Promise<HealthResponse> {
  try {
    const res = await fetch("/api/health");
    return await parseSafeApiResponse<HealthResponse>(res, "Health check failed", false);
  } catch (err) {
    console.warn("Backend health check failed, running in resilient client mode:", err);
    return {
      status: "degraded",
      service: "WarrantyWise AI Engine",
      geminiConfigured: false,
      model: "gemini-3-flash-preview",
      timestamp: new Date().toISOString(),
    };
  }
}

export async function extractDocumentApi(
  documentBase64: string,
  mimeType: string,
  fileName?: string
): Promise<DocumentExtractionResult> {
  return postAuthenticatedJson<DocumentExtractionResult>(
    "/api/extract-document",
    { documentBase64, mimeType, fileName },
    "Document extraction failed"
  );
}

export interface ClaimSupportingDocumentPayload {
  id?: string;
  fileName: string;
  documentType: DocumentType;
  extractedWarrantyExcerpt?: string;
}

export interface ClaimCopilotPayload {
  product: ProductItem;
  warranty?: WarrantyRecord;
  reportedProblem: string;
  problemDate: string;
  symptoms: string[];
  previousRepairs?: string;
  physicalDamage?: string;
  supportingDocuments?: string[];
  supportingDocumentRecords?: ClaimSupportingDocumentPayload[];
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  serviceHistory?: ServiceRecord[];
}

export async function runClaimCopilotApi(
  payload: ClaimCopilotPayload
): Promise<ClaimCopilotAnalysis> {
  return postAuthenticatedJson<ClaimCopilotAnalysis>(
    "/api/claim-copilot",
    payload,
    "Claim Copilot analysis failed"
  );
}

export async function chatCopilotApi(
  message: string,
  context: {
    product: ProductItem;
    warranty?: WarrantyRecord;
    currentAnalysis?: ClaimCopilotAnalysis;
    history: Array<{ role: "user" | "assistant"; content: string }>;
  }
): Promise<{ reply: string }> {
  return postAuthenticatedJson<{ reply: string }>(
    "/api/chat-copilot",
    { message, context },
    "Copilot chat failed"
  );
}
