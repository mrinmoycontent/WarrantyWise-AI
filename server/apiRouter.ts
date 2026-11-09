/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response } from "express";
import {
  extractDocumentWithGemini,
  runClaimCopilot,
  chatWithCopilot,
} from "./geminiService.ts";

export const apiRouter = express.Router();

apiRouter.use(express.json({ limit: "25mb" }));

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

// Module 1: Multimodal Document Extraction Engine
apiRouter.post("/extract-document", async (req: Request, res: Response) => {
  try {
    const { documentBase64, mimeType, fileName } = req.body;

    if (!documentBase64) {
      res.status(400).json({
        error: "Missing documentBase64 in request body.",
      });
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
    console.error("API /extract-document error:", error);
    const message = error instanceof Error ? error.message : "Failed to extract document";
    res.status(500).json({
      error: message,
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
    console.error("API /claim-copilot error:", error);
    const message = error instanceof Error ? error.message : "Failed to process claim copilot";
    res.status(500).json({
      error: message,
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
    console.error("API /chat-copilot error:", error);
    const message = error instanceof Error ? error.message : "Failed to chat with copilot";
    res.status(500).json({
      error: message,
    });
  }
});
