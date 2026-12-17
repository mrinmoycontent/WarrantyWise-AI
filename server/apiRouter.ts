/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response, NextFunction, type RequestHandler, type Router } from "express";
import { createVerify, randomUUID } from "node:crypto";
import firebaseConfig from "../firebase-applet-config.json" with { type: "json" };
import {
  normalizeDocumentMimeType,
  MAX_DOCUMENT_SIZE_BYTES,
  type SupportedDocumentMimeType,
} from "../src/utils/documentFiles.ts";
import {
  extractDocumentWithGemini,
  runClaimCopilot,
  chatWithCopilot,
  ExtractionServiceError,
  getActiveGeminiModel,
  isGeminiConfigured,
} from "./geminiService.ts";

export interface ApiRouterOptions {
  verifyFirebaseUserFn?: RequestHandler;
  fetchFn?: typeof fetch;
  extractDocumentFn?: typeof extractDocumentWithGemini;
  runClaimCopilotFn?: typeof runClaimCopilot;
  chatWithCopilotFn?: typeof chatWithCopilot;
}

type FirebaseTokenPayload = {
  aud?: string;
  iss?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
};

let signingCerts: Record<string, string> = {};
let signingCertsExpiresAt = 0;

async function getFirebaseSigningCerts(): Promise<Record<string, string>> {
  if (Date.now() < signingCertsExpiresAt && Object.keys(signingCerts).length) return signingCerts;
  const response = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
  );
  if (!response.ok) throw new Error("Unable to retrieve Firebase token signing certificates.");
  signingCerts = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/)?.[1] || 3600);
  signingCertsExpiresAt = Date.now() + Math.max(60, maxAge) * 1000;
  return signingCerts;
}

async function requireFirebaseUser(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    const parts = token.split(".");
    if (parts.length !== 3) {
      res.status(401).json({
        error: "Sign in is required to use this service.",
        code: "AUTH_ERROR",
      });
      return;
    }

    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as FirebaseTokenPayload;
    const projectId = process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId;

    if (
      header.alg !== "RS256" ||
      !header.kid ||
      payload.aud !== projectId ||
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      !payload.sub ||
      payload.sub.length > 128 ||
      !payload.exp ||
      payload.exp <= Math.floor(Date.now() / 1000) ||
      !payload.iat ||
      payload.iat > Math.floor(Date.now() / 1000) + 60
    ) {
      res.status(401).json({
        error: "Your session has expired or could not be verified. Please sign in again.",
        code: "AUTH_ERROR",
      });
      return;
    }

    const certs = await getFirebaseSigningCerts();
    const cert = certs[header.kid];
    if (!cert) {
      signingCertsExpiresAt = 0;
      res.status(401).json({
        error: "Your session could not be verified. Please sign in again.",
        code: "AUTH_ERROR",
      });
      return;
    }

    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const validSignature = verifier.verify(cert, Buffer.from(parts[2], "base64url"));
    if (!validSignature) {
      res.status(401).json({
        error: "Your session could not be verified. Please sign in again.",
        code: "AUTH_ERROR",
      });
      return;
    }

    res.locals.firebaseUid = payload.sub;
    res.locals.firebaseIdToken = token;
    next();
  } catch {
    res.status(401).json({
      error: "Your session could not be verified. Please sign in again.",
      code: "AUTH_ERROR",
    });
  }
}

function resolveFirestoreDatabaseId(): string {
  return (
    process.env.FIRESTORE_DATABASE_ID ||
    firebaseConfig.firestoreDatabaseId ||
    "(default)"
  ).trim();
}

