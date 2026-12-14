/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { onAuthStateChanged, signInWithPopup, signOut as fbSignOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import {
  db,
  auth,
  googleProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  fbUpdateAuthProfile,
  reauthenticateWithPopup,
  reauthenticateWithCredential,
  EmailAuthProvider,
  formatAuthError,
  type FirebaseUser,
} from "../services/firebase.ts";
import {
  getUserProfile,
  cacheUserProfileLocally,
  saveUserProfileAsync,
  clearSessionBrowserCache,
  deleteAccountAndAllDataAsync,
} from "../services/storageService.ts";
import type { UserProfile } from "../types/warranty.ts";

interface AuthContextType {
  firebaseUser: FirebaseUser | null;
  user: UserProfile;
  uid: string | null;
  loading: boolean;
  isAuthenticated: boolean;
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateProfile: (updated: Partial<UserProfile>) => Promise<void>;
  deleteAccount: (passwordForReauth?: string) => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<UserProfile>(getUserProfile());
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      async (fbUser) => {
        setLoading(true);
        setFirebaseUser(fbUser);
        if (fbUser) {
          // Read only this UID's local profile cache (never cross-contaminate across accounts)
          const perUidRaw = (() => {
            try {
              const raw = localStorage.getItem(`warrantywise_user_v2_${fbUser.uid}`);
              return raw ? (JSON.parse(raw) as Partial<UserProfile>) : {};
            } catch {
              return {};
            }
          })();

          const initialUser: UserProfile = {
            id: fbUser.uid,
            displayName: fbUser.displayName || perUidRaw.displayName || "Account Holder",
            email: fbUser.email || perUidRaw.email || "",
            createdAt: fbUser.metadata.creationTime || perUidRaw.createdAt || new Date().toISOString(),
            consentAiProcessing: Boolean(perUidRaw.consentAiProcessing),
            emailNotifications: Boolean(perUidRaw.emailNotifications),
            expiryAlertThresholdDays: Number(perUidRaw.expiryAlertThresholdDays) || 30,
          };
          setUser(initialUser);

          try {
            const profileSnapshot = await getDoc(doc(db, "users", fbUser.uid));
            if (profileSnapshot.exists()) {
              const saved = profileSnapshot.data() as Partial<UserProfile>;
              const loadedProfile: UserProfile = {
                id: fbUser.uid,
                displayName: fbUser.displayName || saved.displayName || initialUser.displayName,
                email: fbUser.email || saved.email || initialUser.email,
                createdAt: saved.createdAt || initialUser.createdAt,
                consentAiProcessing:
                  saved.consentAiProcessing !== undefined ? Boolean(saved.consentAiProcessing) : false,
                emailNotifications:
                  saved.emailNotifications !== undefined ? Boolean(saved.emailNotifications) : false,
                expiryAlertThresholdDays:
                  saved.expiryAlertThresholdDays !== undefined
                    ? Number(saved.expiryAlertThresholdDays)
                    : 30,
              };
              setUser(loadedProfile);
              cacheUserProfileLocally(loadedProfile);
            } else {
              // Seed new user profile with safe default consent = false
              const cleanInitial: UserProfile = {
                ...initialUser,
                consentAiProcessing: false,
                emailNotifications: false,
                expiryAlertThresholdDays: 30,
              };
              await saveUserProfileAsync(cleanInitial).catch(() => {
                // Non-blocking profile seed retry
              });
            }
          } catch {
            // Retain cached UID-scoped preferences silently without logging PII
          }
        } else {
          setUser(getUserProfile());
        }
        setLoading(false);
      },
      (authError) => {
        const msg = formatAuthError(authError, "Unable to verify sign-in status.");
        setError(msg);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg = formatAuthError(err, "Failed to sign in with Google.");
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    setError(null);
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      const msg = formatAuthError(err, "Could not sign in with email and password.");
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    setError(null);
    setLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const cleanName = displayName.trim();
      if (cleanName) {
        await fbUpdateAuthProfile(cred.user, { displayName: cleanName }).catch(() => {});
      }
    } catch (err: unknown) {
      const msg = formatAuthError(err, "Could not create account.");
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async (email: string) => {
    setError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err: unknown) {
      const msg = formatAuthError(err, "Could not send password reset email.");
      setError(msg);
      throw new Error(msg);
    }
  };

  const signOut = async () => {
    setLoading(true);
    setError(null);
    const activeUid = auth.currentUser?.uid;
    try {
      await fbSignOut(auth);
      clearSessionBrowserCache(activeUid);
      setFirebaseUser(null);
      setUser(getUserProfile());
    } catch (err: unknown) {
      setError(formatAuthError(err, "Failed to sign out."));
    } finally {
      setLoading(false);
    }
  };

  const updateProfile = async (updated: Partial<UserProfile>): Promise<void> => {
    const newProfile: UserProfile = {
      ...user,
      ...updated,
      id: firebaseUser?.uid || user.id || "usr_guest",
    };
    await saveUserProfileAsync(newProfile);
    setUser(newProfile);
  };

  const deleteAccount = async (passwordForReauth?: string): Promise<void> => {
    const current = auth.currentUser;
    if (!current) {
      throw new Error("Please sign in before deleting your account.");
    }
    try {
      await deleteAccountAndAllDataAsync();
    } catch (err: unknown) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code || "")
          : "";
      if (code === "auth/requires-recent-login") {
        const providerIds = current.providerData.map((p) => p.providerId);
        if (providerIds.includes("password") && passwordForReauth && current.email) {
          const cred = EmailAuthProvider.credential(current.email, passwordForReauth);
          await reauthenticateWithCredential(current, cred);
          await deleteAccountAndAllDataAsync();
        } else if (providerIds.includes("google.com")) {
          await reauthenticateWithPopup(current, googleProvider);
          await deleteAccountAndAllDataAsync();
        } else {
          throw new Error(
            passwordForReauth
              ? "Re-authentication failed. Please sign out, sign back in, and retry account deletion."
              : "REAUTH_PASSWORD_REQUIRED"
          );
        }
      } else {
        throw err;
      }
    }
    setFirebaseUser(null);
    setUser(getUserProfile());
  };

  const clearError = () => setError(null);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        user,
        uid: firebaseUser?.uid || null,
        loading,
        isAuthenticated: !!firebaseUser,
        error,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        signOut,
        updateProfile,
        deleteAccount,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
