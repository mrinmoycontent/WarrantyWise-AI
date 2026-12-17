/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { formatProductDisplayName } from "./productFormat.ts";
import { getDaysInMonth } from "./warrantyExtraction.ts";
import type {
  NotificationRecord,
  ProductItem,
  WarrantyRecord,
} from "../types/warranty.ts";

export type ExpiryAlertMilestone = "30d" | "15d" | "7d" | "0d" | "expired";

export const EXPIRY_ALERT_PREFIX = "exp_alert_";

export interface LocalYmdDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

/**
 * Parses a strict calendar YYYY-MM-DD date string without UTC rollover side effects.
 * Returns null for invalid dates (e.g. 2025-02-29, empty strings, non-dates).
 */
export function parseLocalDateYmd(value?: string | null): LocalYmdDate | null {
  if (!value || typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2199 || month < 1 || month > 12 || day < 1) {
    return null;
  }
  const maxDay = getDaysInMonth(year, month);
  if (day > maxDay) return null;
  return { year, month, day };
}

/**
 * Extracts the user's current local calendar date (YYYY-MM-DD) safely across timezones.
 */
export function formatLocalDateYmd(referenceDate: Date = new Date()): string {
  const y = referenceDate.getFullYear();
  const m = String(referenceDate.getMonth() + 1).padStart(2, "0");
  const d = String(referenceDate.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns exact whole calendar days between referenceDate's local calendar date and
 * the warranty endDate string (`YYYY-MM-DD`), immune to DST hour shifts.
 * Positive => days until expiry; 0 => expires today; negative => days past expiry.
 */
export function calculateDaysUntilExpiry(
  endDateStr?: string | null,
  referenceDate: Date = new Date()
): number | null {
  const parsedEnd = parseLocalDateYmd(endDateStr);
  if (!parsedEnd) return null;

  const endUtcMs = Date.UTC(parsedEnd.year, parsedEnd.month - 1, parsedEnd.day);
  const refUtcMs = Date.UTC(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  return Math.round((endUtcMs - refUtcMs) / 86_400_000);
}

/**
 * Maps days remaining into the canonical deterministic reminder milestone.
 */
export function resolveExpiryMilestone(daysUntil: number | null): ExpiryAlertMilestone | null {
  if (daysUntil === null) return null;
  if (daysUntil < 0) return "expired";
  if (daysUntil === 0) return "0d";
  if (daysUntil <= 7) return "7d";
  if (daysUntil <= 15) return "15d";
  if (daysUntil <= 30) return "30d";
  return null;
}

export function buildExpiryAlertId(
  productId: string,
  endDate: string,
  milestone: ExpiryAlertMilestone
): string {
  const cleanProductId = String(productId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  const cleanEnd = String(endDate || "").replace(/[^0-9-]/g, "");
  return `${EXPIRY_ALERT_PREFIX}${cleanProductId}_${cleanEnd}_${milestone}`;
}

export interface ExpectedExpiryAlert {
  id: string;
  productId: string;
  endDate: string;
  milestone: ExpiryAlertMilestone;
  daysUntil: number;
  notification: NotificationRecord;
}

export function buildExpectedExpiryAlert(params: {
  userId: string;
  product: ProductItem;
  warranty?: WarrantyRecord | null;
  referenceDate?: Date;
}): ExpectedExpiryAlert | null {
  const { userId, product, warranty, referenceDate = new Date() } = params;
  if (!warranty || warranty.productId !== product.id) return null;

  const parsedEnd = parseLocalDateYmd(warranty.endDate);
  if (!parsedEnd) return null;

  const endDate = warranty.endDate.trim();
  const daysUntil = calculateDaysUntilExpiry(endDate, referenceDate);
  const milestone = resolveExpiryMilestone(daysUntil);
  if (daysUntil === null || !milestone) return null;

  const displayName = formatProductDisplayName(product.brand, product.name) || product.name;
  const providerSuffix = warranty.provider ? ` (${warranty.provider})` : "";

  let title: string;
  let message: string;
  let priority: NotificationRecord["priority"];

  switch (milestone) {
    case "30d":
      priority = "normal";
      title =
        daysUntil === 30
          ? `30-Day Warranty Reminder: ${displayName}`
          : `Warranty Expiring in ${daysUntil} Days: ${displayName}`;
      message = `Recorded coverage${providerSuffix} ends on ${endDate} (${daysUntil} days left). Review your warranty terms and check for any hardware defects before the window closes.`;
      break;
    case "15d":
      priority = "high";
      title =
        daysUntil === 15
          ? `15-Day Warranty Reminder: ${displayName}`
          : `Warranty Expiring in ${daysUntil} Days: ${displayName}`;
      message = `Recorded coverage${providerSuffix} ends on ${endDate} (${daysUntil} days left). Ensure invoices and warranty documents are linked in case you need a claim.`;
      break;
    case "7d":
      priority = "urgent";
      title =
        daysUntil === 7
          ? `7-Day Final Warranty Reminder: ${displayName}`
          : `Urgent: ${daysUntil} Day${daysUntil === 1 ? "" : "s"} Left — ${displayName}`;
      message = `Recorded coverage${providerSuffix} expires soon on ${endDate} (${daysUntil} day${daysUntil === 1 ? "" : "s"} left). Initiate a claim now if you have noticed any issue.`;
      break;
    case "0d":
      priority = "urgent";
      title = `Warranty Expires Today: ${displayName}`;
      message = `Recorded coverage${providerSuffix} expires today (${endDate}). Check hardware status immediately and submit any eligible warranty request today.`;
      break;
    case "expired": {
      const daysPast = Math.abs(daysUntil);
      priority = "urgent";
      title = `Warranty Expired: ${displayName}`;
      message = `Recorded coverage${providerSuffix} expired on ${endDate} (${daysPast} day${daysPast === 1 ? "" : "s"} ago). Check whether your defect occurred before expiry or if extended coverage applies.`;
      break;
    }
  }

  return {
    id: buildExpiryAlertId(product.id, endDate, milestone),
    productId: product.id,
    endDate,
    milestone,
    daysUntil,
    notification: {
      id: buildExpiryAlertId(product.id, endDate, milestone),
      userId,
      productId: product.id,
      type: "warranty_expiry",
      title,
      message,
      date: referenceDate.toISOString(),
      read: false,
      priority,
      linkTarget: "products",
    },
  };
}

/**
 * Reconciles deterministic expiry notifications per user:
 * - Never duplicates an already-stored alert for the same product, endDate, and milestone.
 * - Preserves `read` status for already-acknowledged milestone alerts.
 * - Deletes stale expiry alerts when a product is deleted or its warranty endDate changes.
 */
export function reconcileWarrantyExpiryNotifications(params: {
  userId: string;
  products: ProductItem[];
  warranties: WarrantyRecord[];
  existingNotifications: NotificationRecord[];
  referenceDate?: Date;
}): {
  nextNotifications: NotificationRecord[];
  upserts: NotificationRecord[];
  deletedIds: string[];
} {
  const {
    userId,
    products,
    warranties,
    existingNotifications,
    referenceDate = new Date(),
  } = params;

  const expectedByProductId = new Map<string, ExpectedExpiryAlert>();
  for (const product of products) {
    const warranty = warranties.find(
      (w) => (product.warrantyId && w.id === product.warrantyId) || w.productId === product.id
    );
    const expected = buildExpectedExpiryAlert({
      userId,
      product,
      warranty,
      referenceDate,
    });
    if (expected) {
      expectedByProductId.set(product.id, expected);
    }
  }

  const existingById = new Map<string, NotificationRecord>();
  for (const n of existingNotifications) {
    if (n?.id) existingById.set(n.id, n);
  }

  const deletedIds: string[] = [];
  const retained: NotificationRecord[] = [];

  for (const notif of existingNotifications) {
    if (!notif?.id) continue;
    const isManagedExpiryAlert = notif.id.startsWith(EXPIRY_ALERT_PREFIX);
    if (!isManagedExpiryAlert) {
      retained.push(notif);
      continue;
    }

    const expected = notif.productId ? expectedByProductId.get(notif.productId) : undefined;
    if (!expected || expected.id !== notif.id) {
      // Remove alerts for deleted products, invalidated dates, changed end dates,
      // or superseded earlier reminder brackets so only current status alerts remain.
      deletedIds.push(notif.id);
      continue;
    }

    retained.push(notif);
  }

  const upserts: NotificationRecord[] = [];
  for (const expected of expectedByProductId.values()) {
    const existing = existingById.get(expected.id);
    if (!existing) {
      upserts.push(expected.notification);
      retained.push(expected.notification);
    }
  }

  const nextNotifications = [...retained].sort((a, b) => {
    const tA = new Date(a.date || 0).getTime() || 0;
    const tB = new Date(b.date || 0).getTime() || 0;
    return tB - tA;
  });

  return { nextNotifications, upserts, deletedIds };
}
