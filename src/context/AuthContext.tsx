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
import { doc, getDoc } from "firebase/firestore";
import { db } from "../services/firebase.ts";
import { auth, googleProvider } from "../services/firebase.ts";
import {
  getUserProfile,
  cacheUserProfileLocally,
  saveUserProfileAsync,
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
  updateProfile: (updated: Partial<UserProfile>) => Promise<void>;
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
        setLoading(true);
        setFirebaseUser(fbUser);
        if (fbUser) {
          // Read local user-scoped cache immediately to ensure persisted preferences are retained
          const cached = getUserProfile();
          const initialUser: UserProfile = {
            id: fbUser.uid,
            displayName: fbUser.displayName || cached.displayName || "Google Account User",
            email: fbUser.email || cached.email || "",
            createdAt: fbUser.metadata.creationTime || cached.createdAt || new Date().toISOString(),
            consentAiProcessing: Boolean(cached.consentAiProcessing),
            emailNotifications: Boolean(cached.emailNotifications),
            expiryAlertThresholdDays: Number(cached.expiryAlertThresholdDays) || 30,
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
                consentAiProcessing: saved.consentAiProcessing !== undefined
                  ? Boolean(saved.consentAiProcessing)
                  : initialUser.consentAiProcessing,
                emailNotifications: saved.emailNotifications !== undefined
                  ? Boolean(saved.emailNotifications)
                  : initialUser.emailNotifications,
                expiryAlertThresholdDays: saved.expiryAlertThresholdDays !== undefined
                  ? Number(saved.expiryAlertThresholdDays)
                  : initialUser.expiryAlertThresholdDays,
              };
              setUser(loadedProfile);
              cacheUserProfileLocally(loadedProfile);
            } else {
              // Initial user profile doc in Firestore
              await saveUserProfileAsync(initialUser).catch((err) => {
                console.warn("Could not seed initial profile to Firestore:", err);
              });
            }
          } catch (profileError) {
            console.warn("Could not load account preferences from Firestore; using local preferences:", profileError);
          }
        } else {
          const guest = getUserProfile();
          setUser(guest);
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
      // Clear active session keys
      localStorage.removeItem("warrantywise_user_v2");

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

  const updateProfile = async (updated: Partial<UserProfile>): Promise<void> => {
    const newProfile: UserProfile = {
      ...user,
      ...updated,
      id: user.id || firebaseUser?.uid || "usr_guest",
    };
    setUser(newProfile);
    await saveUserProfileAsync(newProfile);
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
