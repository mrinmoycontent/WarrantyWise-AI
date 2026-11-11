/**
 * Button-specific regression tests exercising action handlers, persistence,
 * Demo vs. real-mode isolation, fail-honest error paths, and UI render states.
 * Run with: npx tsx tests/button_handlers.test.ts
 */
import React from "react";
import ReactDOMServer from "react-dom/server";
import type { ClaimRecord, NotificationRecord, ProductItem } from "../src/types/warranty.ts";

function check(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function expectRejects(fn: () => Promise<unknown>, pattern: RegExp, message: string): Promise<void> {
  try {
    await fn();
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    check(pattern.test(text), `${message} (got "${text}")`);
    return;
  }
  throw new Error(`Expected rejection for: ${message}`);
}

const memStorage = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  get length() {
    return memStorage.size;
  },
  getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
  setItem: (k: string, v: string) => memStorage.set(k, String(v)),
  removeItem: (k: string) => memStorage.delete(k),
  clear: () => memStorage.clear(),
  key: (idx: number) => Array.from(memStorage.keys())[idx] ?? null,
};

async function run() {
  const storage = await import("../src/services/storageService.ts");
  const { ClaimHistoryView } = await import("../src/views/ClaimHistoryView.tsx");
  const { NotificationsView } = await import("../src/views/NotificationsView.tsx");
  const { normalizeSavedClaimRecord } = await import("../src/utils/claimSanitizer.ts");

  // 1. Seed real user data (unauthenticated) and confirm fail-honest rejections
  storage.setDemoMode(false);
  const guestClaim: ClaimRecord = {
    id: "claim_guest_1",
    productId: "prod_guest_1",
    userId: "usr_guest",
    title: "Guest Claim",
    reportedProblem: "No power",
    problemDate: "2026-11-05",
    symptoms: ["No power"],
    status: "potentially_covered",
    userApproved: true,
    createdAt: "2026-11-05T10:00:00Z",
    updatedAt: "2026-11-05T10:00:00Z",
  };
  const guestNotif: NotificationRecord = {
    id: "notif_guest_1",
    userId: "usr_guest",
    type: "claim_update",
    title: "Guest Alert",
    message: "Should stay unread",
    date: "2026-11-05T10:00:00Z",
    read: false,
    priority: "normal",
  };
  localStorage.setItem("warrantywise_claims_v2_usr_guest", JSON.stringify([guestClaim]));
  localStorage.setItem("warrantywise_notifications_v2_usr_guest", JSON.stringify([guestNotif]));

  await expectRejects(
    () => storage.clearAllClaimsAsync(),
    /Authentication required/i,
    "clearAllClaimsAsync must reject when unauthenticated in real mode"
  );
  await expectRejects(
    () => storage.markAllNotificationsAsReadAsync(),
    /Authentication required/i,
    "markAllNotificationsAsReadAsync must reject when unauthenticated in real mode"
  );
  await expectRejects(
    () => storage.updateClaimStatusAsync("claim_guest_1", "submitted"),
    /Authentication required/i,
    "updateClaimStatusAsync must reject when unauthenticated in real mode"
  );
  check(storage.getClaims().length === 1, "Failed clear must preserve claims");
  check(storage.getNotifications()[0].read === false, "Failed mark-read must preserve unread alert");

  // 2. Demo Mode tests for all 4 buttons
  storage.setDemoMode(true);
  const demoProducts = storage.getProducts();
  const demoWarranties = storage.getWarranties();
  const demoDocs = storage.getDocuments();
  const initialClaims = storage.getClaims();
  check(initialClaims.length >= 1, "Demo mode starts with sample claim");

  const secondClaim: ClaimRecord = {
    id: "claim_demo_mac_2",
    productId: demoProducts[0].id,
    userId: "usr_demo_presentation",
    title: `Warranty assessment request: ${demoProducts[0].name}`,
    reportedProblem: "Display hinge flicker",
    problemDate: "2026-11-09",
    symptoms: ["Screen flickering"],
    status: "potentially_covered",
    userApproved: true,
    productSnapshot: demoProducts[0],
    claimDraft: {
      subject: `Claim for ${demoProducts[0].name}`,
      recipient_type: "Apple Support",
      body: "Original drafted claim letter",
      evidence_attachments_list: [],
      requested_resolution: "Repair",
      legal_basis_summary: "Warranty",
    },
    createdAt: "2026-11-09T10:00:00Z",
    updatedAt: "2026-11-09T10:00:00Z",
  };
  await storage.saveClaimAsync(secondClaim);
  const twoClaims = storage.getClaims();
  check(twoClaims.length >= 2, "Two claims stored cleanly in Demo Mode");

  // Multi-claim selection & normalization separation
  const resolvedFirst = normalizeSavedClaimRecord(twoClaims[0], {
    products: demoProducts,
    warranties: demoWarranties,
    documents: demoDocs,
  });
  const resolvedSecond = normalizeSavedClaimRecord(twoClaims[1], {
    products: demoProducts,
    warranties: demoWarranties,
    documents: demoDocs,
  });
  check(
    resolvedFirst.product.id !== resolvedSecond.product.id,
    "Distinct claims resolve distinct product contexts"
  );

  // Claim Status Actions persistence & field retention
  const submitted = await storage.updateClaimStatusAsync("claim_demo_mac_2", "submitted");
  check(submitted.status === "submitted" && Boolean(submitted.submissionDate), "Submitted status persisted");
  const approved = await storage.updateClaimStatusAsync("claim_demo_mac_2", "approved");
  check(approved.status === "approved" && approved.claimDraft?.body === "Original drafted claim letter", "Approved persisted & preserved letter");
  const resolved = await storage.updateClaimStatusAsync("claim_demo_mac_2", "resolved");
  check(resolved.status === "resolved" && Boolean(resolved.resolutionDate), "Resolved persisted & set resolutionDate");

  // Alerts — Mark All Read
  const unreadBefore = storage.getNotifications().filter((n) => !n.read).length;
  check(unreadBefore >= 1, "Demo alerts start unread");
  const marked = await storage.markAllNotificationsAsReadAsync();
  check(marked === unreadBefore, "Returned marked unread count");
  check(storage.getNotifications().filter((n) => !n.read).length === 0, "Unread count drops to 0");

  // UI SSR checks for AlertsView & ClaimHistoryView buttons
  const alertsHtmlAfter = ReactDOMServer.renderToStaticMarkup(
    React.createElement(NotificationsView, {
      notifications: storage.getNotifications(),
      products: demoProducts,
      onNavigate: () => {},
    })
  );
  check(alertsHtmlAfter.includes("0 Unread") && alertsHtmlAfter.includes("disabled"), "Mark All Read disabled when 0 unread");

  const historyHtmlBeforeClear = ReactDOMServer.renderToStaticMarkup(
    React.createElement(ClaimHistoryView, {
      claims: storage.getClaims(),
      products: demoProducts,
      warranties: demoWarranties,
      documents: demoDocs,
      onNavigate: () => {},
      onSelectProductForClaim: () => {},
    })
  );
  check(
    historyHtmlBeforeClear.includes(`Clear Claims (${twoClaims.length})`) &&
      historyHtmlBeforeClear.includes("View Letter &amp; Reasoning"),
    "ClaimHistoryView renders Clear Claims count and View Letter & Reasoning buttons"
  );

  // Claims Vault — Clear Claims (deletes ONLY claims, prevents demo re-seed, preserves products/warranties/docs)
  const deletedCount = await storage.clearAllClaimsAsync();
  check(deletedCount === twoClaims.length, "clearAllClaimsAsync reports exact deleted claim count");
  check(storage.getClaims().length === 0, "Claims empty after Clear Claims");
  check(storage.getClaims().length === 0, "Cleared demo claims do not auto-reappear on subsequent reads");
  check(storage.getProducts().length === demoProducts.length, "Products preserved after Clear Claims");
  check(storage.getWarranties().length === demoWarranties.length, "Warranties preserved after Clear Claims");
  check(storage.getDocuments().length === demoDocs.length, "Documents preserved after Clear Claims");

  // Real user storage untouched
  storage.setDemoMode(false);
  check(storage.getClaims().length === 1 && storage.getClaims()[0].id === "claim_guest_1", "Real-user claims untouched");
  check(storage.getNotifications()[0].read === false, "Real-user alerts untouched");

  // Suppress unused import warning cleanly
  const _: ProductItem[] = demoProducts;
  check(Array.isArray(_), "Sanity check");

  console.log("ALL REPOSITORY BUTTON REGRESSION CHECKS PASSED");
  process.exit(0);
}

run().catch((err) => {
  console.error("BUTTON REGRESSION TEST FAILED:", err);
  process.exit(1);
});
