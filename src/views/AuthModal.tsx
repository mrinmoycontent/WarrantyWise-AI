/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { X, ShieldCheck, User, Mail, CheckCircle2, LogIn, LogOut, Cloud } from "lucide-react";
import { signInWithGoogle, signOutUser, auth } from "../services/firebase.ts";
import { saveUserProfile } from "../services/storageService.ts";
import type { UserProfile } from "../types/warranty.ts";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUserUpdated,
}) => {
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [email, setEmail] = useState(currentUser.email);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      const fbUser = await signInWithGoogle();
      const updated: UserProfile = {
        id: fbUser.uid,
        displayName: fbUser.displayName || "Google User",
        email: fbUser.email || "user@warrantywise.app",
        createdAt: fbUser.metadata.creationTime || new Date().toISOString(),
        consentAiProcessing: true,
        emailNotifications: true,
        expiryAlertThresholdDays: 45,
      };
      saveUserProfile(updated);
      onUserUpdated(updated);
      onClose();
    } catch (err: unknown) {
      console.error("Google sign in error:", err);
      setError(err instanceof Error ? err.message : "Failed to sign in with Google.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    try {
      await signOutUser();
      const guest: UserProfile = {
        id: "usr_guest",
        displayName: "Guest Consumer",
        email: "guest@warrantywise.local",
        createdAt: new Date().toISOString(),
        consentAiProcessing: true,
        emailNotifications: false,
        expiryAlertThresholdDays: 45,
      };
      saveUserProfile(guest);
      onUserUpdated(guest);
      onClose();
    } catch (err) {
      console.error("Sign out error:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: UserProfile = {
      ...currentUser,
      displayName,
      email,
    };
    saveUserProfile(updated);
    onUserUpdated(updated);
    onClose();
  };

  const isAuthenticatedWithFirebase = Boolean(auth.currentUser);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white">
              <ShieldCheck className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div>
              <h2 className="font-bold text-slate-900 text-sm">WarrantyWise Account</h2>
              <div className="text-[11px] text-slate-500">Firebase Authentication & Cloud Firestore</div>
            </div>
          </div>

          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            {error}
          </div>
        )}

        {/* Cloud Status Card */}
        <div className="p-3.5 bg-emerald-50/80 border border-emerald-200 rounded-xl text-xs flex items-start gap-2.5">
          <Cloud className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-bold text-emerald-950 flex items-center gap-2">
              <span>Firebase Cloud Active</span>
              <span className="text-[10px] bg-emerald-200/80 text-emerald-900 px-2 py-0.2 rounded-full font-mono">
                project-bee60241
              </span>
            </div>
            <div className="text-emerald-800 text-[11px] leading-relaxed">
              Your product records, warranty policies, and claims are securely isolated and persisted in Cloud Firestore.
            </div>
          </div>
        </div>

        {/* Firebase Google Auth Action */}
        <div className="space-y-3">
          {isAuthenticatedWithFirebase ? (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 text-xs">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-blue-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
                  {currentUser.displayName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{currentUser.displayName}</div>
                  <div className="text-slate-500 truncate">{currentUser.email}</div>
                  <div className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1 mt-0.5">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>Signed in via Google OAuth</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                disabled={loading}
                className="w-full py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out Account</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-xs transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{loading ? "Authenticating..." : "Sign in with Google"}</span>
              </button>
              <div className="text-center text-[11px] text-slate-400">
                Official Google login backed by Firebase Authentication
              </div>
            </div>
          )}
        </div>

        {/* Manual Profile Adjustments */}
        <form onSubmit={handleSubmit} className="space-y-3 pt-3 border-t border-slate-100 text-xs">
          <div className="font-bold text-slate-800">Local Profile Preferences:</div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Display Name</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Sarah Jenkins"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900 focus:outline-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900 focus:outline-blue-600"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-semibold text-xs transition-colors cursor-pointer"
          >
            Save Profile Settings
          </button>
        </form>
      </div>
    </div>
  );
};
