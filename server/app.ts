/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { type Express, type Router } from "express";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { apiRouter } from "./apiRouter.ts";

dotenv.config({ path: [".env.local", ".env"] });

/** Creates the production Express app with API routing mounted before static/SPA fallback. */
export function createServerApp(options?: { distPath?: string; apiRouterOverride?: Router }): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // Security headers compatible with Google Sign-In popups and camera capture
  app.use((req, res, next) => {
    res.setHeader("Permissions-Policy", "camera=(self)");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    res.setHeader("Content-Security-Policy", "base-uri 'self'; object-src 'none';");
    if (req.secure || req.headers["x-forwarded-proto"] === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  // Mount API routes cleanly before static files or SPA fallback and prevent stale API caching
  app.use(
    "/api",
    (_req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      next();
    },
    options?.apiRouterOverride || apiRouter
  );

  // Explicit JSON 404 guarantee for any unmatched /api/* path
  app.use("/api", (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl || req.url}`,
      code: "SERVER_ERROR",
    });
  });

  const distPath = options?.distPath || path.resolve(process.cwd(), "dist");
  const indexHtmlPath = path.resolve(distPath, "index.html");

  app.use(express.static(distPath));

  app.get("*", (req, res) => {
    if (/^\/api(\/|$)/i.test(req.path)) {
      res.status(404).json({
        error: `API endpoint not found: ${req.method} ${req.originalUrl || req.url}`,
        code: "SERVER_ERROR",
      });
      return;
    }

    if (!fs.existsSync(indexHtmlPath)) {
      res.status(503).json({
        error: "Frontend bundle not built yet. Run npm run build before starting production server.",
        code: "SERVER_ERROR",
      });
      return;
    }

    res.sendFile(indexHtmlPath);
  });

  return app;
}
