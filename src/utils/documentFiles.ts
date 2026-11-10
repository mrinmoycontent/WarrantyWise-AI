/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type SupportedDocumentMimeType = (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024;

const MIME_ALIASES: Record<string, SupportedDocumentMimeType> = {
  "application/pdf": "application/pdf",
  "application/x-pdf": "application/pdf",
  "image/jpeg": "image/jpeg",
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/png": "image/png",
  "image/webp": "image/webp",
};

/** Normalizes browser-supplied MIME types, data URL headers, and file extensions. */
export function normalizeDocumentMimeType(
  rawMime?: string | null,
  fileName?: string | null,
  dataUrl?: string | null
): SupportedDocumentMimeType | null {
  const cleaned = String(rawMime || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (cleaned && cleaned !== "application/octet-stream" && MIME_ALIASES[cleaned]) {
    return MIME_ALIASES[cleaned];
  }

  if (dataUrl) {
    const match = /^data:([^;,\s]+);base64,/i.exec(dataUrl);
    const dataMime = match?.[1]?.toLowerCase();
    if (dataMime && dataMime !== "application/octet-stream" && MIME_ALIASES[dataMime]) {
      return MIME_ALIASES[dataMime];
    }
  }

  const name = String(fileName || "").toLowerCase();
  if (/\.pdf$/i.test(name)) return "application/pdf";
  if (/\.(jpe?g)$/i.test(name)) return "image/jpeg";
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.webp$/i.test(name)) return "image/webp";

  return null;
}

export interface DocumentValidationResult {
  valid: boolean;
  mimeType?: SupportedDocumentMimeType;
  error?: string;
}

/** Validates file format and 10 MB size ceiling prior to reading or uploading. */
export function validateDocumentUploadFile(file: File): DocumentValidationResult {
  if (!file) {
    return { valid: false, error: "Please select a document file." };
  }

  if (file.size <= 0) {
    return { valid: false, error: "The selected file is empty. Please choose a valid document." };
  }

  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    return {
      valid: false,
      error: "File exceeds the 10 MB limit. Please upload a smaller or compressed document.",
    };
  }

  const hasAllowedExtension = /\.(pdf|jpe?g|png|webp)$/i.test(file.name);
  const rawType = (file.type || "").split(";")[0].trim().toLowerCase();
  const isGenericBinary = !rawType || rawType === "application/octet-stream";

  // Reject explicit disallowed MIME types (e.g. text/html or application/zip renamed to .pdf)
  if (!isGenericBinary && !MIME_ALIASES[rawType]) {
    return {
      valid: false,
      error: "Unsupported file format. Accepted formats: PDF, JPG, JPEG, PNG, and WEBP.",
    };
  }

  const normalizedMime = normalizeDocumentMimeType(rawType, file.name);
  if (!normalizedMime || (!hasAllowedExtension && isGenericBinary)) {
    return {
      valid: false,
      error: "Unsupported file format. Accepted formats: PDF, JPG, JPEG, PNG, and WEBP.",
    };
  }

  return { valid: true, mimeType: normalizedMime };
}
