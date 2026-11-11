/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response, NextFunction } from "express";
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

export const apiRouter = express.Router();

apiRouter.use(express.json({ limit: "25mb" }));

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
    next();
  } catch {
    res.status(401).json({
      error: "Your session could not be verified. Please sign in again.",
      code: "AUTH_ERROR",
    });
  }
}

const requestWindows = new Map<string, { startedAt: number; count: number }>();
function limitAuthenticatedRequests(_req: Request, res: Response, next: NextFunction) {
  const uid = String(res.locals.firebaseUid || "");
  const now = Date.now();
  const existing = requestWindows.get(uid);
  if (!existing || now - existing.startedAt >= 60_000) {
    requestWindows.set(uid, { startedAt: now, count: 1 });
    next();
    return;
  }
  if (existing.count >= 20) {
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

// Health and capability status
apiRouter.get("/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    service: "WarrantyWise AI Engine",
    geminiConfigured: isGeminiConfigured(),
    model: getActiveGeminiModel(),
    timestamp: new Date().toISOString(),
  });
});

// Personal documents and claim details require a verified Firebase session.
apiRouter.use("/extract-document", requireFirebaseUser, limitAuthenticatedRequests);
apiRouter.use("/claim-copilot", requireFirebaseUser, limitAuthenticatedRequests);
apiRouter.use("/chat-copilot", requireFirebaseUser, limitAuthenticatedRequests);

// Module 1: Multimodal Document Extraction Engine
apiRouter.post("/extract-document", async (req: Request, res: Response) => {
  const requestId = randomUUID().slice(0, 8);
  let normalizedMime = "unknown";
  let payloadBytes = 0;

  try {
    const { documentBase64, mimeType, fileName } = req.body || {};
    const validated = validateAndNormalizeDocumentInput(documentBase64, mimeType, fileName);
    normalizedMime = validated.mimeType;
    payloadBytes = validated.byteLength;

    const extractionResult = await extractDocumentWithGemini(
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
apiRouter.post("/claim-copilot", async (req: Request, res: Response) => {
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

    if (!product || !reportedProblem) {
      res.status(400).json({
        error: "Product details and reportedProblem are required.",
        code: "INVALID_DOCUMENT",
        requestId,
      });
      return;
    }

    const analysis = await runClaimCopilot({
      product,
      warranty,
      reportedProblem,
      problemDate: problemDate || new Date().toISOString().split("T")[0],
      symptoms: Array.isArray(symptoms) ? symptoms : [reportedProblem],
      previousRepairs,
      physicalDamage,
      supportingDocuments,
      supportingDocumentRecords,
      conversationHistory,
      serviceHistory,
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
apiRouter.post("/chat-copilot", async (req: Request, res: Response) => {
  const requestId = randomUUID().slice(0, 8);
  try {
    const { message, context } = req.body || {};

    if (!message || !context || !context.product) {
      res.status(400).json({
        error: "Message and context with product are required.",
        code: "INVALID_DOCUMENT",
        requestId,
      });
      return;
    }

    const reply = await chatWithCopilot(message, context);

    res.json({
      success: true,
      requestId,
      data: reply,
    });
  } catch (error: unknown) {
    console.error("[chat-copilot] request failed", {
      requestId,
      errorName: error instanceof Error ? error.name : typeof error,
    });
    res.status(500).json({
      error: "The assistant could not complete that response. Please try again.",
      code: "SERVER_ERROR",
      requestId,
    });
  }
});

// Return structured JSON 404 for any unmatched /api/* route instead of HTML fallback
apiRouter.use((req: Request, res: Response) => {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl || req.url}`,
    code: "SERVER_ERROR",
    requestId: randomUUID().slice(0, 8),
  });
});

// Ensure Express body-parser / JSON errors return structured JSON instead of HTML
apiRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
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
