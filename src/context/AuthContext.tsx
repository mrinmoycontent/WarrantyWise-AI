/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useEffect, useState, ReactNode } from "react";
import {
  onAuthStateChanged,
  User as FirebaseUser,
  signInWithPopup,
  signOut as fbSignOut,
} from "firebase/auth";
import { auth, googleProvider } from "../services/firebase.ts";
import {
  getUserProfile,
  saveUserProfile,
  initializeFirestoreSync,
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
  signOut: () => Promise<void>;
  updateProfile: (updated: Partial<UserProfile>) => void;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<UserProfile>(getUserProfile());
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Listen to Firebase Authentication state changes
    const unsubscribe = onAuthStateChanged(
      auth,
      async (fbUser) => {
        setFirebaseUser(fbUser);
        if (fbUser) {
          const profile: UserProfile = {
            id: fbUser.uid,
            displayName: fbUser.displayName || "Google Account User",
            email: fbUser.email || "user@warrantywise.app",
            createdAt: fbUser.metadata.creationTime || new Date().toISOString(),
            consentAiProcessing: true,
            emailNotifications: true,
            expiryAlertThresholdDays: 45,
          };
          saveUserProfile(profile);
          setUser(profile);
          // Initialize real-time Firestore listeners for this authenticated user
          initializeFirestoreSync(fbUser.uid);
        } else {
          // Fall back to clean guest / offline profile
          const guest = getUserProfile();
          setUser(guest);
          initializeFirestoreSync(null);
        }
        setLoading(false);
      },
      (authError) => {
        console.error("Firebase auth state error:", authError);
        setError(authError.message);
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
      console.error("Google sign in failure:", err);
      const msg = err instanceof Error ? err.message : "Failed to sign in with Google";
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    setLoading(true);
    setError(null);
    try {
      await fbSignOut(auth);
      // Clear private application data on sign out as required
      localStorage.removeItem("warrantywise_products_v2_" + (firebaseUser?.uid || ""));
      localStorage.removeItem("warrantywise_warranties_v2_" + (firebaseUser?.uid || ""));
      localStorage.removeItem("warrantywise_claims_v2_" + (firebaseUser?.uid || ""));
      localStorage.removeItem("warrantywise_documents_v2_" + (firebaseUser?.uid || ""));
      localStorage.removeItem("warrantywise_services_v2_" + (firebaseUser?.uid || ""));
      localStorage.removeItem("warrantywise_notifications_v2_" + (firebaseUser?.uid || ""));

      setFirebaseUser(null);
      const guest = getUserProfile();
      setUser(guest);
    } catch (err: unknown) {
      console.error("Sign out failure:", err);
      const msg = err instanceof Error ? err.message : "Failed to sign out";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const updateProfile = (updated: Partial<UserProfile>) => {
    const newProfile = { ...user, ...updated };
    setUser(newProfile);
    saveUserProfile(newProfile);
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
        signOut,
        updateProfile,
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
