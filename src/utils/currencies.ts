/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface CurrencyItem {
  code: string;
  symbol: string;
  name: string;
  flag: string;
}

export const SUPPORTED_CURRENCIES: CurrencyItem[] = [
  { code: "INR", symbol: "₹", name: "Indian Rupee", flag: "🇮🇳" },
  { code: "USD", symbol: "$", name: "US Dollar", flag: "🇺🇸" },
  { code: "EUR", symbol: "€", name: "Euro", flag: "🇪🇺" },
  { code: "GBP", symbol: "£", name: "British Pound", flag: "🇬🇧" },
  { code: "AED", symbol: "AED", name: "UAE Dirham", flag: "🇦🇪" },
  { code: "AUD", symbol: "A$", name: "Australian Dollar", flag: "🇦🇺" },
  { code: "CAD", symbol: "C$", name: "Canadian Dollar", flag: "🇨🇦" },
  { code: "SGD", symbol: "S$", name: "Singapore Dollar", flag: "🇸🇬" },
  { code: "JPY", symbol: "¥", name: "Japanese Yen", flag: "🇯🇵" },
  { code: "CHF", symbol: "CHF", name: "Swiss Franc", flag: "🇨🇭" },
  { code: "CNY", symbol: "¥", name: "Chinese Yuan", flag: "🇨🇳" },
  { code: "HKD", symbol: "HK$", name: "Hong Kong Dollar", flag: "🇭🇰" },
  { code: "NZD", symbol: "NZ$", name: "New Zealand Dollar", flag: "🇳🇿" },
  { code: "SAR", symbol: "SAR", name: "Saudi Riyal", flag: "🇸🇦" },
  { code: "QAR", symbol: "QAR", name: "Qatari Riyal", flag: "🇶🇦" },
  { code: "ZAR", symbol: "R", name: "South African Rand", flag: "🇿🇦" },
  { code: "BRL", symbol: "R$", name: "Brazilian Real", flag: "🇧🇷" },
  { code: "KRW", symbol: "₩", name: "South Korean Won", flag: "🇰🇷" },
  { code: "MYR", symbol: "RM", name: "Malaysian Ringgit", flag: "🇲🇾" },
  { code: "THB", symbol: "฿", name: "Thai Baht", flag: "🇹🇭" },
];

export const DEFAULT_CURRENCY = "INR";

export function getCurrencyInfo(code?: string): CurrencyItem {
  if (!code) return SUPPORTED_CURRENCIES[0]; // INR
  const upper = code.toUpperCase().trim();
  const found = SUPPORTED_CURRENCIES.find((c) => c.code === upper);
  if (found) return found;

  // Fallback if ISO code is unknown
  return { code: upper, symbol: upper, name: upper, flag: "🌐" };
}

export function formatCurrencyAmount(
  amount: number | null | undefined,
  currencyCode?: string
): string {
  if (amount === null || amount === undefined || isNaN(amount)) {
    return "—";
  }

  const code = (currencyCode || DEFAULT_CURRENCY).toUpperCase().trim();
  const info = getCurrencyInfo(code);

  try {
    if (code === "INR") {
      // Indian numbering system formatting
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
      }).format(amount);
    }

    return new Intl.NumberFormat(getLocaleForCurrency(code), {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${info.symbol}${amount.toLocaleString()}`;
  }
}

function getLocaleForCurrency(code: string): string {
  switch (code) {
    case "INR":
      return "en-IN";
    case "USD":
      return "en-US";
    case "EUR":
      return "de-DE";
    case "GBP":
      return "en-GB";
    case "JPY":
      return "ja-JP";
    case "AUD":
      return "en-AU";
    case "CAD":
      return "en-CA";
    case "SGD":
      return "en-SG";
    case "AED":
      return "ar-AE";
    case "BRL":
      return "pt-BR";
    default:
      return "en-US";
  }
}

export function detectCurrencyFromText(rawText: string): string {
  if (!rawText) return DEFAULT_CURRENCY;
  const upper = rawText.toUpperCase();

  // Explicit symbols and keywords
  if (rawText.includes("₹") || upper.includes("INR") || upper.includes("RS.") || upper.includes("RS ") || upper.includes("RUPEES") || upper.includes("RUPEE")) {
    return "INR";
  }
  if (rawText.includes("€") || upper.includes("EUR") || upper.includes("EURO")) {
    return "EUR";
  }
  if (rawText.includes("£") || upper.includes("GBP") || upper.includes("POUND")) {
    return "GBP";
  }
  if (rawText.includes("¥") || upper.includes("JPY") || upper.includes("YEN")) {
    return "JPY";
  }
  if (upper.includes("AED") || rawText.includes("د.إ") || upper.includes("DIRHAM")) {
    return "AED";
  }
  if (upper.includes("AUD") || upper.includes("A$")) {
    return "AUD";
  }
  if (upper.includes("CAD") || upper.includes("C$")) {
    return "CAD";
  }
  if (upper.includes("SGD") || upper.includes("S$")) {
    return "SGD";
  }
  if (rawText.includes("$") || upper.includes("USD") || upper.includes("DOLLAR")) {
    return "USD";
  }

  return DEFAULT_CURRENCY;
}