export function createRequireAiProcessingConsent(
  fetchFn: typeof fetch = globalThis.fetch
): RequestHandler {
  return async function requireAiProcessingConsent(
    _req: Request,
    res: Response,
    next: NextFunction
  ) {
    const uid = typeof res.locals.firebaseUid === "string" ? res.locals.firebaseUid.trim() : "";
    const idToken =
      typeof res.locals.firebaseIdToken === "string" ? res.locals.firebaseIdToken.trim() : "";

    if (!uid || !idToken) {
      res.status(401).json({
        error: "Your session could not be verified. Please sign in again.",
        code: "AUTH_ERROR",
      });
      return;
    }

    const projectId = (process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId || "").trim();
    const databaseId = resolveFirestoreDatabaseId();
    const profileDocUrl =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
      `/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;

    let firestoreRes: globalThis.Response;
    try {
      firestoreRes = await fetchFn(profileDocUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      console.warn("[consent] Firestore consent lookup failed due to network or timeout error");
      res.status(503).json({
        error: "Unable to verify AI processing consent right now. Please try again shortly.",
        code: "SERVER_ERROR",
      });
      return;
    }

    if (firestoreRes.status === 401) {
      res.status(401).json({
        error: "Your session has expired or could not be verified. Please sign in again.",
        code: "AUTH_ERROR",
      });
      return;
    }

    if (firestoreRes.status === 403 || firestoreRes.status === 404) {
      res.status(403).json({
        error:
          "AI processing consent is required. Enable AI document and claim processing in Settings & Privacy before continuing.",
        code: "AI_CONSENT_REQUIRED",
      });
      return;
    }

    if (!firestoreRes.ok) {
      console.warn("[consent] Firestore consent lookup returned unexpected status", {
        status: firestoreRes.status,
      });
      res.status(503).json({
        error: "Unable to verify AI processing consent right now. Please try again shortly.",
        code: "SERVER_ERROR",
      });
      return;
    }

    let docJson: {
      fields?: {
        consentAiProcessing?: {
          booleanValue?: unknown;
        };
      };
    } | null = null;
    try {
      docJson = (await firestoreRes.json()) as {
        fields?: {
          consentAiProcessing?: {
            booleanValue?: unknown;
          };
        };
      };
    } catch {
      console.warn("[consent] Firestore consent response could not be parsed as JSON");
      res.status(503).json({
        error: "Unable to verify AI processing consent right now. Please try again shortly.",
        code: "SERVER_ERROR",
      });
      return;
    }

    if (docJson?.fields?.consentAiProcessing?.booleanValue !== true) {
      res.status(403).json({
        error:
          "AI processing consent is required. Enable AI document and claim processing in Settings & Privacy before continuing.",
        code: "AI_CONSENT_REQUIRED",
      });
      return;
    }

    next();
  };
}

const requestWindows = new Map<string, { startedAt: number; count: number }>();
const ipWindows = new Map<string, { startedAt: number; count: number }>();
const RATE_WINDOW_MS = 60_000;
const MAX_AUTH_AI_REQ_PER_MIN = 20;
const MAX_IP_API_REQ_PER_MIN = 120;

function pruneExpiredRateEntries(store: Map<string, { startedAt: number; count: number }>, now: number) {
  if (store.size < 250) return;
  for (const [key, entry] of store.entries()) {
    if (now - entry.startedAt >= RATE_WINDOW_MS) {
      store.delete(key);
    }
  }
}

function limitPublicApiRequests(req: Request, res: Response, next: NextFunction) {
  const ip = (req.ip || req.socket?.remoteAddress || "unknown").slice(0, 64);
  const now = Date.now();
  pruneExpiredRateEntries(ipWindows, now);

  const existing = ipWindows.get(ip);
  if (!existing || now - existing.startedAt >= RATE_WINDOW_MS) {
    ipWindows.set(ip, { startedAt: now, count: 1 });
    next();
    return;
  }
  if (existing.count >= MAX_IP_API_REQ_PER_MIN) {
    res.setHeader("Retry-After", "60");
    res.status(429).json({
      error: "Too many API requests from this network address. Please wait briefly and try again.",
      code: "GEMINI_QUOTA_EXCEEDED",
    });
    return;
  }
  existing.count += 1;
  next();
}

function limitAuthenticatedRequests(_req: Request, res: Response, next: NextFunction) {
  const uid = String(res.locals.firebaseUid || "");
  const now = Date.now();
  pruneExpiredRateEntries(requestWindows, now);

  const existing = requestWindows.get(uid);
  if (!existing || now - existing.startedAt >= RATE_WINDOW_MS) {
    requestWindows.set(uid, { startedAt: now, count: 1 });
    next();
    return;
  }
  if (existing.count >= MAX_AUTH_AI_REQ_PER_MIN) {
    res.setHeader("Retry-After", "60");
    res.status(429).json({
      error: "Too many AI requests in one minute. Please wait briefly and try again.",
      code: "GEMINI_QUOTA_EXCEEDED",
    });
    return;
  }
  existing.count += 1;
  next();
}

function matchesDocumentMagicBytes(buf: Buffer, mime: SupportedDocumentMimeType): boolean {
  if (mime === "application/pdf") {
    return buf.subarray(0, 1024).toString("latin1").includes("%PDF-");
  }
  if (mime === "image/png") {
    return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

function validateAndNormalizeDocumentInput(
  documentBase64: unknown,
  rawMimeType: unknown,
  fileName: unknown
): { pureBase64: string; mimeType: SupportedDocumentMimeType; byteLength: number } {
  if (typeof documentBase64 !== "string" || !documentBase64.trim()) {
    throw new ExtractionServiceError("INVALID_DOCUMENT", 400, "A document file is required.");
  }

  const trimmed = documentBase64.trim();
  const dataUrlMatch = /^data:([^;,\s]*);base64,(.*)$/is.exec(trimmed);
  const declaredDataMime = dataUrlMatch?.[1]?.toLowerCase() || "";

  if (
    declaredDataMime &&
    declaredDataMime !== "application/octet-stream" &&
    !normalizeDocumentMimeType(declaredDataMime)
  ) {
    throw new ExtractionServiceError(
      "INVALID_DOCUMENT",
      415,
      "Unsupported document format. Accepted formats: PDF, JPG, JPEG, PNG, and WEBP."
    );
  }

  const normalizedMime = normalizeDocumentMimeType(
    typeof rawMimeType === "string" ? rawMimeType : "",
    typeof fileName === "string" ? fileName : "",
    trimmed
  );
  if (!normalizedMime) {
    throw new ExtractionServiceError(
      "INVALID_DOCUMENT",
      415,
      "Unsupported document format. Accepted formats: PDF, JPG, JPEG, PNG, and WEBP."
    );
  }

  const pureBase64 = (dataUrlMatch ? dataUrlMatch[2] : trimmed).replace(/\s+/g, "");
  if (!pureBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(pureBase64)) {
    throw new ExtractionServiceError(
      "INVALID_DOCUMENT",
      400,
      "The uploaded file could not be decoded. Please select a valid PDF, JPG, PNG, or WEBP file."
    );
  }

  if (pureBase64.length > 14.5 * 1024 * 1024) {
    throw new ExtractionServiceError(
      "DOCUMENT_TOO_LARGE",
      413,
      "The uploaded document exceeds the 10 MB limit."
    );
  }

  const buffer = Buffer.from(pureBase64, "base64");
  if (buffer.length === 0) {
    throw new ExtractionServiceError("INVALID_DOCUMENT", 400, "The uploaded document is empty.");
  }
  if (buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
    throw new ExtractionServiceError(
      "DOCUMENT_TOO_LARGE",
      413,
      "The uploaded document exceeds the 10 MB limit."
    );
  }

  if (!matchesDocumentMagicBytes(buffer, normalizedMime)) {
    throw new ExtractionServiceError(
      "INVALID_DOCUMENT",
      400,
      "The file contents do not match a valid PDF, JPG, PNG, or WEBP document. Please upload an uncorrupted file."
    );
  }

  return { pureBase64, mimeType: normalizedMime, byteLength: buffer.length };
}

export function createApiRouter(options?: ApiRouterOptions): Router {
  const router = express.Router();
  router.use(express.json({ limit: "25mb" }));
  router.use(limitPublicApiRequests);

  const authMiddleware = options?.verifyFirebaseUserFn || requireFirebaseUser;
  const consentMiddleware = createRequireAiProcessingConsent(options?.fetchFn);
  const handleExtractDocument = options?.extractDocumentFn || extractDocumentWithGemini;
  const handleRunClaimCopilot = options?.runClaimCopilotFn || runClaimCopilot;
  const handleChatWithCopilot = options?.chatWithCopilotFn || chatWithCopilot;

  // Health and capability status
  router.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      service: "WarrantyWise AI Engine",
      geminiConfigured: isGeminiConfigured(),
      model: getActiveGeminiModel(),
      timestamp: new Date().toISOString(),
    });
  });

  // Order: Firebase authentication -> server-side consent verification -> authenticated rate limit
  router.use("/extract-document", authMiddleware, consentMiddleware, limitAuthenticatedRequests);
  router.use("/claim-copilot", authMiddleware, consentMiddleware, limitAuthenticatedRequests);
  router.use("/chat-copilot", authMiddleware, consentMiddleware, limitAuthenticatedRequests);

  // Module 1: Multimodal Document Extraction Engine
  router.post("/extract-document", async (req: Request, res: Response) => {
    const requestId = randomUUID().slice(0, 8);
    let normalizedMime = "unknown";
    let payloadBytes = 0;

    try {
      const { documentBase64, mimeType, fileName } = req.body || {};
      const validated = validateAndNormalizeDocumentInput(documentBase64, mimeType, fileName);
      normalizedMime = validated.mimeType;
      payloadBytes = validated.byteLength;

      const extractionResult = await handleExtractDocument(
        validated.pureBase64,
        validated.mimeType,
        typeof fileName === "string" ? fileName : undefined,
        requestId
      );

    res.json({
      success: true,
      requestId,
      data: extractionResult,
    });
  } catch (error: unknown) {
    const classified =
      error instanceof ExtractionServiceError
        ? error
        : new ExtractionServiceError(
            "SERVER_ERROR",
            500,
            "An unexpected server error occurred during document extraction. Please retry or enter the details manually."
          );

    console.error("[extract-document] request failed", {
      requestId,
      code: classified.code,
      httpStatus: classified.httpStatus,
      upstreamStatus: classified.upstreamStatus ?? null,
      model: classified.model || getActiveGeminiModel(),
      mimeType: normalizedMime,
      payloadBytes,
      errorName: error instanceof Error ? error.name : typeof error,
    });

    res.status(classified.httpStatus).json({
      error: classified.message,
      code: classified.code,
      requestId,
    });
  }
});

  // Module 2: Autonomous Claim Copilot
  router.post("/claim-copilot", async (req: Request, res: Response) => {
  const requestId = randomUUID().slice(0, 8);
  try {
    const {
      product,
      warranty,
      reportedProblem,
      problemDate,
      symptoms,
      previousRepairs,
      physicalDamage,
      supportingDocuments,
      supportingDocumentRecords,
      conversationHistory,
      serviceHistory,
    } = req.body || {};

    if (!product || typeof product !== "object" || typeof reportedProblem !== "string" || !reportedProblem.trim()) {
      res.status(400).json({
        error: "Product details and reportedProblem are required.",
        code: "INVALID_DOCUMENT",
        requestId,
      });
      return;
    }

    if (reportedProblem.length > 4000) {
      res.status(400).json({
        error: "Problem description exceeds the 4,000-character limit. Summarize the core hardware defect.",
        code: "INVALID_DOCUMENT",
        requestId,
      });
      return;
    }

    const normalizedSymptoms = Array.isArray(symptoms)
      ? symptoms.slice(0, 20).map((s) => String(s || "").slice(0, 200))
      : [reportedProblem.slice(0, 200)];

    const analysis = await handleRunClaimCopilot({
      product,
      warranty,
      reportedProblem: reportedProblem.slice(0, 4000),
      problemDate: typeof problemDate === "string" && problemDate ? problemDate.slice(0, 32) : new Date().toISOString().split("T")[0],
      symptoms: normalizedSymptoms,
      previousRepairs: typeof previousRepairs === "string" ? previousRepairs.slice(0, 1500) : undefined,
      physicalDamage: typeof physicalDamage === "string" ? physicalDamage.slice(0, 300) : undefined,
      supportingDocuments: Array.isArray(supportingDocuments) ? supportingDocuments.slice(0, 20).map((s) => String(s).slice(0, 255)) : undefined,
      supportingDocumentRecords: Array.isArray(supportingDocumentRecords) ? supportingDocumentRecords.slice(0, 20) : undefined,
      conversationHistory: Array.isArray(conversationHistory) ? conversationHistory.slice(0, 25) : undefined,
      serviceHistory: Array.isArray(serviceHistory) ? serviceHistory.slice(0, 40) : undefined,
    });

    res.json({
      success: true,
      requestId,
      data: analysis,
    });
  } catch (error: unknown) {
    const classified =
      error instanceof ExtractionServiceError
        ? error
        : new ExtractionServiceError(
            "SERVER_ERROR",
            500,
            "Claim analysis failed. Please check the uploaded evidence and try again."
          );

    console.error("[claim-copilot] request failed", {
      requestId,
      code: classified.code,
      httpStatus: classified.httpStatus,
      upstreamStatus: classified.upstreamStatus ?? null,
      model: classified.model || getActiveGeminiModel(),
      errorName: error instanceof Error ? error.name : typeof error,
    });

    res.status(classified.httpStatus).json({
      error: classified.message,
      code: classified.code,
      requestId,
    });
  }
});

  // Chat continuation with Claim Copilot
  router.post("/chat-copilot", async (req: Request, res: Response) => {
  const requestId = randomUUID().slice(0, 8);
  try {
    const { message, context } = req.body || {};

    if (typeof message !== "string" || !message.trim() || !context || !context.product) {
      res.status(400).json({
        error: "Message and context with product are required.",
        code: "INVALID_DOCUMENT",
        requestId,
      });
      return;
    }

    if (message.length > 2000) {
      res.status(400).json({
        error: "Chat message exceeds the 2,000-character limit.",
        code: "INVALID_DOCUMENT",
        requestId,
      });
      return;
    }

    const safeContext = {
      ...context,
      history: Array.isArray(context.history) ? context.history.slice(-20) : [],
    };
    const reply = await handleChatWithCopilot(message.trim(), safeContext);

    res.json({
      success: true,
      requestId,
      data: reply,
    });
  } catch (error: unknown) {
    const classified =
      error instanceof ExtractionServiceError
        ? error
        : new ExtractionServiceError(
            "SERVER_ERROR",
            500,
            "The assistant could not complete that response. Please try again."
          );

    console.error("[chat-copilot] request failed", {
      requestId,
      code: classified.code,
      httpStatus: classified.httpStatus,
      upstreamStatus: classified.upstreamStatus ?? null,
      model: classified.model || getActiveGeminiModel(),
      errorName: error instanceof Error ? error.name : typeof error,
    });
    res.status(classified.httpStatus).json({
      error: classified.message,
      code: classified.code,
      requestId,
    });
  }
});

  // Return structured JSON 404 for any unmatched /api/* route instead of HTML fallback
  router.use((req: Request, res: Response) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl || req.url}`,
      code: "SERVER_ERROR",
      requestId: randomUUID().slice(0, 8),
    });
  });

  // Ensure Express body-parser / JSON errors return structured JSON instead of HTML
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const requestId = randomUUID().slice(0, 8);
    const errObj = typeof err === "object" && err !== null ? (err as { type?: string; status?: number }) : {};

    if (errObj.type === "entity.too.large" || errObj.status === 413) {
      res.status(413).json({
        error: "The uploaded document exceeds the maximum upload size limit. Please compress it under 10 MB.",
        code: "DOCUMENT_TOO_LARGE",
        requestId,
      });
      return;
    }

    if (errObj.type === "entity.parse.failed" || err instanceof SyntaxError) {
      res.status(400).json({
        error: "Invalid request payload. Please retry uploading the document.",
        code: "INVALID_DOCUMENT",
        requestId,
      });
      return;
    }

    res.status(500).json({
      error: "An unexpected server error occurred. Please retry.",
      code: "SERVER_ERROR",
      requestId,
    });
  });

  return router;
}

export const apiRouter = createApiRouter();
