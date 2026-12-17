/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatProductDisplayName } from "./productFormat.ts";
import { getDocumentRoleLabel, isPolicyDocumentType } from "./documentClassification.ts";
import { formatCurrencyAmount } from "./currencies.ts";
import type {
  ClaimCopilotAnalysis,
  ClaimDraft,
  ClaimRecord,
  ProductItem,
  UploadedDocument,
  WarrantyRecord,
} from "../types/warranty.ts";

export interface ClaimReportDocumentRef {
  fileName: string;
  roleLabel: string;
  uploadedAt: string;
}

export interface ClaimReportData {
  reportTitle: string;
  generatedAtIso: string;
  generatedDateDisplay: string;
  claimId: string;
  claimTitle: string;
  claimStatusLabel: string;
  claimCreatedDate: string;
  productNameAndBrand: string;
  modelNumber: string;
  serialNumber: string;
  purchaseDate: string;
  retailer: string;
  purchasePriceDisplay: string;
  warrantyProvider: string;
  warrantyType: string;
  warrantyStartDate: string;
  warrantyExpiryDate: string;
  hasOfficialPolicyDoc: boolean;
  coverageSummary: string[];
  reportedIssue: string;
  problemDate: string;
  symptoms: string[];
  letterSubject: string;
  letterRecipient: string;
  letterBody: string;
  requestedResolution: string;
  supportingDocuments: ClaimReportDocumentRef[];
}

