/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged,
  User as FirebaseUser,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDocFromServer,
  collection,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
} from "firebase/firestore";
import { getStorage } from "firebase/storage";
import firebaseConfig from "../../firebase-applet-config.json";

// Initialize Firebase App
export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Use the provisioned named database. Keep this configuration in the app service layer, not UI.
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

// Error Handling Infrastructure mandated by Firebase Integration Skill
export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

/** Privacy-safe Firestore error handling. Never expose account identifiers, email addresses,
 * provider metadata, document paths, tokens, or Firebase configuration to the UI or logs. */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  _path: string | null
): never {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code?: unknown }).code || "unknown")
    : "unknown";
  console.error("WarrantyWise data operation failed.", { operationType, code });

  if (code === "permission-denied" || code.includes("permission-denied")) {
    throw new Error(
      `Permission denied (${operationType}): ensure you are signed in to the account that owns this record.`
    );
  }
  if (code === "unavailable" || code === "failed-precondition" || code === "deadline-exceeded") {
    throw new Error(
      `Cloud database error (${code}): service temporarily unreachable. Your records remain unchanged.`
    );
  }
  if (code === "unauthenticated") {
    throw new Error("Your sign-in session expired. Sign in again and retry.");
  }
  if (error instanceof Error && !error.message.includes("users/") && !error.message.includes("project-")) {
    throw new Error(`Cloud ${operationType} failed (${code}): ${error.message}`);
  }
  throw new Error(`Cloud ${operationType} failed (${code}). Please check your connection and try again.`);
}

// MANDATORY: Validate connection on boot
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.warn("Please check your Firebase configuration or internet connection.");
      return false;
    }
    // A permission-denied response proves the Firestore endpoint was reached, not that
    // every user data operation is authorized. Let each real operation verify its own access.
    const code = typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code || "") : "";
    return code === "permission-denied";
  }
}

// Google Sign-In helper
export async function signInWithGoogle(): Promise<FirebaseUser> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (err: unknown) {
    console.error("Google sign in failed.", { code: (err as { code?: string })?.code || "unknown" });
    throw err;
  }
}

// Sign-Out helper
export async function signOutUser(): Promise<void> {
  await fbSignOut(auth);
}
