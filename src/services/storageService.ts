/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ProductItem,
  WarrantyRecord,
  UploadedDocument,
  ClaimRecord,
  ServiceRecord,
  NotificationRecord,
  UserProfile,
  WarrantyStatus,
} from "../types/warranty.ts";
import {
  initialUser,
  sampleProducts,
  sampleWarranties,
  sampleClaims,
  sampleServiceHistory,
  sampleNotifications,
  sampleDocuments,
} from "../data/seedData.ts";
import {
  db,
  auth,
  handleFirestoreError,
  OperationType,
  testConnection,
} from "./firebase.ts";
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  getDocs,
  query,
  where,
  onSnapshot,
  collection,
  Unsubscribe,
} from "firebase/firestore";
import { onAuthStateChanged, deleteUser } from "firebase/auth";
import { deleteDocumentFromStorage } from "./storageUploadService.ts";
import { deriveWarrantyExpiryDate } from "../utils/warrantyExtraction.ts";
import { reconcileWarrantyExpiryNotifications } from "../utils/warrantyExpiryAlerts.ts";

const STORAGE_KEYS = {
  USER: "warrantywise_user_v2",
  USER_PREFIX: "warrantywise_user_v2_",
  DEMO_MODE: "warrantywise_demo_mode_v2",
  PRODUCTS_PREFIX: "warrantywise_products_v2_",
  WARRANTIES_PREFIX: "warrantywise_warranties_v2_",
  CLAIMS_PREFIX: "warrantywise_claims_v2_",
  DOCUMENTS_PREFIX: "warrantywise_documents_v2_",
  SERVICES_PREFIX: "warrantywise_services_v2_",
  NOTIFICATIONS_PREFIX: "warrantywise_notifications_v2_",
  // Demo keys
  DEMO_PRODUCTS: "warrantywise_demo_products_v2",
  DEMO_WARRANTIES: "warrantywise_demo_warranties_v2",
  DEMO_CLAIMS: "warrantywise_demo_claims_v2",
  DEMO_DOCUMENTS: "warrantywise_demo_documents_v2",
  DEMO_SERVICES: "warrantywise_demo_services_v2",
  DEMO_NOTIFICATIONS: "warrantywise_demo_notifications_v2",
  DEMO_CLAIMS_CLEARED: "warrantywise_demo_claims_cleared_v2",
};

type Listener = () => void;
const listeners = new Set<Listener>();

function notifyListeners() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      console.error("Listener error:", e);
    }
  });
}

export function subscribeToStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let isSyncingProducts = false;
let productsSyncError: string | null = null;

export function isProductsLoading(): boolean {
  if (isDemoModeActive()) return false;
  return isSyncingProducts;
}

export function getProductsSyncError(): string | null {
  if (isDemoModeActive()) return null;
  return productsSyncError;
}

/** Recursively strips undefined values because Firestore rejects undefined properties. */
export function stripUndefinedFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedFields(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        clean[k] = stripUndefinedFields(v);
      }
    }
    return clean as T;
  }
  return value;
}

function upsertLocalRecord<T extends { id: string }>(storageKey: string, currentList: T[], item: T): void {
  const next = [...currentList];
  const index = next.findIndex((entry) => entry.id === item.id);
  if (index >= 0) {
    next[index] = item;
  } else {
    next.unshift(item);
  }
  localStorage.setItem(storageKey, JSON.stringify(next));
}

function removeLocalRecord<T extends { id: string }>(storageKey: string, currentList: T[], id: string): void {
  const next = currentList.filter((entry) => entry.id !== id);
  localStorage.setItem(storageKey, JSON.stringify(next));
}

function sortNewestFirst<T extends { createdAt?: string; updatedAt?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const tA = new Date(a.updatedAt || a.createdAt || 0).getTime() || 0;
    const tB = new Date(b.updatedAt || b.createdAt || 0).getTime() || 0;
    return tB - tA;
  });
}

// Demo Mode Management
export function isDemoModeActive(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.DEMO_MODE) === "true";
  } catch {
    return false;
  }
}

export function setDemoMode(active: boolean): void {
  try {
    if (active) {
      localStorage.setItem(STORAGE_KEYS.DEMO_MODE, "true");
      seedDemoDataIfEmpty();
      void syncWarrantyExpiryAlertsAsync().catch((err) => {
        console.warn("Demo expiry alert sync skipped:", err);
      });
    } else {
      localStorage.setItem(STORAGE_KEYS.DEMO_MODE, "false");
    }
    notifyListeners();
  } catch (e) {
    console.error("Failed to toggle demo mode:", e);
  }
}

// User Profile
export function getUserProfile(): UserProfile {
  if (isDemoModeActive()) {
    return {
      id: "usr_demo_presentation",
      displayName: "Demo Showcase User",
      email: "demo@warrantywise.local",
      createdAt: "2026-01-01T00:00:00.000Z",
      consentAiProcessing: false,
      emailNotifications: false,
      expiryAlertThresholdDays: 30,
    };
  }

  const currentUid = auth.currentUser?.uid;
  const userKey = currentUid ? `${STORAGE_KEYS.USER_PREFIX}${currentUid}` : STORAGE_KEYS.USER;

  let cached: Partial<UserProfile> = {};
  try {
    // Strictly isolate per-UID preferences when signed in; never inherit another account's consent from shared storage
    const raw = currentUid
      ? localStorage.getItem(userKey)
      : localStorage.getItem(STORAGE_KEYS.USER);
    if (raw) {
      cached = JSON.parse(raw);
    }
  } catch {
    // Ignore malformed local profile cache
  }

  // If Firebase user is authenticated, reflect their verified credentials merged with saved preferences
  if (auth.currentUser && currentUid) {
    return {
      id: currentUid,
      displayName: auth.currentUser.displayName || cached.displayName || "Verified User",
      email: auth.currentUser.email || cached.email || "",
      createdAt: auth.currentUser.metadata.creationTime || cached.createdAt || new Date().toISOString(),
      consentAiProcessing: typeof cached.consentAiProcessing === "boolean" ? cached.consentAiProcessing : false,
      emailNotifications: typeof cached.emailNotifications === "boolean" ? cached.emailNotifications : false,
      expiryAlertThresholdDays: typeof cached.expiryAlertThresholdDays === "number" ? cached.expiryAlertThresholdDays : 30,
    };
  }

  // Real user default / guest
  const defaultUser: UserProfile = {
    id: "usr_guest",
    displayName: cached.displayName || "Guest Consumer",
    email: cached.email || "",
    createdAt: cached.createdAt || new Date().toISOString(),
    consentAiProcessing: typeof cached.consentAiProcessing === "boolean" ? cached.consentAiProcessing : false,
    emailNotifications: typeof cached.emailNotifications === "boolean" ? cached.emailNotifications : false,
    expiryAlertThresholdDays: typeof cached.expiryAlertThresholdDays === "number" ? cached.expiryAlertThresholdDays : 30,
  };
  return defaultUser;
}

/** Removes cached browser records for a user session on sign-out or account deletion without touching cloud data. */
export function clearSessionBrowserCache(explicitUid?: string | null): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.USER);
    if (explicitUid && explicitUid !== "usr_guest") {
      localStorage.removeItem(`${STORAGE_KEYS.USER_PREFIX}${explicitUid}`);
      localStorage.removeItem(`${STORAGE_KEYS.PRODUCTS_PREFIX}${explicitUid}`);
      localStorage.removeItem(`${STORAGE_KEYS.WARRANTIES_PREFIX}${explicitUid}`);
      localStorage.removeItem(`${STORAGE_KEYS.CLAIMS_PREFIX}${explicitUid}`);
      localStorage.removeItem(`${STORAGE_KEYS.DOCUMENTS_PREFIX}${explicitUid}`);
      localStorage.removeItem(`${STORAGE_KEYS.SERVICES_PREFIX}${explicitUid}`);
      localStorage.removeItem(`${STORAGE_KEYS.NOTIFICATIONS_PREFIX}${explicitUid}`);
    }
    notifyListeners();
  } catch {
    // Ignore storage cleanup errors
  }
}

/** Updates only local browser cache for an authenticated profile loaded from Firestore. */
export function cacheUserProfileLocally(user: UserProfile): void {
  if (isDemoModeActive()) return;
  const currentUid = auth.currentUser?.uid;
  const targetId = currentUid || user.id;
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  localStorage.setItem(`${STORAGE_KEYS.USER_PREFIX}${targetId}`, JSON.stringify(user));
  notifyListeners();
}

