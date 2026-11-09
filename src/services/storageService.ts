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
  setDoc,
  deleteDoc,
  onSnapshot,
  collection,
  Unsubscribe,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";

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
    const raw = (currentUid && localStorage.getItem(userKey)) || localStorage.getItem(STORAGE_KEYS.USER);
    if (raw) {
      cached = JSON.parse(raw);
    }
  } catch (e) {
    console.warn("Storage read error, using fallback user:", e);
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
    id: cached.id || "usr_guest",
    displayName: cached.displayName || "Guest Consumer",
    email: cached.email || "",
    createdAt: cached.createdAt || new Date().toISOString(),
    consentAiProcessing: typeof cached.consentAiProcessing === "boolean" ? cached.consentAiProcessing : false,
    emailNotifications: typeof cached.emailNotifications === "boolean" ? cached.emailNotifications : false,
    expiryAlertThresholdDays: typeof cached.expiryAlertThresholdDays === "number" ? cached.expiryAlertThresholdDays : 30,
  };
  return defaultUser;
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
export function computeProductStatus(
  product: ProductItem,
  customWarranties?: WarrantyRecord[]
): ProductItem {
  const allWarranties = customWarranties || getWarranties();
  const warranty = allWarranties.find((w) => w.productId === product.id);

  if (!warranty) {
    return { ...product, status: "unknown" };
  }

  // If warranty terms explicitly require verification or have no end date
  if (!warranty.endDate || !warranty.endDate.trim()) {
    return { ...product, status: "pending_verification" };
  }

  const now = new Date().getTime();
  const end = new Date(warranty.endDate).getTime();

  if (isNaN(end)) {
    return { ...product, status: "unknown" };
  }

  // Calculate day difference
  const diffDays = Math.ceil((end - now) / (1000 * 60 * 60 * 24));

  let status: WarrantyStatus = "active";
  if (diffDays < 0) {
    status = "expired";
  } else if (diffDays <= 45) {
    status = "expiring_soon";
  } else {
    if (warranty.startDate) {
      const start = new Date(warranty.startDate).getTime();
      if (!isNaN(start) && start > now) {
        status = "pending_verification";
      } else {
        status = "active";
      }
    } else {
      status = "active";
    }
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

export function saveProduct(product: ProductItem): void {
  const currentUserId = getActiveUserId();
  const guaranteedProduct: ProductItem = {
    ...product,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
    updatedAt: new Date().toISOString(),
  };

  const key = getKey(STORAGE_KEYS.PRODUCTS_PREFIX);
  const products = getProducts();
  const index = products.findIndex((p) => p.id === guaranteedProduct.id);
  if (index >= 0) {
    products[index] = guaranteedProduct;
  } else {
    products.unshift(guaranteedProduct);
  }

  localStorage.setItem(key, JSON.stringify(products));

  // Sync to Cloud Firestore if authenticated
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

export function deleteProduct(productId: string): void {
  const currentUserId = getActiveUserId();
  const productKey = getKey(STORAGE_KEYS.PRODUCTS_PREFIX);
  const products = getProducts().filter((p) => p.id !== productId);
  localStorage.setItem(productKey, JSON.stringify(products));

  // Remove linked warranty, claims, documents
  const warrantyKey = getKey(STORAGE_KEYS.WARRANTIES_PREFIX);
  const warranties = getWarranties().filter((w) => w.productId !== productId);
  localStorage.setItem(warrantyKey, JSON.stringify(warranties));

  const claimKey = getKey(STORAGE_KEYS.CLAIMS_PREFIX);
  const claims = getClaims().filter((c) => c.productId !== productId);
  localStorage.setItem(claimKey, JSON.stringify(claims));

  const docKey = getKey(STORAGE_KEYS.DOCUMENTS_PREFIX);
  const documents = getDocuments().filter((d) => d.productId !== productId);
  localStorage.setItem(docKey, JSON.stringify(documents));

  // Firestore sync delete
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
  const currentUserId = getActiveUserId();
  const guaranteedWarranty: WarrantyRecord = {
    ...warranty,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
    updatedAt: new Date().toISOString(),
  };

  const key = getKey(STORAGE_KEYS.WARRANTIES_PREFIX);
  const warranties = getWarranties();
  const index = warranties.findIndex((w) => w.id === guaranteedWarranty.id);
  if (index >= 0) {
    warranties[index] = guaranteedWarranty;
  } else {
    warranties.unshift(guaranteedWarranty);
  }

  localStorage.setItem(key, JSON.stringify(warranties));

  // Sync to Firestore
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
    seedDemoDataIfEmpty();
    const demoRaw = localStorage.getItem(STORAGE_KEYS.DEMO_CLAIMS);
    if (demoRaw) return JSON.parse(demoRaw);
  }

  return [];
}

export function saveClaim(claim: ClaimRecord): void {
  const currentUserId = getActiveUserId();
  const guaranteedClaim: ClaimRecord = {
    ...claim,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
    updatedAt: new Date().toISOString(),
  };

  const key = getKey(STORAGE_KEYS.CLAIMS_PREFIX);
  const claims = getClaims();
  const index = claims.findIndex((c) => c.id === guaranteedClaim.id);
  if (index >= 0) {
    claims[index] = guaranteedClaim;
  } else {
    claims.unshift(guaranteedClaim);
  }

  localStorage.setItem(key, JSON.stringify(claims));

  // Sync to Firestore
  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === guaranteedClaim.userId) {
    const path = `users/${guaranteedClaim.userId}/claims/${guaranteedClaim.id}`;
    setDoc(doc(db, "users", guaranteedClaim.userId, "claims", guaranteedClaim.id), guaranteedClaim).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  // Trigger in-app notification if new claim is ready
  addNotification({
    id: `notif_${Date.now()}`,
    userId: guaranteedClaim.userId,
    claimId: guaranteedClaim.id,
    productId: guaranteedClaim.productId,
    type: "claim_update",
    title: `Claim Analysis Updated: ${guaranteedClaim.title.slice(0, 30)}...`,
    message: `Assessment status: ${guaranteedClaim.status.replace("_", " ").toUpperCase()}. Formal letter ready.`,
    date: new Date().toISOString(),
    read: false,
    priority: "high",
    linkTarget: "claim-copilot",
  });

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
  const currentUserId = getActiveUserId();
  const guaranteedDoc: UploadedDocument = {
    ...docData,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
    // Only demo previews stay in localStorage. Real private files belong in Firebase Storage.
    fileDataUrl: isDemoModeActive() ? (docData.fileDataUrl || "") : "",
    downloadUrl: undefined,
  };

  const key = getKey(STORAGE_KEYS.DOCUMENTS_PREFIX);
  const documents = getDocuments();
  const index = documents.findIndex((d) => d.id === guaranteedDoc.id);
  if (index >= 0) {
    documents[index] = guaranteedDoc;
  } else {
    documents.unshift(guaranteedDoc);
  }

  localStorage.setItem(key, JSON.stringify(documents));

  // If linked to a product, also update product documentIds
  if (guaranteedDoc.productId) {
    const products = getProducts();
    const product = products.find((p) => p.id === guaranteedDoc.productId);
    if (product && !product.documentIds.includes(guaranteedDoc.id)) {
      product.documentIds.push(guaranteedDoc.id);
      saveProduct(product);
    }
  }

  // Firestore sync (exclude large base64 fileDataUrl from Firestore to adhere to 1MB doc limits)
  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === guaranteedDoc.userId) {
    const firestoreDocPayload = {
      ...guaranteedDoc,
      fileDataUrl: "",
    };
    const path = `users/${guaranteedDoc.userId}/documents/${guaranteedDoc.id}`;
    setDoc(doc(db, "users", guaranteedDoc.userId, "documents", guaranteedDoc.id), firestoreDocPayload).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  notifyListeners();
}

export function deleteDocument(docId: string): void {
  const currentUserId = getActiveUserId();
  const key = getKey(STORAGE_KEYS.DOCUMENTS_PREFIX);
  const documents = getDocuments().filter((d) => d.id !== docId);
  localStorage.setItem(key, JSON.stringify(documents));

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
  const currentUserId = getActiveUserId();
  const guaranteedRecord: ServiceRecord = {
    ...record,
    userId: isDemoModeActive() ? "usr_demo_presentation" : currentUserId,
  };

  const key = getKey(STORAGE_KEYS.SERVICES_PREFIX);
  const records = getServiceHistory();
  const index = records.findIndex((r) => r.id === guaranteedRecord.id);
  if (index >= 0) {
    records[index] = guaranteedRecord;
  } else {
    records.unshift(guaranteedRecord);
  }

  localStorage.setItem(key, JSON.stringify(records));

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
export function getNotifications(): NotificationRecord[] {
  const key = getKey(STORAGE_KEYS.NOTIFICATIONS_PREFIX);
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Notifications read error:", e);
  }

  if (isDemoModeActive()) {
    seedDemoDataIfEmpty();
    const demoRaw = localStorage.getItem(STORAGE_KEYS.DEMO_NOTIFICATIONS);
    if (demoRaw) return JSON.parse(demoRaw);
  }

  return [];
}

export function addNotification(notif: NotificationRecord): void {
  const key = getKey(STORAGE_KEYS.NOTIFICATIONS_PREFIX);
  const notifications = getNotifications();
  notifications.unshift(notif);
  localStorage.setItem(key, JSON.stringify(notifications));

  if (auth.currentUser && !isDemoModeActive() && auth.currentUser.uid === notif.userId) {
    const path = `users/${notif.userId}/notifications/${notif.id}`;
    setDoc(doc(db, "users", notif.userId, "notifications", notif.id), notif).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, path);
    });
  }

  notifyListeners();
}

