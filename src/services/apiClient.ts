/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth } from "./firebase.ts";
import type {
  DocumentExtractionResult,
  ClaimCopilotAnalysis,
  ProductItem,
  WarrantyRecord,
  ServiceRecord,
} from "../types/warranty.ts";

async function authenticatedJsonHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Please sign in before using document scanning or Claim Copilot.");
  }
  const idToken = await currentUser.getIdToken();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${idToken}`,
  };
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
    if (!res.ok) throw new Error(`Health check failed: ${res.statusText}`);
    return await res.json();
  } catch (err) {
    console.warn("Backend health check failed, running in resilient client mode:", err);
    return {
      status: "degraded",
      service: "WarrantyWise AI Engine",
      geminiConfigured: false,
      model: "gemini-3.8-flash",
      timestamp: new Date().toISOString(),
    };
  }
}

export async function extractDocumentApi(
  documentBase64: string,
  mimeType: string,
  fileName?: string
): Promise<DocumentExtractionResult> {
  const headers = await authenticatedJsonHeaders();
  const res = await fetch("/api/extract-document", {
    method: "POST",
    headers,
    body: JSON.stringify({
      documentBase64,
      mimeType,
      fileName,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Document extraction failed (${res.status})`);
  }

  const json = await res.json();
  return json.data;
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
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  serviceHistory?: ServiceRecord[];
}

export async function runClaimCopilotApi(
  payload: ClaimCopilotPayload
): Promise<ClaimCopilotAnalysis> {
  const headers = await authenticatedJsonHeaders();
  const res = await fetch("/api/claim-copilot", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Claim Copilot analysis failed (${res.status})`);
  }

  const json = await res.json();
  return json.data;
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
  const headers = await authenticatedJsonHeaders();
  const res = await fetch("/api/chat-copilot", {
    method: "POST",
    headers,
    body: JSON.stringify({ message, context }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `Copilot chat failed (${res.status})`);
  }

  const json = await res.json();
  return json.data;
}
