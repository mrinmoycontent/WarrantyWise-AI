/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import {
  Settings,
  ShieldCheck,
  Download,
  User,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Play,
  PowerOff,
  RotateCcw,
  FileText,
} from "lucide-react";
import {
  exportAllDataJson,
  resetToDemoData,
  saveUserProfileAsync,
  isDemoModeActive,
  setDemoMode,
} from "../services/storageService.ts";
import { useAuth } from "../context/AuthContext.tsx";
import type { UserProfile } from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface SettingsViewProps {
  user: UserProfile;
  onNavigate: (view: NavView) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ user }) => {
  const { updateProfile, loading: authLoading } = useAuth();
  const [consent, setConsent] = useState(user.consentAiProcessing);
  const [emailAlerts, setEmailAlerts] = useState(user.emailNotifications);
  const [thresholdDays, setThresholdDays] = useState(user.expiryAlertThresholdDays || 30);
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [demoActive, setDemoActive] = useState(isDemoModeActive());

  // Synchronize internal state when user prop updates (e.g. from Firestore fetch)
  useEffect(() => {
    setConsent(user.consentAiProcessing);
    setEmailAlerts(user.emailNotifications);
    setThresholdDays(user.expiryAlertThresholdDays || 30);
  }, [user.consentAiProcessing, user.emailNotifications, user.expiryAlertThresholdDays]);

  const handleSavePreferences = async () => {
    if (isSaving) return;
    setSaveError(null);
    setSavedSuccess(false);

    if (demoActive) {
      setSaveError(
        "You are currently in Demo Presentation Mode. Please exit Demo Mode from the banner or the Presentation Demo section below to save preferences to your personal account."
      );
      return;
    }

    setIsSaving(true);
    const updatedUser: UserProfile = {
      ...user,
      consentAiProcessing: consent,
      emailNotifications: emailAlerts,
      expiryAlertThresholdDays: Number(thresholdDays),
    };

    try {
      // 1. Await the actual Firestore write
      await saveUserProfileAsync(updatedUser);
      // 2. Keep AuthContext in sync
      await updateProfile(updatedUser);
      setSavedSuccess(true);
      window.setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      console.error("Failed to save user preferences:", err);
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to save preferences. Please check your connection and try again.";
      setSaveError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleDemo = () => {
    const next = !demoActive;
    setDemoMode(next);
    setDemoActive(next);
  };

  const handleResetDemo = () => {
    if (
      window.confirm(
        "Reset the presentation sample records? Your real account records will not be changed."
      )
    ) {
      resetToDemoData();
      setDemoMode(true);
      setDemoActive(true);
    }
  };

  const handleExportData = () => {
    const blob = new Blob([exportAllDataJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `WarrantyWise-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="border-b border-slate-200 pb-4">
        <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-blue-600">
          <Settings className="h-4 w-4" />
          <span>Account preferences</span>
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
          Settings & Privacy
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Manage your account preferences, AI processing consent and personal warranty records.
        </p>
      </header>

      {demoActive && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
          <div className="space-y-1">
            <strong className="font-bold">Demo Presentation Mode is Active:</strong>
            <p>
              Account preferences cannot be saved while viewing sample demo data. To configure and
              persist AI processing consent for your personal account, please exit Demo Mode first.
            </p>
          </div>
        </div>
      )}

      {savedSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Preferences saved to your profile successfully.</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{saveError}</span>
        </div>
      )}

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <User className="h-4 w-4 text-blue-600" /> Account
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Name</div>
            <div className="mt-1 break-words text-sm font-semibold text-slate-900">
              {user.displayName || "Guest"}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Email</div>
            <div className="mt-1 break-words text-sm font-semibold text-slate-900">
              {user.email || "Not signed in"}
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-blue-600" /> Privacy & preferences
        </h2>
        <label className="flex items-start justify-between gap-4 rounded-xl bg-slate-50 p-4 cursor-pointer hover:bg-slate-100/70 transition-colors">
          <span>
            <span className="block text-sm font-semibold text-slate-900 flex items-center gap-2">
              <span>AI document and claim processing</span>
              {authLoading && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-normal">
                  <Loader2 className="w-3 h-3 animate-spin" /> Loading preferences...
                </span>
              )}
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-600">
              When enabled, documents you choose to scan and the claim details you submit are sent
              to the AI service to generate extraction or analysis. You can turn this off at any time.
            </span>
          </span>
          <input
            aria-label="Allow AI processing"
            type="checkbox"
            checked={consent}
            disabled={authLoading || isSaving}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-blue-600 cursor-pointer disabled:opacity-50"
          />
        </label>
        <label className="flex items-start justify-between gap-4 rounded-xl bg-slate-50 p-4 cursor-pointer hover:bg-slate-100/70 transition-colors">
          <span>
            <span className="block text-sm font-semibold text-slate-900">
              Email notifications preference
            </span>
            <span className="mt-1 block text-xs text-slate-600">
              Save your preference for future notification features.
            </span>
          </span>
          <input
            aria-label="Email notifications"
            type="checkbox"
            checked={emailAlerts}
            disabled={authLoading || isSaving}
            onChange={(e) => setEmailAlerts(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-blue-600 cursor-pointer disabled:opacity-50"
          />
        </label>
        <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold text-slate-900">Warranty expiry reminder</div>
            <div className="mt-1 text-xs text-slate-600">
              Choose how early the app should flag an approaching expiry.
            </div>
          </div>
          <select
            value={thresholdDays}
            disabled={authLoading || isSaving}
            onChange={(e) => setThresholdDays(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-50"
          >
            <option value={15}>15 days</option>
            <option value={30}>30 days</option>
            <option value={45}>45 days</option>
            <option value={60}>60 days</option>
            <option value={90}>90 days</option>
          </select>
        </div>
        <div className="flex justify-end">
          <button
            onClick={handleSavePreferences}
            disabled={isSaving || authLoading}
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2 cursor-pointer transition-colors"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isSaving ? "Saving..." : "Save preferences"}</span>
          </button>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <FileText className="h-4 w-4 text-blue-600" /> Your data
        </h2>
        <p className="text-sm leading-relaxed text-slate-600">
          Your saved products, warranty records and claim history are associated with your account.
          Uploaded documents are stored in cloud storage only when an upload completes successfully.
          A failed upload must not be treated as a permanent backup.
        </p>
        <button
          onClick={handleExportData}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-4 w-4" /> Export available account data
        </button>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Presentation demo</h2>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              demoActive ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"
            }`}
          >
            {demoActive ? "Active" : "Inactive"}
          </span>
        </div>
        <p className="text-sm text-slate-600">
          Demo records are for presentation only and must remain separate from your account records.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleToggleDemo}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {demoActive ? <PowerOff className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {demoActive ? "Exit demo mode" : "Start demo mode"}
          </button>
          {demoActive && (
            <button
              onClick={handleResetDemo}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" /> Reset demo records
            </button>
          )}
        </div>
      </section>

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        WarrantyWise AI provides document organisation and AI-assisted information. Warranty
        decisions remain with the manufacturer or warranty provider.
      </p>
    </div>
  );
};