export function markNotificationAsRead(notifId: string): void {
  const key = getKey(STORAGE_KEYS.NOTIFICATIONS_PREFIX);
  const notifications = getNotifications().map((n) => (n.id === notifId ? { ...n, read: true } : n));
  localStorage.setItem(key, JSON.stringify(notifications));
  notifyListeners();
}

export function markAllNotificationsAsRead(): void {
  const key = getKey(STORAGE_KEYS.NOTIFICATIONS_PREFIX);
  const notifications = getNotifications().map((n) => ({ ...n, read: true }));
  localStorage.setItem(key, JSON.stringify(notifications));
  notifyListeners();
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
  const cleanBrand = brand?.trim().toLowerCase();

  const products = getProducts();
  const existing = products.find((p) => {
    if (excludeProductId && p.id === excludeProductId) return false;
    if (!p.serialNumber) return false;
    const pSerial = p.serialNumber.trim().toLowerCase();
    if (pSerial === "pending-serial" || pSerial === "n/a" || pSerial === "none") return false;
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
  localStorage.setItem(STORAGE_KEYS.DEMO_CLAIMS, JSON.stringify(sampleClaims));
  localStorage.setItem(STORAGE_KEYS.DEMO_DOCUMENTS, JSON.stringify(sampleDocuments));
  localStorage.setItem(STORAGE_KEYS.DEMO_SERVICES, JSON.stringify(sampleServiceHistory));
  localStorage.setItem(STORAGE_KEYS.DEMO_NOTIFICATIONS, JSON.stringify(sampleNotifications));
}

// Reset Demo Data
export function resetToDemoData(): void {
  localStorage.removeItem(STORAGE_KEYS.DEMO_PRODUCTS);
  localStorage.removeItem(STORAGE_KEYS.DEMO_WARRANTIES);
  localStorage.removeItem(STORAGE_KEYS.DEMO_CLAIMS);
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

export function initializeFirestoreSync(_explicitUid?: string | null): void {
  // Test Firestore Connection on boot as mandated
  testConnection().then((connected) => {
    if (connected) {
      console.info("Firestore endpoint reached. Individual user operations are verified by their own reads and writes.");
    }
  });

  onAuthStateChanged(auth, (firebaseUser) => {
    // Unsubscribe any previous active listeners
    activeUnsubscribers.forEach((unsub) => unsub());
    activeUnsubscribers = [];

    if (!firebaseUser) {
      notifyListeners();
      return;
    }

    const uid = firebaseUser.uid;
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
        const key = `${STORAGE_KEYS.PRODUCTS_PREFIX}${uid}`;
        localStorage.setItem(key, JSON.stringify(cloudProducts));
        notifyListeners();
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}/products`);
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
        localStorage.setItem(key, JSON.stringify(cloudWarranties));
        notifyListeners();
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}/warranties`);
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
        localStorage.setItem(key, JSON.stringify(cloudClaims));
        notifyListeners();
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}/claims`);
      }
    );
    activeUnsubscribers.push(unsubClaims);

    // 4. Documents Real-time Listener (Preserving preview dataUrl locally)
    const unsubDocs = onSnapshot(
      userDocsCol,
      (snapshot) => {
        const cloudDocs: UploadedDocument[] = [];
        snapshot.forEach((d) => cloudDocs.push(d.data() as UploadedDocument));
        const key = `${STORAGE_KEYS.DOCUMENTS_PREFIX}${uid}`;
        // Never merge local base64 previews into real account records.
        const safeCloudDocs = cloudDocs.map((cd) => ({ ...cd, fileDataUrl: "", downloadUrl: undefined }));
        localStorage.setItem(key, JSON.stringify(safeCloudDocs));
        notifyListeners();
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}/documents`);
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
        handleFirestoreError(error, OperationType.GET, `users/${uid}/services`);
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
        localStorage.setItem(key, JSON.stringify(cloudNotifs));
        notifyListeners();
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users/${uid}/notifications`);
      }
    );
    activeUnsubscribers.push(unsubNotifs);

    notifyListeners();
  });
}

// Auto-boot sync
initializeFirestoreSync();

// ==========================================
// ASYNC FIRESTORE API HELPERS
// ==========================================
export async function saveProductAsync(product: ProductItem): Promise<void> {
  saveProduct(product);
  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${auth.currentUser.uid}/products/${product.id}`;
    await setDoc(doc(db, "users", auth.currentUser.uid, "products", product.id), {
      ...product,
      userId: auth.currentUser.uid,
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function deleteProductAsync(productId: string): Promise<void> {
  deleteProduct(productId);
  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${auth.currentUser.uid}/products/${productId}`;
    await deleteDoc(doc(db, "users", auth.currentUser.uid, "products", productId));
  }
}

export async function saveWarrantyAsync(warranty: WarrantyRecord): Promise<void> {
  saveWarranty(warranty);
  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${auth.currentUser.uid}/warranties/${warranty.id}`;
    await setDoc(doc(db, "users", auth.currentUser.uid, "warranties", warranty.id), {
      ...warranty,
      userId: auth.currentUser.uid,
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function saveClaimAsync(claim: ClaimRecord): Promise<void> {
  saveClaim(claim);
  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${auth.currentUser.uid}/claims/${claim.id}`;
    await setDoc(doc(db, "users", auth.currentUser.uid, "claims", claim.id), {
      ...claim,
      userId: auth.currentUser.uid,
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function saveDocumentAsync(docData: UploadedDocument): Promise<void> {
  saveDocument(docData);
  if (auth.currentUser && !isDemoModeActive()) {
    const payload = {
      ...docData,
      userId: auth.currentUser.uid,
      fileDataUrl: "",
    };
    await setDoc(doc(db, "users", auth.currentUser.uid, "documents", docData.id), payload);
  }
}

export async function saveServiceRecordAsync(service: ServiceRecord): Promise<void> {
  saveServiceRecord(service);
  if (auth.currentUser && !isDemoModeActive()) {
    await setDoc(doc(db, "users", auth.currentUser.uid, "services", service.id), {
      ...service,
      userId: auth.currentUser.uid,
    });
  }
}

export async function deleteClaimAsync(claimId: string): Promise<void> {
  deleteClaim(claimId);
  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${auth.currentUser.uid}/claims/${claimId}`;
    await deleteDoc(doc(db, "users", auth.currentUser.uid, "claims", claimId));
  }
}

export async function deleteDocumentAsync(docId: string): Promise<void> {
  deleteDocument(docId);
  if (auth.currentUser && !isDemoModeActive()) {
    const path = `users/${auth.currentUser.uid}/documents/${docId}`;
    await deleteDoc(doc(db, "users", auth.currentUser.uid, "documents", docId));
  }
}
