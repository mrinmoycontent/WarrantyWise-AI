/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import {
  X,
  ShieldCheck,
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  LogIn,
  LogOut,
  Loader2,
  ArrowLeft,
} from "lucide-react";
import { auth } from "../services/firebase.ts";
import { getUserProfile } from "../services/storageService.ts";
import { useAuth } from "../context/AuthContext.tsx";
import type { UserProfile } from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onNavigate?: (view: NavView) => void;
}

type AuthTab = "signin" | "signup" | "reset";

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUserUpdated,
  onNavigate,
}) => {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, resetPassword, signOut, updateProfile } = useAuth();

  const [tab, setTab] = useState<AuthTab>("signin");
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [email, setEmail] = useState(currentUser.email);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDisplayName(currentUser.id === "usr_guest" ? "" : currentUser.displayName);
      setEmail(currentUser.email || "");
      setPassword("");
      setShowPassword(false);
      setError(null);
      setStatusMessage(null);
      setTab("signin");
    }
  }, [isOpen, currentUser.id, currentUser.displayName, currentUser.email]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isAuthenticatedWithFirebase = Boolean(auth.currentUser);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    setStatusMessage(null);
    try {
      await signInWithGoogle();
      onUserUpdated(getUserProfile());
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to sign in with Google.");
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (!email.trim()) {
      setError("Enter your email address.");
      return;
    }

    if (tab === "reset") {
      setLoading(true);
      try {
        await resetPassword(email);
        setStatusMessage("Password recovery link sent if an account exists for that email address.");
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Could not send password reset email.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (tab === "signup" && password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (tab === "signin" && !password) {
      setError("Enter your password.");
      return;
    }

    setLoading(true);
    try {
      if (tab === "signup") {
        await signUpWithEmail(email, password, displayName || "WarrantyWise User");
      } else {
        await signInWithEmail(email, password);
      }
      onUserUpdated(getUserProfile());
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    setError(null);
    try {
      await signOut();
      onUserUpdated(getUserProfile());
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Sign out failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveAuthenticatedProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    if (!auth.currentUser) {
      setError("Sign in before updating your account profile.");
      return;
    }
    setLoading(true);
    try {
      const updated: UserProfile = {
        ...currentUser,
        displayName: displayName.trim() || currentUser.displayName,
        email: email.trim() || currentUser.email,
      };
      await updateProfile(updated);
      onUserUpdated(updated);
      setStatusMessage("Profile updated.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save profile changes.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 bg-[#0B132B]/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-xl max-w-md w-full border border-[#D8D5CE] shadow-2xl overflow-hidden">
        {/* Brand Header */}
        <div className="px-6 py-4 bg-[#0B132B] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#0F766E] flex items-center justify-center text-white">
              <ShieldCheck className="w-4 h-4 stroke-[2.2]" />
            </div>
            <div>
              <h2 id="auth-modal-title" className="font-semibold text-sm tracking-tight">
                {isAuthenticatedWithFirebase ? "Account & Session" : "Sign in to WarrantyWise AI"}
              </h2>
              <div className="text-[11px] text-slate-300">
                {isAuthenticatedWithFirebase
                  ? "Authenticated workspace"
                  : "Access your private hardware & warranty records"}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-1.5 text-slate-300 hover:text-white rounded-md hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
              {error}
            </div>
          )}

          {statusMessage && (
            <div role="status" className="p-3 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {isAuthenticatedWithFirebase ? (
            <>
              <div className="p-4 bg-[#FAF9F6] border border-[#E4E2DD] rounded-lg space-y-3 text-xs">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#0B132B] text-white font-semibold text-sm flex items-center justify-center shrink-0">
                    {(currentUser.displayName || "U").slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{currentUser.displayName}</div>
                    <div className="text-slate-500 truncate">{currentUser.email}</div>
                    <div className="text-[11px] text-[#0F766E] font-medium flex items-center gap-1 mt-0.5">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Active authenticated session</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={loading}
                  className="w-full py-2.5 bg-white hover:bg-slate-50 border border-[#D8D5CE] text-slate-800 rounded-lg font-medium text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{loading ? "Signing out..." : "Sign Out & Clear Local Cache"}</span>
                </button>
              </div>

              <form onSubmit={handleSaveAuthenticatedProfile} className="space-y-3 pt-2 border-t border-[#E4E2DD] text-xs">
                <div className="font-semibold text-slate-900">Account Profile</div>
                <div>
                  <label htmlFor="auth-profile-name" className="block font-medium text-slate-700 mb-1">
                    Display Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-profile-name"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D8D5CE] font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  Update Display Name
                </button>
              </form>
            </>
          ) : (
            <>
              {/* Mode Switcher Tabs */}
              {tab !== "reset" ? (
                <div className="grid grid-cols-2 p-1 bg-[#F2F0EC] rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setTab("signin");
                      setError(null);
                      setStatusMessage(null);
                    }}
                    className={`py-2 rounded-md font-semibold transition-colors cursor-pointer ${
                      tab === "signin" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("signup");
                      setError(null);
                      setStatusMessage(null);
                    }}
                    className={`py-2 rounded-md font-semibold transition-colors cursor-pointer ${
                      tab === "signup" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTab("signin");
                    setError(null);
                    setStatusMessage(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
              )}

              {/* Primary Google OAuth Button */}
              {tab !== "reset" && (
                <>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-[#0B132B] hover:bg-[#162145] text-white rounded-lg font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
                    <span>Continue with Google</span>
                  </button>

                  <div className="relative flex items-center">
                    <div className="grow border-t border-[#E4E2DD]" />
                    <span className="px-3 text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                      or with email
                    </span>
                    <div className="grow border-t border-[#E4E2DD]" />
                  </div>
                </>
              )}

              {/* Email / Password / Recovery Form */}
              <form onSubmit={handleEmailAuth} className="space-y-3 text-xs">
                {tab === "signup" && (
                  <div>
                    <label htmlFor="auth-name" className="block font-semibold text-slate-700 mb-1">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-name"
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Full name"
                        className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D8D5CE] text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block font-semibold text-slate-700 mb-1">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#D8D5CE] text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>

                {tab !== "reset" && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="auth-password" className="font-semibold text-slate-700">
                        Password
                      </label>
                      {tab === "signin" && (
                        <button
                          type="button"
                          onClick={() => {
                            setTab("reset");
                            setError(null);
                            setStatusMessage(null);
                          }}
                          className="text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="auth-password"
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={tab === "signup" ? 8 : undefined}
                        autoComplete={tab === "signup" ? "new-password" : "current-password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={tab === "signup" ? "Minimum 8 characters" : "Enter your password"}
                        className="w-full pl-9 pr-9 py-2 rounded-lg border border-[#D8D5CE] text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  {loading
                    ? "Please wait..."
                    : tab === "reset"
                    ? "Send Password Reset Link"
                    : tab === "signup"
                    ? "Create Account"
                    : "Sign In"}
                </button>
              </form>
            </>
          )}

          {/* Legal & Privacy Transparency Footer */}
          <div className="pt-3 border-t border-[#E4E2DD] text-[11px] text-slate-500 leading-relaxed flex flex-wrap items-center justify-between gap-2">
            <span>AI document scanning requires explicit opt-in consent in Settings.</span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate("legal");
                }}
                className="text-[#0F766E] font-semibold hover:underline cursor-pointer"
              >
                Privacy Policy & Terms
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