function formatClaimStatusLabel(status?: string): string {
  if (!status) return "Draft";
  return status
    .replaceAll("_", " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Normalizes strings to WinAnsi-safe ASCII for standard Helvetica PDF fonts so
 * symbols like ₹, smart quotes, or arrows never fail PDF encoding.
 */
export function toPdfSafeText(input: string): string {
  return String(input || "")
    .replace(/₹/g, "INR ")
    .replace(/€/g, "EUR ")
    .replace(/£/g, "GBP ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, "--")
    .replace(/•/g, "-")
    .replace(/→/g, "->")
    .replace(/✓/g, "[Verified]")
    .replace(/⚠/g, "[Alert]")
    .replace(/[^\x20-\x7E\n]/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function formatDisplayDate(raw?: string | null): string {
  if (!raw || !raw.trim()) return "Not specified";
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toISOString().slice(0, 10);
}

/**
 * Builds a structured, user-isolated Claim Report payload strictly from saved
 * or active session records without invoking AI or fabricating missing terms.
 */
export function buildClaimReportData(params: {
  ownerUserId?: string;
  claim?: ClaimRecord | null;
  product: ProductItem;
  warranty?: WarrantyRecord | null;
  documents?: UploadedDocument[];
  analysis?: ClaimCopilotAnalysis | null;
  draftOverride?: Partial<ClaimDraft> | null;
  generatedAt?: Date;
}): ClaimReportData {
  const {
    ownerUserId,
    claim,
    product,
    warranty,
    documents = [],
    analysis,
    draftOverride,
    generatedAt = new Date(),
  } = params;

  const isForeignRecord = (recordUserId?: string) => {
    if (!ownerUserId || !recordUserId || recordUserId === "usr_guest") return false;
    return recordUserId !== ownerUserId;
  };

  const safeProduct = isForeignRecord(product.userId)
    ? {
        ...product,
        name: "Unauthorized product context",
        brand: "",
        model: "",
        serialNumber: "",
        retailer: "",
        purchaseDate: "",
      }
    : product;

  const safeWarranty =
    warranty && !isForeignRecord(warranty.userId) && warranty.productId === safeProduct.id
      ? warranty
      : undefined;

  const safeDocs = documents.filter(
    (d) =>
      d.productId === safeProduct.id &&
      !isForeignRecord(d.userId)
  );

  const hasOfficialPolicyDoc = Boolean(
    safeWarranty?.hasPolicyDocument || safeDocs.some((d) => isPolicyDocumentType(d.documentType))
  );

  const coverageSummary: string[] = [];
  if (safeWarranty) {
    if (safeWarranty.durationMonths > 0) {
      coverageSummary.push(`Recorded Duration: ${safeWarranty.durationMonths} months`);
    }
    coverageSummary.push(
      `Parts Coverage: ${safeWarranty.partsCoverage || "Not specified in supplied records"}`
    );
    coverageSummary.push(
      `Labour Coverage: ${safeWarranty.labourCoverage || "Not specified in supplied records"}`
    );
    if (safeWarranty.specialCoverage) {
      coverageSummary.push(`Additional Coverage: ${safeWarranty.specialCoverage}`);
    }
    if (safeWarranty.exclusions && safeWarranty.exclusions.length > 0) {
      coverageSummary.push(`Documented Exclusions: ${safeWarranty.exclusions.join("; ")}`);
    } else if (hasOfficialPolicyDoc) {
      coverageSummary.push("Documented Exclusions: None identified in attached policy document");
    } else {
      coverageSummary.push(
        "Policy Verification: No standalone warranty policy document attached; full exclusions and coverage clauses remain unverified."
      );
    }
  } else {
    coverageSummary.push("No linked warranty record saved for this product.");
  }

  const effectiveDraft: Partial<ClaimDraft> = {
    ...(claim?.claimDraft || analysis?.claim_draft || {}),
    ...(draftOverride || {}),
  };

  const brandAndName =
    formatProductDisplayName(safeProduct.brand, safeProduct.name) ||
    safeProduct.name ||
    "Not specified";

  const rawSerial = (safeProduct.serialNumber || "").trim();
  const serialDisplay =
    rawSerial && !/^(pending-verification|pending-serial|not provided)$/i.test(rawSerial)
      ? rawSerial
      : "Not provided";

  return {
    reportTitle: "WarrantyWise AI — Formal Claim Report",
    generatedAtIso: generatedAt.toISOString(),
    generatedDateDisplay: generatedAt.toISOString().slice(0, 10),
    claimId: claim?.id || "Draft",
    claimTitle:
      claim?.title ||
      effectiveDraft.subject ||
      `Warranty Claim — ${brandAndName}`,
    claimStatusLabel: formatClaimStatusLabel(claim?.status || analysis?.claim_status || "draft"),
    claimCreatedDate: formatDisplayDate(claim?.createdAt || generatedAt.toISOString()),
    productNameAndBrand: brandAndName,
    modelNumber: (safeProduct.model || "").trim() || "Not specified",
    serialNumber: serialDisplay,
    purchaseDate: formatDisplayDate(safeProduct.purchaseDate),
    retailer: (safeProduct.retailer || "").trim() || "Not specified",
    purchasePriceDisplay:
      safeProduct.purchasePrice > 0
        ? formatCurrencyAmount(safeProduct.purchasePrice, safeProduct.currency || "INR")
        : "Not specified",
    warrantyProvider: (safeWarranty?.provider || "").trim() || "Not specified",
    warrantyType: safeWarranty?.warrantyType
      ? formatClaimStatusLabel(safeWarranty.warrantyType)
      : "Not specified",
    warrantyStartDate: formatDisplayDate(safeWarranty?.startDate),
    warrantyExpiryDate: formatDisplayDate(safeWarranty?.endDate),
    hasOfficialPolicyDoc,
    coverageSummary,
    reportedIssue: (claim?.reportedProblem || "").trim() || "Not specified",
    problemDate: formatDisplayDate(claim?.problemDate),
    symptoms: (claim?.symptoms || []).filter((s) => Boolean(s && s.trim())),
    letterSubject: (effectiveDraft.subject || "").trim() || `Warranty Claim Request — ${brandAndName}`,
    letterRecipient: (effectiveDraft.recipient_type || "").trim() || "Manufacturer / Warranty Provider",
    letterBody: (effectiveDraft.body || "").trim() || "No claim letter body saved.",
    requestedResolution: (effectiveDraft.requested_resolution || "").trim() || "Warranty inspection and remedy in accordance with applicable warranty terms.",
    supportingDocuments: safeDocs.map((d) => ({
      fileName: d.fileName,
      roleLabel: getDocumentRoleLabel(d.documentType),
      uploadedAt: formatDisplayDate(d.uploadedAt),
    })),
  };
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = toPdfSafeText(text);
  if (!safe) return [""];
  const paragraphs = safe.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Break overly long unspaced tokens cleanly if needed
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) > maxWidth) {
              if (chunk) lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * Generates a cleanly paginated, submission-ready A4 PDF report from saved user data.
 */
export async function generateClaimReportPdf(report: ClaimReportData): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toPdfSafeText(report.reportTitle));
  pdfDoc.setSubject(toPdfSafeText(report.claimTitle));
  pdfDoc.setCreator("WarrantyWise AI");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 46;
  const contentWidth = pageWidth - marginX * 2;
  const bottomMargin = 54;

  const colors = {
    navy: rgb(0.043, 0.075, 0.169), // #0B132B
    teal: rgb(0.059, 0.463, 0.431), // #0F766E
    slate: rgb(0.28, 0.33, 0.41),
    muted: rgb(0.45, 0.5, 0.57),
    border: rgb(0.847, 0.835, 0.808), // #D8D5CE
    paper: rgb(0.98, 0.976, 0.965),
    white: rgb(1, 1, 1),
  };

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - 46;

  const drawHeaderBanner = () => {
    page.drawRectangle({
      x: 0,
      y: pageHeight - 86,
      width: pageWidth,
      height: 86,
      color: colors.navy,
    });
    page.drawText(toPdfSafeText("WARRANTYWISE AI -- CLAIM REPORT"), {
      x: marginX,
      y: pageHeight - 36,
      size: 14,
      font: fontBold,
      color: colors.white,
    });
    page.drawText(
      toPdfSafeText(
        `Generated: ${report.generatedDateDisplay}   |   Claim ID: ${report.claimId}   |   Status: ${report.claimStatusLabel}`
      ),
      {
        x: marginX,
        y: pageHeight - 56,
        size: 9,
        font: fontRegular,
        color: rgb(0.82, 0.87, 0.93),
      }
    );
    cursorY = pageHeight - 108;
  };

  const addNewPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    cursorY = pageHeight - 48;
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < bottomMargin) {
      addNewPage();
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(32);
    cursorY -= 8;
    page.drawText(toPdfSafeText(title.toUpperCase()), {
      x: marginX,
      y: cursorY,
      size: 9.5,
      font: fontBold,
      color: colors.teal,
    });
    cursorY -= 6;
    page.drawLine({
      start: { x: marginX, y: cursorY },
      end: { x: pageWidth - marginX, y: cursorY },
      thickness: 0.75,
      color: colors.border,
    });
    cursorY -= 14;
  };

  const drawKeyValueRows = (rows: Array<[string, string]>) => {
    const labelWidth = 148;
    const valueWidth = contentWidth - labelWidth - 8;
    for (const [label, rawValue] of rows) {
      const valueLines = wrapTextLines(rawValue || "Not specified", fontRegular, 9.5, valueWidth);
      const rowHeight = Math.max(16, valueLines.length * 13 + 3);
      ensureSpace(rowHeight);
      page.drawText(toPdfSafeText(`${label}:`), {
        x: marginX,
        y: cursorY,
        size: 9.5,
        font: fontBold,
        color: colors.navy,
      });
      let lineY = cursorY;
      for (const line of valueLines) {
        page.drawText(line, {
          x: marginX + labelWidth,
          y: lineY,
          size: 9.5,
          font: fontRegular,
          color: colors.slate,
        });
        lineY -= 13;
      }
      cursorY -= rowHeight;
    }
  };

  const drawWrappedParagraphs = (text: string, fontSize = 9.5, indent = 0) => {
    const lines = wrapTextLines(text, fontRegular, fontSize, contentWidth - indent);
    const step = fontSize + 4;
    for (const line of lines) {
      ensureSpace(step + 2);
      if (line) {
        page.drawText(line, {
          x: marginX + indent,
          y: cursorY,
          size: fontSize,
          font: fontRegular,
          color: colors.slate,
        });
      }
      cursorY -= step;
    }
  };

  drawHeaderBanner();

  // Claim Overview Section
  drawSectionHeading("1. Product, Purchase & Claim Summary");
  drawKeyValueRows([
    ["Product & Brand", report.productNameAndBrand],
    ["Model Number", report.modelNumber],
    ["Serial / IMEI", report.serialNumber],
    ["Purchase Date", report.purchaseDate],
    ["Retailer / Seller", report.retailer],
    ["Purchase Price", report.purchasePriceDisplay],
    ["Claim Created", report.claimCreatedDate],
    ["Claim Status", report.claimStatusLabel],
  ]);

  // Warranty Record Section
  drawSectionHeading("2. Warranty Period & Coverage Summary");
  drawKeyValueRows([
    ["Warranty Provider", report.warrantyProvider],
    ["Warranty Type", report.warrantyType],
    ["Warranty Start Date", report.warrantyStartDate],
    ["Warranty Expiry Date", report.warrantyExpiryDate],
  ]);
  for (const line of report.coverageSummary) {
    drawWrappedParagraphs(`- ${line}`, 9.5, 4);
  }

  // Reported Issue Section
  drawSectionHeading("3. Reported Defect & Timeline");
  drawKeyValueRows([
    ["Issue Manifested", report.problemDate],
    [
      "Selected Symptoms",
      report.symptoms.length > 0 ? report.symptoms.join(", ") : "None specified",
    ],
  ]);
  drawWrappedParagraphs(`Reported Problem: ${report.reportedIssue}`, 9.5, 0);

  // Formal Claim Letter Section
  drawSectionHeading("4. Formal Claim Letter");
  drawKeyValueRows([
    ["Subject", report.letterSubject],
    ["Recipient", report.letterRecipient],
  ]);
  cursorY -= 4;
  drawWrappedParagraphs(report.letterBody, 9.5, 6);
  cursorY -= 6;
  drawKeyValueRows([["Requested Resolution", report.requestedResolution]]);

  // Supporting Document References Section (kept separate from binary files)
  drawSectionHeading("5. Supporting Document References (Separate Files)");
  if (report.supportingDocuments.length === 0) {
    drawWrappedParagraphs(
      "No uploaded supporting documents linked to this product record.",
      9.5,
      0
    );
  } else {
    for (const docRef of report.supportingDocuments) {
      drawWrappedParagraphs(
        `- ${docRef.fileName} (${docRef.roleLabel} | Uploaded: ${docRef.uploadedAt})`,
        9.5,
        4
      );
    }
  }
  cursorY -= 6;
  drawWrappedParagraphs(
    "Note: Original uploaded invoices, receipts, and warranty booklets are retained separately from this PDF summary. WarrantyWise AI organizes user-supplied records and drafts; final warranty adjudication rests with the provider.",
    8.5,
    0
  );

  // Add consistent page footers across all pages
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i++) {
    const p = pages[i];
    p.drawLine({
      start: { x: marginX, y: 36 },
      end: { x: pageWidth - marginX, y: 36 },
      thickness: 0.5,
      color: colors.border,
    });
    p.drawText(
      toPdfSafeText(`WarrantyWise AI Claim Report  |  Claim ID: ${report.claimId}`),
      {
        x: marginX,
        y: 23,
        size: 8,
        font: fontRegular,
        color: colors.muted,
      }
    );
    const pageLabel = `Page ${i + 1} of ${totalPages}`;
    const labelWidth = fontRegular.widthOfTextAtSize(pageLabel, 8);
    p.drawText(pageLabel, {
      x: pageWidth - marginX - labelWidth,
      y: 23,
      size: 8,
      font: fontRegular,
      color: colors.muted,
    });
  }

  return pdfDoc.save();
}
