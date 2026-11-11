/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from "express";
import path from "path";
import dotenv from "dotenv";
import { apiRouter } from "./server/apiRouter.ts";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use("/api", apiRouter);
app.use("/api", (req, res) => {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl || req.url}`,
    code: "SERVER_ERROR",
  });
});

// Serve static assets from dist if built
const distPath = path.resolve(process.cwd(), "dist");
app.use(express.static(distPath));

app.get("*", (req, res) => {
  if (req.path.startsWith("/api")) {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl || req.url}`,
      code: "SERVER_ERROR",
    });
    return;
  }
  res.sendFile(path.resolve(distPath, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`WarrantyWise AI server listening on port ${PORT}`);
});