export function saveUserProfile(user: UserProfile): void {
  if (isDemoModeActive()) return;

  const currentUid = auth.currentUser?.uid;
  const targetId = currentUid || user.id;
  const userKey = `${STORAGE_KEYS.USER_PREFIX}${targetId}`;

  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  localStorage.setItem(userKey, JSON.stringify(user));

  // Sync to Firestore if authenticated
  if (auth.currentUser && auth.currentUser.uid === user.id) {
    const path = `users/${user.id}`;
    const payload = {
      id: user.id,
      displayName: (user.displayName || auth.currentUser.displayName || "").slice(0, 100),
      email: (user.email || auth.currentUser.email || "").slice(0, 150),
      createdAt: user.createdAt || new Date().toISOString(),
      consentAiProcessing: Boolean(user.consentAiProcessing),
      emailNotifications: Boolean(user.emailNotifications),
      expiryAlertThresholdDays: Number(user.expiryAlertThresholdDays) || 30,
    };
    setDoc(doc(db, "users", user.id), payload, { merge: true }).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  notifyListeners();
}

export async function saveUserProfileAsync(user: UserProfile): Promise<void> {
  if (isDemoModeActive()) {
    throw new Error("Cannot save account preferences while Demo Mode is active. Please exit Demo Mode to change personal settings.");
  }

  const currentUid = auth.currentUser?.uid;
  const targetId = currentUid || user.id;
  const userKey = `${STORAGE_KEYS.USER_PREFIX}${targetId}`;

  // Persist locally first
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  localStorage.setItem(userKey, JSON.stringify(user));

  // Sync to Firestore if authenticated
  if (auth.currentUser && auth.currentUser.uid === user.id) {
    const path = `users/${user.id}`;
    const payload = {
      id: user.id,
      displayName: (user.displayName || auth.currentUser.displayName || "").slice(0, 100),
      email: (user.email || auth.currentUser.email || "").slice(0, 150),
      createdAt: user.createdAt || new Date().toISOString(),
      consentAiProcessing: Boolean(user.consentAiProcessing),
      emailNotifications: Boolean(user.emailNotifications),
      expiryAlertThresholdDays: Number(user.expiryAlertThresholdDays) || 30,
    };
    try {
      await setDoc(doc(db, "users", user.id), payload, { merge: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }

  notifyListeners();
}

// Helper to get active user ID
export function getActiveUserId(): string {
  if (auth.currentUser && !isDemoModeActive()) {
    return auth.currentUser.uid;
  }
  return getUserProfile().id;
}

// Key helper
function getKey(prefix: string): string {
  if (isDemoModeActive()) {
    switch (prefix) {
      case STORAGE_KEYS.PRODUCTS_PREFIX:
        return STORAGE_KEYS.DEMO_PRODUCTS;
      case STORAGE_KEYS.WARRANTIES_PREFIX:
        return STORAGE_KEYS.DEMO_WARRANTIES;
      case STORAGE_KEYS.CLAIMS_PREFIX:
        return STORAGE_KEYS.DEMO_CLAIMS;
      case STORAGE_KEYS.DOCUMENTS_PREFIX:
        return STORAGE_KEYS.DEMO_DOCUMENTS;
      case STORAGE_KEYS.SERVICES_PREFIX:
        return STORAGE_KEYS.DEMO_SERVICES;
      case STORAGE_KEYS.NOTIFICATIONS_PREFIX:
        return STORAGE_KEYS.DEMO_NOTIFICATIONS;
      default:
        return `${prefix}demo`;
    }
  }
  const userId = getActiveUserId();
  return `${prefix}${userId}`;
}

// ==========================================
// DYNAMIC WARRANTY STATUS CALCULATION
// ==========================================
function parseCalendarUtcMs(dateStr?: string | null): number | null {
  if (!dateStr || !dateStr.trim()) return null;
  const trimmed = dateStr.trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    const ms = Date.UTC(year, month - 1, day);
    const check = new Date(ms);
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return ms;
    }
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

function deriveExpiryFromStartAndDuration(startDate?: string, durationMonths?: number): string | null {
  if (!startDate || !startDate.trim() || !durationMonths || durationMonths <= 0) return null;
  const derived = deriveWarrantyExpiryDate(startDate, durationMonths);
  return derived || null;
}

export function computeProductStatus(
  product: ProductItem,
  customWarranties?: WarrantyRecord[],
  customThresholdDays?: number
): ProductItem {
  const allWarranties = customWarranties || getWarranties();
  const warranty = allWarranties.find(
    (w) =>
      (product.warrantyId && w.id === product.warrantyId) ||
      w.productId === product.id
  );

  if (!warranty) {
    return { ...product, status: "unknown" };
  }

  const effectiveEndDate =
    (warranty.endDate && warranty.endDate.trim()) ||
    deriveExpiryFromStartAndDuration(warranty.startDate, warranty.durationMonths);

  if (!effectiveEndDate) {
    return { ...product, status: "unknown" };
  }

  const endUtc = parseCalendarUtcMs(effectiveEndDate);
  if (endUtc === null) {
    return { ...product, status: "unknown" };
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const thresholdDays =
    typeof customThresholdDays === "number" && customThresholdDays > 0
      ? customThresholdDays
      : getUserProfile().expiryAlertThresholdDays || 30;

  const startUtc = parseCalendarUtcMs(warranty.startDate);
  if (startUtc !== null && startUtc > todayUtc) {
    return { ...product, status: "pending_verification" };
  }

  const diffDays = Math.round((endUtc - todayUtc) / (1000 * 60 * 60 * 24));
  let status: WarrantyStatus = "active";
  if (diffDays < 0) {
    status = "expired";
  } else if (diffDays <= thresholdDays) {
    status = "expiring_soon";
  }

  return { ...product, status };
}

// ==========================================
// PRODUCTS
// ==========================================
export function getProducts(): ProductItem[] {
  const key = getKey(STORAGE_KEYS.PRODUCTS_PREFIX);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed: ProductItem[] = JSON.parse(raw);
      const warranties = getWarranties();
      return parsed.map((p) => computeProductStatus(p, warranties));
    }
  } catch (e) {
    console.warn("Products read error:", e);
  }

  if (isDemoModeActive()) {
    seedDemoDataIfEmpty();
    const demoRaw = localStorage.getItem(STORAGE_KEYS.DEMO_PRODUCTS);
    if (demoRaw) {
      const parsed: ProductItem[] = JSON.parse(demoRaw);
      const warranties = getWarranties();
      return parsed.map((p) => computeProductStatus(p, warranties));
    }
  }

  return [];
}

function normalizeProductForSave(product: ProductItem): ProductItem {
  const currentUserId = getActiveUserId();
  return stripUndefinedFields({
    ...product,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
    name: (product.name || "Untitled Product").trim().slice(0, 200),
    brand: (product.brand || "").trim().slice(0, 100),
    documentIds: Array.from(new Set((product.documentIds || []).filter(Boolean))),
    updatedAt: new Date().toISOString(),
  });
}

function normalizeWarrantyForSave(warranty: WarrantyRecord): WarrantyRecord {
  const currentUserId = getActiveUserId();
  return stripUndefinedFields({
    ...warranty,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
    provider: (warranty.provider || "").trim().slice(0, 150),
    updatedAt: new Date().toISOString(),
  });
}

function normalizeClaimForSave(claim: ClaimRecord): ClaimRecord {
  const currentUserId = getActiveUserId();
  return stripUndefinedFields({
    ...claim,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
    title: (claim.title || "Warranty Claim Assessment").trim().slice(0, 250),
    updatedAt: new Date().toISOString(),
  });
}

function normalizeDocumentForSave(docData: UploadedDocument): UploadedDocument {
  const currentUserId = getActiveUserId();
  const base: UploadedDocument = {
    ...docData,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
    fileName: (docData.fileName || "document").trim().slice(0, 255),
    fileDataUrl: isDemoModeActive() ? (docData.fileDataUrl || "") : "",
  };
  delete base.downloadUrl;
  return stripUndefinedFields(base);
}

function normalizeServiceForSave(record: ServiceRecord): ServiceRecord {
  const currentUserId = getActiveUserId();
  return stripUndefinedFields({
    ...record,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
  });
}

function saveProductLocally(guaranteedProduct: ProductItem): void {
  upsertLocalRecord(getKey(STORAGE_KEYS.PRODUCTS_PREFIX), getProducts(), guaranteedProduct);
}

export function saveProduct(product: ProductItem): void {
  const guaranteedProduct = normalizeProductForSave(product);
  saveProductLocally(guaranteedProduct);

  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === guaranteedProduct.userId) {
    const path = `users/${guaranteedProduct.userId}/products/${guaranteedProduct.id}`;
    setDoc(doc(db, "users", guaranteedProduct.userId, "products", guaranteedProduct.id), guaranteedProduct).catch(
      (err) => {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    );
  }

  notifyListeners();
}

function removeProductLocally(
  productId: string,
  options?: { warrantyIds?: string[]; removeDocuments?: boolean }
): void {
  removeLocalRecord(getKey(STORAGE_KEYS.PRODUCTS_PREFIX), getProducts(), productId);

  const extraWarrantyIds = new Set(options?.warrantyIds || []);
  localStorage.setItem(
    getKey(STORAGE_KEYS.WARRANTIES_PREFIX),
    JSON.stringify(
      getWarranties().filter(
        (w) => w.productId !== productId && !extraWarrantyIds.has(w.id)
      )
    )
  );

  // Claim History and Service History are always preserved as historical records.
  // Uploaded documents are preserved by default unless the user explicitly opts to remove them.
  if (options?.removeDocuments) {
    localStorage.setItem(
      getKey(STORAGE_KEYS.DOCUMENTS_PREFIX),
      JSON.stringify(getDocuments().filter((d) => d.productId !== productId))
    );
  }
}

export function deleteProduct(productId: string): void {
  const currentUserId = getActiveUserId();
  removeProductLocally(productId);

  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${currentUserId}/products/${productId}`;
    deleteDoc(doc(db, "users", currentUserId, "products", productId)).catch((err) => {
      handleFirestoreError(err, OperationType.DELETE, path);
    });
  }

  notifyListeners();
}

// ==========================================
// WARRANTIES
// ==========================================
export function getWarranties(): WarrantyRecord[] {
  const key = getKey(STORAGE_KEYS.WARRANTIES_PREFIX);
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Warranties read error:", e);
  }

  if (isDemoModeActive()) {
    seedDemoDataIfEmpty();
    const demoRaw = localStorage.getItem(STORAGE_KEYS.DEMO_WARRANTIES);
    if (demoRaw) return JSON.parse(demoRaw);
  }

  return [];
}

export function getWarrantyForProduct(productId: string): WarrantyRecord | undefined {
  const warranties = getWarranties();
  return warranties.find((w) => w.productId === productId);
}

export function saveWarranty(warranty: WarrantyRecord): void {
  const guaranteedWarranty = normalizeWarrantyForSave(warranty);
  upsertLocalRecord(getKey(STORAGE_KEYS.WARRANTIES_PREFIX), getWarranties(), guaranteedWarranty);

  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === guaranteedWarranty.userId) {
    const path = `users/${guaranteedWarranty.userId}/warranties/${guaranteedWarranty.id}`;
    setDoc(doc(db, "users", guaranteedWarranty.userId, "warranties", guaranteedWarranty.id), guaranteedWarranty).catch(
      (err) => {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    );
  }

  notifyListeners();
}

// ==========================================
// CLAIMS
// ==========================================
export function getClaims(): ClaimRecord[] {
  const key = getKey(STORAGE_KEYS.CLAIMS_PREFIX);
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Claims read error:", e);
  }

  if (isDemoModeActive()) {
    if (localStorage.getItem(STORAGE_KEYS.DEMO_CLAIMS_CLEARED) === "true") {
      return [];
    }
    seedDemoDataIfEmpty();
    const demoRaw = localStorage.getItem(STORAGE_KEYS.DEMO_CLAIMS);
    if (demoRaw) return JSON.parse(demoRaw);
  }

  return [];
}

function buildClaimNotification(guaranteedClaim: ClaimRecord): NotificationRecord {
  const notifUserId = isDemoModeActive()
    ? "usr_demo_presentation"
    : auth.currentUser?.uid || guaranteedClaim.userId || getActiveUserId();
  return {
    id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: notifUserId,
    claimId: guaranteedClaim.id,
    productId: guaranteedClaim.productId,
    type: "claim_update",
    title: `Claim Analysis Updated: ${guaranteedClaim.title.slice(0, 30)}...`,
    message: `Assessment status: ${guaranteedClaim.status.replace("_", " ").toUpperCase()}. Formal letter ready.`,
    date: new Date().toISOString(),
    read: false,
    priority: "high",
    linkTarget: "claim-history",
  };
}

function triggerClaimNotification(guaranteedClaim: ClaimRecord): void {
  addNotification(buildClaimNotification(guaranteedClaim));
}

export function saveClaim(claim: ClaimRecord): void {
  const guaranteedClaim = normalizeClaimForSave(claim);
  if (isDemoModeActive()) {
    localStorage.removeItem(STORAGE_KEYS.DEMO_CLAIMS_CLEARED);
  }
  upsertLocalRecord(getKey(STORAGE_KEYS.CLAIMS_PREFIX), getClaims(), guaranteedClaim);

  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === guaranteedClaim.userId) {
    const path = `users/${guaranteedClaim.userId}/claims/${guaranteedClaim.id}`;
    setDoc(doc(db, "users", guaranteedClaim.userId, "claims", guaranteedClaim.id), guaranteedClaim).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  triggerClaimNotification(guaranteedClaim);
  notifyListeners();
}

export function deleteClaim(claimId: string): void {
  const currentUserId = getActiveUserId();
  const key = getKey(STORAGE_KEYS.CLAIMS_PREFIX);
  const claims = getClaims().filter((c) => c.id !== claimId);
  localStorage.setItem(key, JSON.stringify(claims));

  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${currentUserId}/claims/${claimId}`;
    deleteDoc(doc(db, "users", currentUserId, "claims", claimId)).catch((err) => {
      handleFirestoreError(err, OperationType.DELETE, path);
    });
  }

  notifyListeners();
}

// ==========================================
// DOCUMENTS
// ==========================================
export function getDocuments(): UploadedDocument[] {
  const key = getKey(STORAGE_KEYS.DOCUMENTS_PREFIX);
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Documents read error:", e);
  }

  if (isDemoModeActive()) {
    seedDemoDataIfEmpty();
    const demoRaw = localStorage.getItem(STORAGE_KEYS.DEMO_DOCUMENTS);
    if (demoRaw) return JSON.parse(demoRaw);
  }

  return [];
}

export function saveDocument(docData: UploadedDocument): void {
  const guaranteedDoc = normalizeDocumentForSave(docData);
  upsertLocalRecord(getKey(STORAGE_KEYS.DOCUMENTS_PREFIX), getDocuments(), guaranteedDoc);

  // If linked to a product, also update product documentIds
  if (guaranteedDoc.productId) {
    const products = getProducts();
    const product = products.find((p) => p.id === guaranteedDoc.productId);
    if (product && !product.documentIds.includes(guaranteedDoc.id)) {
      const updatedProd: ProductItem = {
        ...product,
        documentIds: [...product.documentIds, guaranteedDoc.id],
      };
      saveProduct(updatedProd);
    }
  }

  // Firestore sync (exclude large base64 fileDataUrl from Firestore to adhere to 1MB doc limits)
  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === guaranteedDoc.userId) {
    const firestoreDocPayload = stripUndefinedFields({
      ...guaranteedDoc,
      fileDataUrl: "",
    });
    const path = `users/${guaranteedDoc.userId}/documents/${guaranteedDoc.id}`;
    setDoc(doc(db, "users", guaranteedDoc.userId, "documents", guaranteedDoc.id), firestoreDocPayload).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  notifyListeners();
}

export function deleteDocument(docId: string): void {
  const currentUserId = getActiveUserId();
  removeLocalRecord(getKey(STORAGE_KEYS.DOCUMENTS_PREFIX), getDocuments(), docId);

  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${currentUserId}/documents/${docId}`;
    deleteDoc(doc(db, "users", currentUserId, "documents", docId)).catch((err) => {
      handleFirestoreError(err, OperationType.DELETE, path);
    });
  }

  notifyListeners();
}

// ==========================================
// SERVICE HISTORY
// ==========================================
export function getServiceHistory(): ServiceRecord[] {
  const key = getKey(STORAGE_KEYS.SERVICES_PREFIX);
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Service history read error:", e);
  }

  if (isDemoModeActive()) {
    seedDemoDataIfEmpty();
    const demoRaw = localStorage.getItem(STORAGE_KEYS.DEMO_SERVICES);
    if (demoRaw) return JSON.parse(demoRaw);
  }

  return [];
}

export function saveServiceRecord(record: ServiceRecord): void {
  const guaranteedRecord = normalizeServiceForSave(record);
  upsertLocalRecord(getKey(STORAGE_KEYS.SERVICES_PREFIX), getServiceHistory(), guaranteedRecord);

  // Sync to Firestore
  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === guaranteedRecord.userId) {
    const path = `users/${guaranteedRecord.userId}/services/${guaranteedRecord.id}`;
    setDoc(doc(db, "users", guaranteedRecord.userId, "services", guaranteedRecord.id), guaranteedRecord).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  notifyListeners();
}

// ==========================================
// NOTIFICATIONS
// ==========================================
function sortNotificationsNewestFirst(items: NotificationRecord[]): NotificationRecord[] {
  return [...items].sort((a, b) => {
    const tA = new Date(a.date || 0).getTime() || 0;
    const tB = new Date(b.date || 0).getTime() || 0;
    return tB - tA;
  });
}

export function getNotifications(): NotificationRecord[] {
  const key = getKey(STORAGE_KEYS.NOTIFICATIONS_PREFIX);
  try {
    const raw = localStorage.getItem(key);
    if (raw) return sortNotificationsNewestFirst(JSON.parse(raw));
  } catch (e) {
    console.warn("Notifications read error:", e);
  }

  if (isDemoModeActive()) {
    seedDemoDataIfEmpty();
    const demoRaw = localStorage.getItem(STORAGE_KEYS.DEMO_NOTIFICATIONS);
    if (demoRaw) return sortNotificationsNewestFirst(JSON.parse(demoRaw));
  }

  return [];
}

export function addNotification(notif: NotificationRecord): void {
  const activeUid = isDemoModeActive()
    ? "usr_demo_presentation"
    : auth.currentUser?.uid || notif.userId || getActiveUserId();
  const cleanNotif = stripUndefinedFields({ ...notif, userId: activeUid });
  const key = getKey(STORAGE_KEYS.NOTIFICATIONS_PREFIX);
  const notifications = getNotifications().filter((n) => n.id !== cleanNotif.id);
  notifications.unshift(cleanNotif);
  localStorage.setItem(key, JSON.stringify(notifications));

  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === cleanNotif.userId) {
    const path = `users/${cleanNotif.userId}/notifications/${cleanNotif.id}`;
    setDoc(doc(db, "users", cleanNotif.userId, "notifications", cleanNotif.id), cleanNotif).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  notifyListeners();
}

export async function addNotificationAsync(notif: NotificationRecord): Promise<void> {
  const activeUid = isDemoModeActive()
    ? "usr_demo_presentation"
    : auth.currentUser?.uid || notif.userId || getActiveUserId();
  const cleanNotif = stripUndefinedFields({ ...notif, userId: activeUid });
  if (!isDemoModeActive()) {
    if (!auth.currentUser) {
      throw new Error("Authentication required. Please sign in with Google to save notifications.");
    }
    const uid = auth.currentUser.uid;
    const path = `users/${uid}/notifications/${cleanNotif.id}`;
    try {
      await setDoc(doc(db, "users", uid, "notifications", cleanNotif.id), cleanNotif);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
  const key = getKey(STORAGE_KEYS.NOTIFICATIONS_PREFIX);
  const notifications = getNotifications().filter((n) => n.id !== cleanNotif.id);
  notifications.unshift(cleanNotif);
  localStorage.setItem(key, JSON.stringify(sortNotificationsNewestFirst(notifications)));
  notifyListeners();
}

export async function markNotificationAsReadAsync(notifId: string): Promise<void> {
  if (!notifId) return;
  const key = getKey(STORAGE_KEYS.NOTIFICATIONS_PREFIX);
  const current = getNotifications();

  if (isDemoModeActive()) {
    const updated = current.map((n) => (n.id === notifId ? { ...n, read: true } : n));
    localStorage.setItem(STORAGE_KEYS.DEMO_NOTIFICATIONS, JSON.stringify(updated));
    notifyListeners();
    return;
  }

  if (!auth.currentUser) {
    throw new Error("Authentication required. Please sign in with Google to update alert status.");
  }

  const uid = auth.currentUser.uid;
  const target = current.find((n) => n.id === notifId);
  const payload: NotificationRecord = stripUndefinedFields({
    ...(target || {
      id: notifId,
      type: "system" as const,
      title: "Notification",
      message: "",
      date: new Date().toISOString(),
      priority: "normal" as const,
    }),
    id: notifId,
    userId: uid,
    read: true,
  });

  const path = `users/${uid}/notifications/${notifId}`;
  try {
    await setDoc(doc(db, "users", uid, "notifications", notifId), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  const updated = current.map((n) =>
    n.id === notifId ? { ...n, userId: uid, read: true } : n
  );
  localStorage.setItem(key, JSON.stringify(sortNotificationsNewestFirst(updated)));
  notifyListeners();
}

export function markNotificationAsRead(notifId: string): void {
  void markNotificationAsReadAsync(notifId).catch((err) => {
    console.warn("Notification mark-read failed:", err);
  });
}

export async function markAllNotificationsAsReadAsync(): Promise<number> {
  const localCurrent = getNotifications();

  if (isDemoModeActive()) {
    const unreadCount = localCurrent.filter((n) => !n.read).length;
    const updated = localCurrent.map((n) => ({
      ...n,
      userId: n.userId || "usr_demo_presentation",
      read: true,
    }));
    localStorage.setItem(STORAGE_KEYS.DEMO_NOTIFICATIONS, JSON.stringify(updated));
    notifyListeners();
    return unreadCount;
  }

  if (!auth.currentUser) {
    throw new Error("Authentication required. Please sign in with Google to mark alerts as read.");
  }

  const uid = auth.currentUser.uid;
  const key = `${STORAGE_KEYS.NOTIFICATIONS_PREFIX}${uid}`;
  const mergedById = new Map<string, NotificationRecord>();

  try {
    const snap = await getDocs(collection(db, "users", uid, "notifications"));
    snap.forEach((docSnap) => {
      const data = docSnap.data() as NotificationRecord;
      mergedById.set(docSnap.id, { ...data, id: data.id || docSnap.id });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/notifications`);
  }

  for (const localItem of localCurrent) {
    if (localItem?.id && !mergedById.has(localItem.id)) {
      mergedById.set(localItem.id, localItem);
    }
  }

  const allNotifications = Array.from(mergedById.values());
  const toPersist = allNotifications.filter((n) => !n.read || n.userId !== uid);
  const unreadUpdatedCount = allNotifications.filter((n) => !n.read).length;

  await Promise.all(
    toPersist.map(async (item) => {
      const cleanPayload = stripUndefinedFields({
        ...item,
        id: item.id,
        userId: uid,
        read: true,
      });
      const path = `users/${uid}/notifications/${item.id}`;
      try {
        await setDoc(doc(db, "users", uid, "notifications", item.id), cleanPayload, { merge: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    })
  );

  const nextList = sortNotificationsNewestFirst(
    allNotifications.map((n) => ({ ...n, userId: uid, read: true }))
  );
  localStorage.setItem(key, JSON.stringify(nextList));
  notifyListeners();
  return unreadUpdatedCount;
}

export function markAllNotificationsAsRead(): void {
  void markAllNotificationsAsReadAsync().catch((err) => {
    console.warn("Mark all notifications as read failed:", err);
  });
}

// Check duplicate product
export function isDuplicateProduct(
  serialNumber: string,
  brand?: string,
  excludeProductId?: string
): { isDuplicate: boolean; existingProduct?: ProductItem } {
  if (!serialNumber || !serialNumber.trim()) {
    return { isDuplicate: false };
  }
  const cleanSerial = serialNumber.trim().toLowerCase();
  if (
    cleanSerial === "pending-serial" ||
    cleanSerial === "pending-verification" ||
    cleanSerial === "n/a" ||
    cleanSerial === "none"
  ) {
    return { isDuplicate: false };
  }
  const cleanBrand = brand?.trim().toLowerCase();

  const products = getProducts();
  const existing = products.find((p) => {
    if (excludeProductId && p.id === excludeProductId) return false;
    if (!p.serialNumber) return false;
    const pSerial = p.serialNumber.trim().toLowerCase();
    if (
      pSerial === "pending-serial" ||
      pSerial === "pending-verification" ||
      pSerial === "n/a" ||
      pSerial === "none"
    ) {
      return false;
    }
    const sameSerial = pSerial === cleanSerial;
    if (!sameSerial) return false;
    if (cleanBrand && p.brand) {
      return p.brand.trim().toLowerCase() === cleanBrand;
    }
    return true;
  });

  return {
    isDuplicate: !!existing,
    existingProduct: existing,
  };
}

// ==========================================
// DEMO SEEDING WITH REALISTIC DATES
// ==========================================
function seedDemoDataIfEmpty(): void {
  if (localStorage.getItem(STORAGE_KEYS.DEMO_PRODUCTS)) {
    return;
  }

  const now = new Date();
  const formatYMD = (d: Date) => d.toISOString().split("T")[0];

  const macbookStart = new Date(now);
  macbookStart.setMonth(now.getMonth() - 4);
  const macbookEnd = new Date(now);
  macbookEnd.setMonth(now.getMonth() + 8);

  const sonyStart = new Date(now);
  sonyStart.setMonth(now.getMonth() - 23);
  const sonyEnd = new Date(now);
  sonyEnd.setDate(now.getDate() + 22);

  const brevilleStart = new Date(now);
  brevilleStart.setMonth(now.getMonth() - 18);
  const brevilleEnd = new Date(now);
  brevilleEnd.setMonth(now.getMonth() - 6);

  const demoProducts: ProductItem[] = [
    {
      id: "prod_macbook_m3",
      userId: "usr_demo_presentation",
      name: "MacBook Pro 16-inch M3 Max",
      brand: "Apple",
      model: "A2991 - Space Black",
      serialNumber: "C02G90PLMD6T",
      category: "Laptops & Computers",
      purchaseDate: formatYMD(macbookStart),
      retailer: "Apple Store Online",
      purchasePrice: 2499.0,
      currency: "USD",
      invoiceNumber: "APL-US-482019",
      createdAt: macbookStart.toISOString(),
      updatedAt: now.toISOString(),
      status: "active",
      warrantyId: "warr_apple_01",
      documentIds: ["doc_apple_invoice_01"],
    },
    {
      id: "prod_sony_oled_65",
      userId: "usr_demo_presentation",
      name: 'Bravia XR 65" OLED 4K Smart TV',
      brand: "Sony",
      model: "XR-65A80L",
      serialNumber: "SN-701928401",
      category: "Televisions & Home Theater",
      purchaseDate: formatYMD(sonyStart),
      retailer: "Best Buy Electronics",
      purchasePrice: 1899.99,
      currency: "USD",
      invoiceNumber: "BBY-2024-998142",
      createdAt: sonyStart.toISOString(),
      updatedAt: now.toISOString(),
      status: "expiring_soon",
      warrantyId: "warr_sony_01",
      documentIds: ["doc_sony_invoice_01"],
    },
    {
      id: "prod_breville_touch",
      userId: "usr_demo_presentation",
      name: "Barista Touch Espresso Machine",
      brand: "Breville",
      model: "BES880BSS",
      serialNumber: "BRV-99482019",
      category: "Kitchen Appliances",
      purchaseDate: formatYMD(brevilleStart),
      retailer: "Williams Sonoma",
      purchasePrice: 999.95,
      currency: "USD",
      invoiceNumber: "WS-2023-77401",
      createdAt: brevilleStart.toISOString(),
      updatedAt: now.toISOString(),
      status: "expired",
      warrantyId: "warr_breville_01",
      documentIds: ["doc_breville_receipt_01"],
    },
    {
      id: "prod_dyson_v15",
      userId: "usr_demo_presentation",
      name: "V15 Detect Absolute Cordless Vacuum",
      brand: "Dyson",
      model: "V15 Absolute Detect",
      serialNumber: "SN-V15-8829104",
      category: "Home Appliances",
      purchaseDate: formatYMD(new Date(now.getTime() - 14 * 86400000)),
      retailer: "Target Superstore",
      purchasePrice: 649.99,
      currency: "USD",
      invoiceNumber: "TGT-88129481",
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      status: "pending_verification",
      warrantyId: "warr_dyson_01",
      documentIds: ["doc_dyson_receipt_01"],
    },
  ];

  const demoWarranties: WarrantyRecord[] = [
    {
      id: "warr_apple_01",
      productId: "prod_macbook_m3",
      userId: "usr_demo_presentation",
      provider: "Apple Inc.",
      warrantyType: "manufacturer",
      durationMonths: 12,
      startDate: formatYMD(macbookStart),
      endDate: formatYMD(macbookEnd),
      partsCoverage: "All internal hardware including M3 SoC, logic board, Liquid Retina XDR screen, and keyboard",
      labourCoverage: "Genius Bar appointments and Apple Authorized Service Providers worldwide",
      specialCoverage: "Battery covered if retention degrades below 80% during first 12 months",
      exclusions: [
        "Liquid contact indicator (LCI) triggered",
        "Cosmetic damage including scratches, dents, and broken port plastic",
        "Damage caused by unauthorized third-party modifications",
      ],
      conditions: [
        "Turn off Find My and Activation Lock before depot shipment",
        "Back up all personal data before handing over machine",
      ],
      claimProcedure: "Book reservation at getsupport.apple.com or walk into any Apple Retail Store",
      requiredDocuments: ["Hardware serial number check", "Original purchase invoice"],
      serviceContacts: {
        phone: "1-800-275-2273",
        email: "support@apple.com",
        portalUrl: "https://checkcoverage.apple.com",
      },
      policyTermsExcerpt:
        "Apple One (1) Year Limited Warranty is a voluntary manufacturer warranty providing rights separate to statutory consumer protection laws.",
      createdAt: macbookStart.toISOString(),
      updatedAt: now.toISOString(),
    },
    {
      id: "warr_sony_01",
      productId: "prod_sony_oled_65",
      userId: "usr_demo_presentation",
      provider: "Sony Electronics Inc.",
      warrantyType: "manufacturer",
      durationMonths: 24,
      startDate: formatYMD(sonyStart),
      endDate: formatYMD(sonyEnd),
      partsCoverage: "All internal boards, OLED panel (manufacturing defects), and power supply",
      labourCoverage: 'In-home authorized technician service for screens 55" and above',
      specialCoverage: "Pixel anomaly policy: 0 dead bright pixels in central quadrant",
      exclusions: [
        "Image retention / permanent panel burn-in caused by static displays or video games",
        "Physical screen cracks, punctures, or panel drops",
        "Damage caused by lightning strikes or ungrounded wall sockets",
      ],
      conditions: [
        "Must retain original dated sales invoice from authorized retailer",
        "Serial number sticker on back chassis must remain untampered",
      ],
      claimProcedure: "Call Sony VIP Home Service at 1-800-222-7669 or file online at support.sony.com",
      requiredDocuments: [
        "Original retailer receipt",
        "Photo of complete screen displaying issue",
        "Photo of serial number label",
      ],
      serviceContacts: {
        phone: "1-800-222-7669",
        email: "support@sony.com",
        portalUrl: "https://support.sony.com/warranty",
        address: "16535 Via Esprillo, San Diego, CA 92127",
      },
      policyTermsExcerpt:
        "Sony warrants this product against defects in material or workmanship for the time period set forth above.",
      createdAt: sonyStart.toISOString(),
      updatedAt: now.toISOString(),
    },
  ];

  localStorage.setItem(STORAGE_KEYS.DEMO_PRODUCTS, JSON.stringify(demoProducts));
  localStorage.setItem(STORAGE_KEYS.DEMO_WARRANTIES, JSON.stringify(demoWarranties));
  if (
    localStorage.getItem(STORAGE_KEYS.DEMO_CLAIMS_CLEARED) !== "true" &&
    localStorage.getItem(STORAGE_KEYS.DEMO_CLAIMS) === null
  ) {
    localStorage.setItem(STORAGE_KEYS.DEMO_CLAIMS, JSON.stringify(sampleClaims));
  }
  localStorage.setItem(STORAGE_KEYS.DEMO_DOCUMENTS, JSON.stringify(sampleDocuments));
  localStorage.setItem(STORAGE_KEYS.DEMO_SERVICES, JSON.stringify(sampleServiceHistory));
  if (localStorage.getItem(STORAGE_KEYS.DEMO_NOTIFICATIONS) === null) {
    localStorage.setItem(STORAGE_KEYS.DEMO_NOTIFICATIONS, JSON.stringify(sampleNotifications));
  }
}

// Reset Demo Data
export function resetToDemoData(): void {
  localStorage.removeItem(STORAGE_KEYS.DEMO_PRODUCTS);
  localStorage.removeItem(STORAGE_KEYS.DEMO_WARRANTIES);
  localStorage.removeItem(STORAGE_KEYS.DEMO_CLAIMS);
  localStorage.removeItem(STORAGE_KEYS.DEMO_CLAIMS_CLEARED);
  localStorage.removeItem(STORAGE_KEYS.DEMO_DOCUMENTS);
  localStorage.removeItem(STORAGE_KEYS.DEMO_SERVICES);
  localStorage.removeItem(STORAGE_KEYS.DEMO_NOTIFICATIONS);
  seedDemoDataIfEmpty();
  notifyListeners();
}

// Wipe Real User Data
export function wipeAllUserData(): void {
  if (isDemoModeActive()) {
    resetToDemoData();
    return;
  }
  const userId = getActiveUserId();
  localStorage.removeItem(`${STORAGE_KEYS.PRODUCTS_PREFIX}${userId}`);
  localStorage.removeItem(`${STORAGE_KEYS.WARRANTIES_PREFIX}${userId}`);
  localStorage.removeItem(`${STORAGE_KEYS.CLAIMS_PREFIX}${userId}`);
  localStorage.removeItem(`${STORAGE_KEYS.DOCUMENTS_PREFIX}${userId}`);
  localStorage.removeItem(`${STORAGE_KEYS.SERVICES_PREFIX}${userId}`);
  localStorage.removeItem(`${STORAGE_KEYS.NOTIFICATIONS_PREFIX}${userId}`);
  notifyListeners();
}

// Export All Data as JSON
export function exportAllDataJson(): string {
  const exportPayload = {
    exportedAt: new Date().toISOString(),
    version: "2.0",
    isDemoMode: isDemoModeActive(),
    user: getUserProfile(),
    products: getProducts(),
    warranties: getWarranties(),
    claims: getClaims(),
    documents: getDocuments(),
    serviceHistory: getServiceHistory(),
    notifications: getNotifications(),
  };
  return JSON.stringify(exportPayload, null, 2);
}

// ==========================================
// REAL-TIME CLOUD FIRESTORE SYNCHRONIZATION
// ==========================================
let activeUnsubscribers: Unsubscribe[] = [];

function logSnapshotError(operationType: OperationType, error: unknown): void {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code || "unknown")
    : "unknown";
  console.error("WarrantyWise cloud sync error.", { operationType, code });
}

export async function refreshProductsFromCloud(): Promise<ProductItem[]> {
  if (isDemoModeActive() || !auth.currentUser) {
    return getProducts();
  }
  const uid = auth.currentUser.uid;
  isSyncingProducts = true;
  productsSyncError = null;
  notifyListeners();

  try {
    const snap = await getDocs(collection(db, "users", uid, "products"));
    const cloudProducts: ProductItem[] = [];
    snap.forEach((d) => cloudProducts.push(d.data() as ProductItem));
    const sorted = sortNewestFirst(cloudProducts);
    localStorage.setItem(`${STORAGE_KEYS.PRODUCTS_PREFIX}${uid}`, JSON.stringify(sorted));
    isSyncingProducts = false;
    productsSyncError = null;
    notifyListeners();
    return getProducts();
  } catch (err) {
    isSyncingProducts = false;
    productsSyncError = "Unable to load registered products from your cloud account.";
    logSnapshotError(OperationType.GET, err);
    notifyListeners();
    throw err;
  }
}

export function initializeFirestoreSync(_explicitUid?: string | null): void {
  // Test Firestore Connection on boot as mandated
  testConnection().then((connected) => {
    if (connected) {
      console.info("Firestore endpoint reached. Individual user operations are verified by their own reads and writes.");
    }
  });

  let loadedProductsUid = "";
  let loadedWarrantiesUid = "";
  let loadedNotifsUid = "";
  const maybeReconcileLoadedSnapshotAlerts = (uid: string) => {
    if (
      loadedProductsUid === uid &&
      loadedWarrantiesUid === uid &&
      loadedNotifsUid === uid &&
      !isDemoModeActive()
    ) {
      void syncWarrantyExpiryAlertsAsync().catch((err) => {
        console.warn("Expiry alert reconciliation deferred:", err);
      });
    }
  };

  onAuthStateChanged(auth, (firebaseUser) => {
    // Unsubscribe any previous active listeners
    activeUnsubscribers.forEach((unsub) => unsub());
    activeUnsubscribers = [];
    loadedProductsUid = "";
    loadedWarrantiesUid = "";
    loadedNotifsUid = "";

    if (!firebaseUser) {
      isSyncingProducts = false;
      productsSyncError = null;
      notifyListeners();
      return;
    }

    const uid = firebaseUser.uid;
    isSyncingProducts = true;
    productsSyncError = null;
    notifyListeners();

    const userProductsCol = collection(db, "users", uid, "products");
    const userWarrantiesCol = collection(db, "users", uid, "warranties");
    const userClaimsCol = collection(db, "users", uid, "claims");
    const userDocsCol = collection(db, "users", uid, "documents");
    const userServicesCol = collection(db, "users", uid, "services");
    const userNotifsCol = collection(db, "users", uid, "notifications");

    // 1. Products Real-time Listener
    const unsubProducts = onSnapshot(
      userProductsCol,
      (snapshot) => {
        const cloudProducts: ProductItem[] = [];
        snapshot.forEach((d) => cloudProducts.push(d.data() as ProductItem));
        const sorted = sortNewestFirst(cloudProducts);
        const key = `${STORAGE_KEYS.PRODUCTS_PREFIX}${uid}`;
        localStorage.setItem(key, JSON.stringify(sorted));
        isSyncingProducts = false;
        productsSyncError = null;
        loadedProductsUid = uid;
        notifyListeners();
        maybeReconcileLoadedSnapshotAlerts(uid);
      },
      (error) => {
        isSyncingProducts = false;
        productsSyncError = "Unable to retrieve registered products from your cloud account.";
        logSnapshotError(OperationType.GET, error);
        notifyListeners();
      }
    );
    activeUnsubscribers.push(unsubProducts);

    // 2. Warranties Real-time Listener
    const unsubWarranties = onSnapshot(
      userWarrantiesCol,
      (snapshot) => {
        const cloudWarranties: WarrantyRecord[] = [];
        snapshot.forEach((d) => cloudWarranties.push(d.data() as WarrantyRecord));
        const key = `${STORAGE_KEYS.WARRANTIES_PREFIX}${uid}`;
        localStorage.setItem(key, JSON.stringify(sortNewestFirst(cloudWarranties)));
        loadedWarrantiesUid = uid;
        notifyListeners();
        maybeReconcileLoadedSnapshotAlerts(uid);
      },
      (error) => {
        logSnapshotError(OperationType.GET, error);
      }
    );
    activeUnsubscribers.push(unsubWarranties);

    // 3. Claims Real-time Listener
    const unsubClaims = onSnapshot(
      userClaimsCol,
      (snapshot) => {
        const cloudClaims: ClaimRecord[] = [];
        snapshot.forEach((d) => cloudClaims.push(d.data() as ClaimRecord));
        const key = `${STORAGE_KEYS.CLAIMS_PREFIX}${uid}`;
        localStorage.setItem(key, JSON.stringify(sortNewestFirst(cloudClaims)));
        notifyListeners();
      },
      (error) => {
        logSnapshotError(OperationType.GET, error);
      }
    );
    activeUnsubscribers.push(unsubClaims);

    // 4. Documents Real-time Listener (Preserving preview dataUrl exclusion)
    const unsubDocs = onSnapshot(
      userDocsCol,
      (snapshot) => {
        const cloudDocs: UploadedDocument[] = [];
        snapshot.forEach((d) => cloudDocs.push(d.data() as UploadedDocument));
        const key = `${STORAGE_KEYS.DOCUMENTS_PREFIX}${uid}`;
        const safeCloudDocs = cloudDocs.map((cd) => {
          const clean = { ...cd, fileDataUrl: "" };
          delete clean.downloadUrl;
          return clean;
        });
        localStorage.setItem(key, JSON.stringify(safeCloudDocs));
        notifyListeners();
      },
      (error) => {
        logSnapshotError(OperationType.GET, error);
      }
    );
    activeUnsubscribers.push(unsubDocs);

    // 5. Services Real-time Listener
    const unsubServices = onSnapshot(
      userServicesCol,
      (snapshot) => {
        const cloudServices: ServiceRecord[] = [];
        snapshot.forEach((d) => cloudServices.push(d.data() as ServiceRecord));
        const key = `${STORAGE_KEYS.SERVICES_PREFIX}${uid}`;
        localStorage.setItem(key, JSON.stringify(cloudServices));
        notifyListeners();
      },
      (error) => {
        logSnapshotError(OperationType.GET, error);
      }
    );
    activeUnsubscribers.push(unsubServices);

    // 6. Notifications Real-time Listener
    const unsubNotifs = onSnapshot(
      userNotifsCol,
      (snapshot) => {
        const cloudNotifs: NotificationRecord[] = [];
        snapshot.forEach((d) => cloudNotifs.push(d.data() as NotificationRecord));
        const key = `${STORAGE_KEYS.NOTIFICATIONS_PREFIX}${uid}`;
        localStorage.setItem(key, JSON.stringify(sortNotificationsNewestFirst(cloudNotifs)));
        loadedNotifsUid = uid;
        notifyListeners();
        maybeReconcileLoadedSnapshotAlerts(uid);
      },
      (error) => {
        logSnapshotError(OperationType.GET, error);
      }
    );
    activeUnsubscribers.push(unsubNotifs);
  });
}

// Auto-boot sync
initializeFirestoreSync();

// ==========================================
// ASYNC FIRESTORE API HELPERS
// ==========================================
async function persistSubcollectionDoc(
  collectionName: string,
  docId: string,
  payload: Record<string, unknown>
): Promise<void> {
  if (isDemoModeActive()) return;
  if (!auth.currentUser) {
    throw new Error("Authentication required. Please sign in with Google to save your data.");
  }
  const uid = auth.currentUser.uid;
  const path = `users/${uid}/${collectionName}/${docId}`;
  try {
    await setDoc(doc(db, "users", uid, collectionName, docId), stripUndefinedFields(payload));
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function deleteSubcollectionDoc(collectionName: string, docId: string): Promise<void> {
  if (isDemoModeActive()) return;
  if (!auth.currentUser) {
    throw new Error("Authentication required. Please sign in with Google to delete your data.");
  }
  const uid = auth.currentUser.uid;
  const path = `users/${uid}/${collectionName}/${docId}`;
  try {
    await deleteDoc(doc(db, "users", uid, collectionName, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncWarrantyExpiryAlertsAsync(
  referenceDate: Date = new Date()
): Promise<{ upserts: number; deleted: number }> {
  const demo = isDemoModeActive();
  if (!demo && !auth.currentUser) {
    return { upserts: 0, deleted: 0 };
  }
  const uid = demo ? "usr_demo_presentation" : auth.currentUser!.uid;
  const products = getProducts();
  const warranties = getWarranties();
  const existingNotifications = getNotifications();

  const { nextNotifications, upserts, deletedIds } =
    reconcileWarrantyExpiryNotifications({
      userId: uid,
      products,
      warranties,
      existingNotifications,
      referenceDate,
    });

  if (upserts.length === 0 && deletedIds.length === 0) {
    return { upserts: 0, deleted: 0 };
  }

  if (!demo && auth.currentUser) {
    await Promise.all([
      ...deletedIds.map((id) => deleteSubcollectionDoc("notifications", id)),
      ...upserts.map((notif) =>
        persistSubcollectionDoc(
          "notifications",
          notif.id,
          notif as unknown as Record<string, unknown>
        )
      ),
    ]);
  }

  const key = demo
    ? STORAGE_KEYS.DEMO_NOTIFICATIONS
    : `${STORAGE_KEYS.NOTIFICATIONS_PREFIX}${uid}`;
  localStorage.setItem(key, JSON.stringify(nextNotifications));
  notifyListeners();
  return { upserts: upserts.length, deleted: deletedIds.length };
}

export async function saveProductAsync(product: ProductItem): Promise<void> {
  const guaranteedProduct = normalizeProductForSave(product);
  await persistSubcollectionDoc("products", guaranteedProduct.id, guaranteedProduct as unknown as Record<string, unknown>);
  saveProductLocally(guaranteedProduct);
  await syncWarrantyExpiryAlertsAsync().catch((err) => {
    console.warn("Warranty alert sync after product save failed:", err);
  });
  notifyListeners();
}

async function cleanupDuplicateWarrantiesForProduct(
  productId: string,
  keepWarrantyId: string
): Promise<void> {
  if (!productId) return;
  const duplicateWarrantyIds = getWarranties()
    .filter((w) => w.productId === productId && w.id !== keepWarrantyId)
    .map((w) => w.id);

  for (const staleId of duplicateWarrantyIds) {
    if (!isDemoModeActive() && auth.currentUser) {
      await deleteSubcollectionDoc("warranties", staleId);
    }
    removeLocalRecord(getKey(STORAGE_KEYS.WARRANTIES_PREFIX), getWarranties(), staleId);
  }
}

export async function saveProductWithWarrantyAsync(
  product: ProductItem,
  warranty: WarrantyRecord | null
): Promise<{ product: ProductItem; warranty: WarrantyRecord | null }> {
  if (!warranty) {
    const cleanProdInput: ProductItem = { ...product };
    delete cleanProdInput.warrantyId;
    const computed = computeProductStatus(cleanProdInput, []);
    await saveProductAsync(computed);
    return { product: getProducts().find((p) => p.id === computed.id) || computed, warranty: null };
  }

  const linkedWarranty: WarrantyRecord = normalizeWarrantyForSave({
    ...warranty,
    productId: product.id,
  });

  await saveWarrantyAsync(linkedWarranty);

  const productWithWarranty: ProductItem = computeProductStatus(
    {
      ...product,
      warrantyId: linkedWarranty.id,
    },
    [linkedWarranty]
  );

  await saveProductAsync(productWithWarranty);

  return {
    product: getProducts().find((p) => p.id === productWithWarranty.id) || productWithWarranty,
    warranty: getWarranties().find((w) => w.id === linkedWarranty.id) || linkedWarranty,
  };
}

export async function deleteProductAsync(
  productId: string,
  options?: { removeDocuments?: boolean }
): Promise<void> {
  if (!productId || !productId.trim()) {
    throw new Error("Invalid product identifier.");
  }

  const localProduct = getProducts().find((p) => p.id === productId);
  const warrantyIdSet = new Set<string>(
    getWarranties()
      .filter((w) => w.productId === productId || (localProduct?.warrantyId && w.id === localProduct.warrantyId))
      .map((w) => w.id)
  );

  if (!isDemoModeActive()) {
    if (!auth.currentUser) {
      throw new Error("Authentication required. Please sign in with Google to delete your product.");
    }
    const uid = auth.currentUser.uid;

    if (
      localProduct &&
      localProduct.userId &&
      localProduct.userId !== "usr_guest" &&
      localProduct.userId !== uid
    ) {
      throw new Error("Ownership verification failed: you can only delete products in your own account.");
    }

    // Confirm ownership against Firestore record if present
    try {
      const productSnap = await getDoc(doc(db, "users", uid, "products", productId));
      if (productSnap.exists()) {
        const cloudOwner = (productSnap.data() as Partial<ProductItem>).userId;
        if (cloudOwner && cloudOwner !== uid) {
          throw new Error("Ownership verification failed: you can only delete your own products.");
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("Ownership verification failed")) {
        throw err;
      }
      handleFirestoreError(err, OperationType.GET, `users/${uid}/products/${productId}`);
    }

    // Gather all cloud warranty documents linked to this product so none become orphaned
    try {
      const cloudWarrSnap = await getDocs(
        query(collection(db, "users", uid, "warranties"), where("productId", "==", productId))
      );
      cloudWarrSnap.forEach((d) => warrantyIdSet.add(d.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/warranties`);
    }

    // Delete linked warranty documents first, then delete the product document
    await Promise.all(
      Array.from(warrantyIdSet).map((wId) => deleteSubcollectionDoc("warranties", wId))
    );

    // Uploaded document files & metadata are preserved unless explicitly requested for removal
    if (options?.removeDocuments) {
      const docMap = new Map<string, UploadedDocument>();
      getDocuments()
        .filter((d) => d.productId === productId)
        .forEach((d) => docMap.set(d.id, d));

      try {
        const cloudDocsSnap = await getDocs(
          query(collection(db, "users", uid, "documents"), where("productId", "==", productId))
        );
        cloudDocsSnap.forEach((d) => docMap.set(d.id, d.data() as UploadedDocument));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `users/${uid}/documents`);
      }

      for (const docRecord of docMap.values()) {
        if (docRecord.storagePath) {
          await deleteDocumentFromStorage(docRecord.storagePath);
        }
        await deleteSubcollectionDoc("documents", docRecord.id);
      }
    }

    // Claim History and Service History are preserved by default (never deleted)
    await deleteSubcollectionDoc("products", productId);
  }

  removeProductLocally(productId, {
    warrantyIds: Array.from(warrantyIdSet),
    removeDocuments: options?.removeDocuments,
  });
  await syncWarrantyExpiryAlertsAsync().catch((err) => {
    console.warn("Warranty alert cleanup after product deletion failed:", err);
  });
  notifyListeners();
}

export async function saveWarrantyAsync(warranty: WarrantyRecord): Promise<void> {
  const guaranteedWarranty = normalizeWarrantyForSave(warranty);
  await persistSubcollectionDoc("warranties", guaranteedWarranty.id, guaranteedWarranty as unknown as Record<string, unknown>);
  upsertLocalRecord(getKey(STORAGE_KEYS.WARRANTIES_PREFIX), getWarranties(), guaranteedWarranty);
  await cleanupDuplicateWarrantiesForProduct(guaranteedWarranty.productId, guaranteedWarranty.id);
  await syncWarrantyExpiryAlertsAsync().catch((err) => {
    console.warn("Warranty alert sync after warranty save failed:", err);
  });
  notifyListeners();
}

export async function saveClaimAsync(claim: ClaimRecord): Promise<void> {
  const guaranteedClaim = normalizeClaimForSave(claim);
  await persistSubcollectionDoc("claims", guaranteedClaim.id, guaranteedClaim as unknown as Record<string, unknown>);
  if (isDemoModeActive()) {
    localStorage.removeItem(STORAGE_KEYS.DEMO_CLAIMS_CLEARED);
  }
  upsertLocalRecord(getKey(STORAGE_KEYS.CLAIMS_PREFIX), getClaims(), guaranteedClaim);
  try {
    await addNotificationAsync(buildClaimNotification(guaranteedClaim));
  } catch (notifErr) {
    console.warn("Claim alert notification could not be saved:", notifErr);
  }
  notifyListeners();
}

export async function updateClaimStatusAsync(
  claimId: string,
  newStatus: ClaimRecord["status"]
): Promise<ClaimRecord> {
  if (!claimId) {
    throw new Error("Claim identifier is required to update status.");
  }

  let existing = getClaims().find((c) => c.id === claimId);
  if (!existing && !isDemoModeActive() && auth.currentUser) {
    const uid = auth.currentUser.uid;
    try {
      const snap = await getDoc(doc(db, "users", uid, "claims", claimId));
      if (snap.exists()) {
        existing = snap.data() as ClaimRecord;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${uid}/claims/${claimId}`);
    }
  }

  if (!existing) {
    throw new Error("Claim record could not be found in your vault.");
  }

  const nowIso = new Date().toISOString();
  const updated = normalizeClaimForSave({
    ...existing,
    status: newStatus,
    ...(newStatus === "submitted" && !existing.submissionDate ? { submissionDate: nowIso } : {}),
    ...(newStatus === "resolved" ? { resolutionDate: nowIso } : {}),
    updatedAt: nowIso,
  });

  await persistSubcollectionDoc("claims", updated.id, updated as unknown as Record<string, unknown>);
  if (isDemoModeActive()) {
    localStorage.removeItem(STORAGE_KEYS.DEMO_CLAIMS_CLEARED);
  }
  upsertLocalRecord(getKey(STORAGE_KEYS.CLAIMS_PREFIX), getClaims(), updated);
  notifyListeners();

  try {
    await addNotificationAsync(buildClaimNotification(updated));
  } catch (notifErr) {
    console.warn("Claim status notification could not be persisted:", notifErr);
  }

  return updated;
}

export async function saveDocumentAsync(docData: UploadedDocument): Promise<void> {
  const incomingNormalized = normalizeDocumentForSave(docData);
  const existingDocs = getDocuments();

  // Deduplicate repeated saves/scans of the same file on the same product
  const existingDuplicate = incomingNormalized.productId
    ? existingDocs.find(
        (d) =>
          d.productId === incomingNormalized.productId &&
          d.id !== incomingNormalized.id &&
          d.fileName.trim().toLowerCase() === incomingNormalized.fileName.trim().toLowerCase() &&
          d.documentType === incomingNormalized.documentType &&
          (d.fileSize === incomingNormalized.fileSize || incomingNormalized.fileSize === 0)
      )
    : undefined;

  const targetDoc: UploadedDocument = existingDuplicate
    ? stripUndefinedFields({
        ...existingDuplicate,
        ...incomingNormalized,
        id: existingDuplicate.id,
        storagePath: incomingNormalized.storagePath || existingDuplicate.storagePath,
        fileDataUrl: incomingNormalized.fileDataUrl || existingDuplicate.fileDataUrl || "",
        extractionResult: incomingNormalized.extractionResult || existingDuplicate.extractionResult,
      })
    : incomingNormalized;

  const firestorePayload = stripUndefinedFields({
    ...targetDoc,
    fileDataUrl: "",
  });
  await persistSubcollectionDoc("documents", targetDoc.id, firestorePayload as unknown as Record<string, unknown>);
  upsertLocalRecord(getKey(STORAGE_KEYS.DOCUMENTS_PREFIX), existingDocs, targetDoc);

  if (targetDoc.productId) {
    const product = getProducts().find((p) => p.id === targetDoc.productId);
    if (product) {
      const cleanedIds = product.documentIds.filter(
        (id) => !existingDuplicate || id !== incomingNormalized.id
      );
      const nextDocIds = Array.from(new Set([...cleanedIds, targetDoc.id]));
      const changed =
        nextDocIds.length !== product.documentIds.length ||
        nextDocIds.some((id, idx) => product.documentIds[idx] !== id);
      if (changed) {
        const updatedProd: ProductItem = normalizeProductForSave({
          ...product,
          documentIds: nextDocIds,
        });
        await persistSubcollectionDoc("products", updatedProd.id, updatedProd as unknown as Record<string, unknown>);
        saveProductLocally(updatedProd);
      }
    }
  }

  notifyListeners();
}

export async function saveServiceRecordAsync(service: ServiceRecord): Promise<void> {
  const guaranteedService = normalizeServiceForSave(service);
  await persistSubcollectionDoc("services", guaranteedService.id, guaranteedService as unknown as Record<string, unknown>);
  upsertLocalRecord(getKey(STORAGE_KEYS.SERVICES_PREFIX), getServiceHistory(), guaranteedService);
  notifyListeners();
}

export async function deleteClaimAsync(claimId: string): Promise<void> {
  await deleteSubcollectionDoc("claims", claimId);
  removeLocalRecord(getKey(STORAGE_KEYS.CLAIMS_PREFIX), getClaims(), claimId);
  notifyListeners();
}

export async function clearAllClaimsAsync(): Promise<number> {
  if (isDemoModeActive()) {
    const existingDemoClaims = getClaims();
    localStorage.setItem(STORAGE_KEYS.DEMO_CLAIMS, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.DEMO_CLAIMS_CLEARED, "true");
    notifyListeners();
    return existingDemoClaims.length;
  }

  if (!auth.currentUser) {
    throw new Error("Authentication required. Please sign in with Google to clear your claims.");
  }

  const uid = auth.currentUser.uid;
  const localClaims = getClaims();
  const claimIdSet = new Set<string>(localClaims.map((c) => c.id).filter(Boolean));

  try {
    const snap = await getDocs(collection(db, "users", uid, "claims"));
    snap.forEach((d) => {
      if (d.id) claimIdSet.add(d.id);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/claims`);
  }

  const idsToDelete = Array.from(claimIdSet);
  await Promise.all(idsToDelete.map((id) => deleteSubcollectionDoc("claims", id)));

  localStorage.setItem(`${STORAGE_KEYS.CLAIMS_PREFIX}${uid}`, JSON.stringify([]));
  notifyListeners();
  return idsToDelete.length;
}

export const clearClaimsAsync = clearAllClaimsAsync;

export async function deleteDocumentAsync(docId: string): Promise<void> {
  if (!docId || !docId.trim()) {
    throw new Error("Invalid document identifier.");
  }

  let targetDoc = getDocuments().find((d) => d.id === docId);

  if (!isDemoModeActive()) {
    if (!auth.currentUser) {
      throw new Error("Authentication required. Please sign in to delete uploaded documents.");
    }
    const uid = auth.currentUser.uid;
    try {
      const snap = await getDoc(doc(db, "users", uid, "documents", docId));
      if (snap.exists()) {
        targetDoc = { ...(snap.data() as UploadedDocument), id: snap.id };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${uid}/documents/${docId}`);
    }

    if (targetDoc?.storagePath) {
      await deleteDocumentFromStorage(targetDoc.storagePath);
    }
    await deleteSubcollectionDoc("documents", docId);
  }

  removeLocalRecord(getKey(STORAGE_KEYS.DOCUMENTS_PREFIX), getDocuments(), docId);

  // Unlink docId from any products referencing it and clear stale policyDocumentId pointers
  const products = getProducts();
  for (const prod of products) {
    if (Array.isArray(prod.documentIds) && prod.documentIds.includes(docId)) {
      const updatedProd = normalizeProductForSave({
        ...prod,
        documentIds: prod.documentIds.filter((id) => id !== docId),
      });
      if (!isDemoModeActive() && auth.currentUser) {
        await persistSubcollectionDoc(
          "products",
          updatedProd.id,
          updatedProd as unknown as Record<string, unknown>
        );
      }
      saveProductLocally(updatedProd);
    }
  }

  const warranties = getWarranties();
  for (const w of warranties) {
    if (w.policyDocumentId === docId || w.sourceDocumentId === docId) {
      const nextPolicyId = w.policyDocumentId === docId ? undefined : w.policyDocumentId;
      const nextSourceId = w.sourceDocumentId === docId ? undefined : w.sourceDocumentId;
      const hasPolicyRemaining = Boolean(nextPolicyId || w.policyTermsExcerpt?.trim());
      const updatedWarr = normalizeWarrantyForSave({
        ...w,
        policyDocumentId: nextPolicyId,
        sourceDocumentId: nextSourceId,
        hasPolicyDocument: hasPolicyRemaining,
        verificationStatus: hasPolicyRemaining ? "verified_policy" : "manual_unverified",
      });
      if (!isDemoModeActive() && auth.currentUser) {
        await persistSubcollectionDoc(
          "warranties",
          updatedWarr.id,
          updatedWarr as unknown as Record<string, unknown>
        );
      }
      upsertLocalRecord(getKey(STORAGE_KEYS.WARRANTIES_PREFIX), getWarranties(), updatedWarr);
    }
  }

  notifyListeners();
}

/**
 * Deletes the authenticated user's uploaded Storage files, Firestore subcollections,
 * Firestore profile document, local browser cache, and Firebase Authentication account.
 */
export async function deleteAccountAndAllDataAsync(): Promise<{ deletedCollections: number; deletedStorageFiles: number }> {
  if (isDemoModeActive()) {
    throw new Error("Exit Demo Mode before deleting your real account.");
  }
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Authentication required. Sign in to the account you want to delete.");
  }

  const uid = currentUser.uid;
  let deletedStorageFiles = 0;

  // 1. Delete uploaded Storage files referenced by user's document records
  const docsSnap = await getDocs(collection(db, "users", uid, "documents")).catch((err) => {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/documents`);
  });
  for (const d of docsSnap.docs) {
    const docData = d.data() as Partial<UploadedDocument>;
    if (docData.storagePath) {
      await deleteDocumentFromStorage(docData.storagePath);
      deletedStorageFiles += 1;
    }
  }

  // 2. Delete all documents across every user-owned subcollection
  const subcollections = ["products", "warranties", "claims", "documents", "services", "notifications"];
  let deletedCollections = 0;
  for (const colName of subcollections) {
    const snap = await getDocs(collection(db, "users", uid, colName)).catch((err) => {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/${colName}`);
    });
    await Promise.all(
      snap.docs.map((item) =>
        deleteDoc(doc(db, "users", uid, colName, item.id)).catch((err) => {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/${colName}/${item.id}`);
        })
      )
    );
    deletedCollections += 1;
  }

  // 3. Delete root user profile doc
  await deleteDoc(doc(db, "users", uid)).catch((err) => {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  });

  // 4. Delete Firebase Auth account (may throw auth/requires-recent-login)
  await deleteUser(currentUser);

  // 5. Purge local browser cache for this account
  clearSessionBrowserCache(uid);

  return { deletedCollections, deletedStorageFiles };
}
