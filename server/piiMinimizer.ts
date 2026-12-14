/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Masks incidental personal identifiers from free-text inputs before sending
 * Claim Copilot prompts to Gemini, while preserving hardware identifiers
 * (brand, model, serial number), dates, amounts, and reported defect details
 * needed for legitimate warranty analysis.
 */
export function maskPersonalDataForAi(input: unknown): string {
  if (typeof input !== "string") return "";
  let text = input;
  if (!text.trim()) return "";

  // 1. Email addresses
  text = text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]");

  // 2. Indian PAN (5 letters + 4 digits + 1 letter)
  text = text.replace(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, "[REDACTED_PAN]");

  // 3. Aadhaar-shaped 12-digit spaced/hyphenated personal IDs (e.g. "2345 6789 0123")
  text = text.replace(/\b[2-9]\d{3}[\s-]\d{4}[\s-]\d{4}\b/g, "[REDACTED_GOV_ID]");

  // 4. Payment card sequences (13-19 digits with optional spaces/hyphens)
  text = text.replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
    const digitsOnly = match.replace(/\D/g, "");
    return digitsOnly.length >= 13 && digitsOnly.length <= 19 ? "[REDACTED_CARD]" : match;
  });

  // 5. Indian mobile (+91XXXXXXXXXX / +91 XXXXX XXXXX / 10-digit starting 6-9) & international phone numbers
  text = text.replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?[6-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}|\+\d{1,3}[\s.-]?\d{4,5}[\s.-]?\d{5,6})/g, (match) => {
    const digitsOnly = match.replace(/\D/g, "");
    if (digitsOnly.length >= 10 && digitsOnly.length <= 13) {
      return "[REDACTED_PHONE]";
    }
    return match;
  });

  // 6. Common labeled residential/shipping address blocks (single-line)
  text = text.replace(
    /\b(?:shipping\s+address|billing\s+address|residential\s+address|address)\s*:\s*[^\n;|]{8,160}/gi,
    "Address: [REDACTED_ADDRESS]"
  );

  // 7. Customer name labels if pasted into excerpts
  text = text.replace(
    /\b(?:customer\s+name|bill\s+to|ship\s+to)\s*:\s*[^\n;|]{2,80}/gi,
    "Customer: [REDACTED_NAME]"
  );

  return text;
}
