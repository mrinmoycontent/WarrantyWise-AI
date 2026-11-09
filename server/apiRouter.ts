/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response, NextFunction } from "express";
import { createVerify } from "node:crypto";
import firebaseConfig from "../firebase-applet-config.json";
import {
  extractDocumentWithGemini,
  runClaimCopilot,
  chatWithCopilot,
} from "./geminiService.ts";

export const apiRouter = express.Router();

apiRouter.use(express.json({ limit: "15mb" }));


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
  const response = await fetch("https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com");
  if (!response.ok) throw new Error("Unable to retrieve Firebase token signing certificates.");
  signingCerts = await response.json() as Record<string, string>;
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\\d+)/)?.[1] || 3600);
  signingCertsExpiresAt = Date.now() + Math.max(60, maxAge) * 1000;
  return signingCerts;
}

async function requireFirebaseUser(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    const parts = token.split(".");
    if (parts.length !== 3) {
      res.status(401).json({ error: "Sign in is required to use this service." });
      return;
    }

    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { alg?: string; kid?: string };
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as FirebaseTokenPayload;
    const projectId = process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId;

    if (header.alg !== "RS256" || !header.kid || payload.aud !== projectId ||
        payload.iss !== `https://securetoken.google.com/${projectId}` ||
        !payload.sub || payload.sub.length > 128 ||
        !payload.exp || payload.exp <= Math.floor(Date.now() / 1000) ||
        !payload.iat || payload.iat > Math.floor(Date.now() / 1000) + 60) {
      res.status(401).json({ error: "Your session could not be verified. Please sign in again." });
      return;
    }

    const certs = await getFirebaseSigningCerts();
    const cert = certs[header.kid];
    if (!cert) {
      signingCertsExpiresAt = 0;
      res.status(401).json({ error: "Your session could not be verified. Please sign in again." });
      return;
    }

    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const validSignature = verifier.verify(cert, Buffer.from(parts[2], "base64url"));
    if (!validSignature) {
      res.status(401).json({ error: "Your session could not be verified. Please sign in again." });
      return;
    }

    res.locals.firebaseUid = payload.sub;
    next();
  } catch {
    res.status(401).json({ error: "Your session could not be verified. Please sign in again." });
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
    res.status(429).json({ error: "Too many AI requests. Please wait one minute and try again." });
    return;
  }
  existing.count += 1;
  next();
}

// Health and capability status
apiRouter.get("/health", (_req: Request, res: Response) => {
  const hasKey = Boolean(process.env.GEMINI_API_KEY);
  res.json({
    status: "ok",
    service: "WarrantyWise AI Engine",
    geminiConfigured: hasKey,
    model: "gemini-3.8-flash",
    timestamp: new Date().toISOString(),
  });
});

// Personal documents and claim details require a verified Firebase session.
apiRouter.use("/extract-document", requireFirebaseUser, limitAuthenticatedRequests);
apiRouter.use("/claim-copilot", requireFirebaseUser, limitAuthenticatedRequests);
apiRouter.use("/chat-copilot", requireFirebaseUser, limitAuthenticatedRequests);

// Module 1: Multimodal Document Extraction Engine
apiRouter.post("/extract-document", async (req: Request, res: Response) => {
  try {
    const { documentBase64, mimeType, fileName } = req.body;

    if (typeof documentBase64 !== "string" || !documentBase64) {
      res.status(400).json({ error: "A document file is required." });
      return;
    }
    if (documentBase64.length > 14 * 1024 * 1024) {
      res.status(413).json({ error: "The uploaded document exceeds the 10 MB limit." });
      return;
    }
    const allowedMimeTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    if (!allowedMimeTypes.includes(String(mimeType || "image/jpeg").toLowerCase())) {
      res.status(415).json({ error: "Unsupported document format." });
      return;
    }

    const extractionResult = await extractDocumentWithGemini(
      documentBase64,
      mimeType || "image/jpeg",
      fileName
    );

    res.json({
      success: true,
      data: extractionResult,
    });
  } catch (error: unknown) {
    console.error("Document extraction request failed.", { name: error instanceof Error ? error.name : "unknown" });
    res.status(500).json({
      error: "Document extraction failed. Please retry or enter the details manually. No guessed result was saved.",
    });
  }
});

// Module 2: Autonomous Claim Copilot
apiRouter.post("/claim-copilot", async (req: Request, res: Response) => {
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
      conversationHistory,
      serviceHistory,
    } = req.body;

    if (!product || !reportedProblem) {
      res.status(400).json({
        error: "Product details and reportedProblem are required.",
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
      conversationHistory,
      serviceHistory,
    });

    res.json({
      success: true,
      data: analysis,
    });
  } catch (error: unknown) {
    console.error("Claim Copilot request failed.", { name: error instanceof Error ? error.name : "unknown" });
    res.status(500).json({
      error: "Claim analysis failed. Please check the uploaded evidence and try again.",
    });
  }
});

// Chat continuation with Claim Copilot
apiRouter.post("/chat-copilot", async (req: Request, res: Response) => {
  try {
    const { message, context } = req.body;

    if (!message || !context || !context.product) {
      res.status(400).json({
        error: "Message and context with product are required.",
      });
      return;
    }

    const reply = await chatWithCopilot(message, context);

    res.json({
      success: true,
      data: reply,
    });
  } catch (error: unknown) {
    console.error("Claim Copilot chat request failed.", { name: error instanceof Error ? error.name : "unknown" });
    res.status(500).json({
      error: "The assistant could not complete that response. Please try again.",
    });
  }
});
