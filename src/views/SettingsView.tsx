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
  Trash2,
  Scale,
} from "lucide-react";
import {
  exportAllDataJson,
  resetToDemoData,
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

export const SettingsView: React.FC<SettingsViewProps> = ({ user, onNavigate }) => {
  const { updateProfile, deleteAccount, isAuthenticated, loading: authLoading } = useAuth();
  const [consent, setConsent] = useState(user.consentAiProcessing);
  const [emailAlerts, setEmailAlerts] = useState(user.emailNotifications);
  const [thresholdDays, setThresholdDays] = useState(user.expiryAlertThresholdDays || 30);
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [demoActive, setDemoActive] = useState(isDemoModeActive());
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);

  // Account & Data Deletion State
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [needsPasswordReauth, setNeedsPasswordReauth] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);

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
        "Demo Presentation Mode is active. Exit Demo Mode first to update your personal account settings."
      );
      return;
    }

    setIsSaving(true);
    try {
      await updateProfile({
        consentAiProcessing: consent,
        emailNotifications: emailAlerts,
        expiryAlertThresholdDays: Number(thresholdDays),
      });
      setSavedSuccess(true);
      window.setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to save preferences. Check your connection and try again.";
      setSaveError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleDemo = () => {
    const next = !demoActive;
    setDemoMode(next);
    setDemoActive(next);
    setConfirmResetDemo(false);
  };

  const handleResetDemo = () => {
    resetToDemoData();
    setDemoMode(true);
    setDemoActive(true);
    setConfirmResetDemo(false);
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

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDeletingAccount || deleteConfirmText.trim() !== "DELETE") return;
    setIsDeletingAccount(true);
    setDeleteAccountError(null);

    try {
      await deleteAccount(needsPasswordReauth ? reauthPassword : undefined);
      setDeleteDialogOpen(false);
      setDeleteConfirmText("");
      setReauthPassword("");
      setNeedsPasswordReauth(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not delete account.";
      if (msg === "REAUTH_PASSWORD_REQUIRED") {
        setNeedsPasswordReauth(true);
        setDeleteAccountError("Enter your current password to confirm permanent account deletion.");
      } else {
        setDeleteAccountError(msg);
      }
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#D8D5CE] pb-4">
        <div>
          <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-[#0F766E]">
            <Settings className="h-3.5 w-3.5" />
            <span>Account Governance</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B132B] sm:text-3xl">
            Settings &amp; Privacy
          </h1>
          <p className="mt-1 max-w-2xl text-xs sm:text-sm text-slate-600">
            Manage AI processing consent, reminder timing, portable data exports, and permanent account erasure.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate("legal")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8D5CE] bg-white px-3 py-2 text-xs font-semibold text-[#0B132B] hover:bg-[#FAF9F6] cursor-pointer shrink-0"
        >
          <Scale className="w-3.5 h-3.5 text-[#0F766E]" />
          <span>Privacy Policy &amp; Terms</span>
        </button>
      </header>

      {demoActive && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
          <div className="space-y-1">
            <strong className="font-semibold">Demo Presentation Mode is Active:</strong>
            <p>
              Account preferences and deletion are disabled while inspecting sample demo data. Exit Demo Mode first to configure your real account.
            </p>
          </div>
        </div>
      )}

      {savedSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs sm:text-sm text-teal-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
          <span>Preferences saved to your profile successfully.</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs sm:text-sm text-rose-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Account Identity */}
      <section className="space-y-3 rounded-xl border border-[#D8D5CE] bg-white p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#0B132B] uppercase tracking-wider">
          <User className="h-4 w-4 text-[#0F766E]" />
          <span>Account Identity</span>
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg bg-[#FAF9F6] border border-[#E4E2DD] p-3">
            <div className="text-[11px] font-medium text-slate-500">Display Name</div>
            <div className="mt-1 break-words text-sm font-semibold text-[#0B132B]">
              {user.displayName || "Guest"}
            </div>
          </div>
          <div className="rounded-lg bg-[#FAF9F6] border border-[#E4E2DD] p-3">
            <div className="text-[11px] font-medium text-slate-500">Email</div>
            <div className="mt-1 break-words text-sm font-semibold text-[#0B132B]">
              {user.email || "Not signed in"}
            </div>
          </div>
        </div>
      </section>

      {/* Privacy & AI Consent */}
      <section className="space-y-4 rounded-xl border border-[#D8D5CE] bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#0B132B] uppercase tracking-wider">
            <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
            <span>AI Consent &amp; Preferences</span>
          </h2>
          <button
            type="button"
            onClick={() => onNavigate("legal")}
            className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
          >
            Read AI Processing Disclosure
          </button>
        </div>

        <label className="flex items-start justify-between gap-4 rounded-lg border border-[#E4E2DD] bg-[#FAF9F6] p-4 cursor-pointer hover:bg-[#F3F1EC] transition-colors">
          <span>
            <span className="flex items-center gap-2 text-sm font-semibold text-[#0B132B]">
              <span>AI document and claim processing (Opt-In)</span>
              {authLoading && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-normal">
                  <Loader2 className="w-3 h-3 animate-spin" /> Loading preferences...
                </span>
              )}
            </span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-600">
              Off by default. When enabled, documents you scan and issue descriptions you submit are processed via Google Gemini API through our authenticated backend. Claim Copilot masks incidental phone, email, and ID patterns in text prompts; uploaded invoice images/PDFs are sent intact for extraction. Withdraw consent anytime.
            </span>
          </span>
          <input
            aria-label="Allow AI processing"
            type="checkbox"
            checked={consent}
            disabled={authLoading || isSaving}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[#0F766E] cursor-pointer disabled:opacity-50"
          />
        </label>

        <label className="flex items-start justify-between gap-4 rounded-lg border border-[#E4E2DD] bg-[#FAF9F6] p-4 cursor-pointer hover:bg-[#F3F1EC] transition-colors">
          <span>
            <span className="block text-sm font-semibold text-[#0B132B]">
              Email notifications preference
            </span>
            <span className="mt-1 block text-xs text-slate-600">
              Stores your preference flag for future email delivery integrations (reminders currently appear in-app).
            </span>
          </span>
          <input
            aria-label="Email notifications"
            type="checkbox"
            checked={emailAlerts}
            disabled={authLoading || isSaving}
            onChange={(e) => setEmailAlerts(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[#0F766E] cursor-pointer disabled:opacity-50"
          />
        </label>

        <div className="flex flex-col gap-2 rounded-lg border border-[#E4E2DD] bg-[#FAF9F6] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold text-[#0B132B]">Warranty expiry reminder window</div>
            <div className="mt-1 text-xs text-slate-600">
              Controls how many days before expiration a product is flagged as Expiring Soon.
            </div>
          </div>
          <select
            aria-label="Warranty expiry threshold days"
            value={thresholdDays}
            disabled={authLoading || isSaving}
            onChange={(e) => setThresholdDays(Number(e.target.value))}
            className="rounded-lg border border-[#D8D5CE] bg-white px-3 py-2 text-sm text-[#0B132B] disabled:opacity-50"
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
            type="button"
            onClick={handleSavePreferences}
            disabled={isSaving || authLoading}
            className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 flex items-center gap-2 cursor-pointer transition-colors"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isSaving ? "Saving..." : "Save preferences"}</span>
          </button>
        </div>
      </section>

      {/* Portable Data Export */}
      <section className="space-y-3 rounded-xl border border-[#D8D5CE] bg-white p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#0B132B] uppercase tracking-wider">
          <FileText className="h-4 w-4 text-[#0F766E]" />
          <span>Data Portability</span>
        </h2>
        <p className="text-xs sm:text-sm leading-relaxed text-slate-600">
          Export your structured product registry, warranty records, document metadata, claims, and service logs as a JSON archive. Uploaded binary files reside in private cloud storage when uploaded while signed in.
        </p>
        <button
          type="button"
          onClick={handleExportData}
          className="inline-flex items-center gap-2 rounded-lg border border-[#D8D5CE] bg-[#FAF9F6] px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B132B] hover:bg-slate-100 cursor-pointer"
        >
          <Download className="h-4 w-4 text-[#0F766E]" />
          <span>Export available account data</span>
        </button>
      </section>

      {/* Presentation Demo Mode */}
      <section className="space-y-3 rounded-xl border border-[#D8D5CE] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#0B132B] uppercase tracking-wider">
            Presentation Demo Sandbox
          </h2>
          <span
            className={`rounded-md px-2.5 py-0.5 text-xs font-semibold border ${
              demoActive
                ? "bg-amber-50 text-amber-900 border-amber-300"
                : "bg-[#FAF9F6] text-slate-600 border-[#E4E2DD]"
            }`}
          >
            {demoActive ? "Active" : "Inactive"}
          </span>
        </div>
        <p className="text-xs sm:text-sm text-slate-600">
          Demo records use isolated browser-only fixtures for walkthroughs and are strictly separated from authenticated user records.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleDemo}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D8D5CE] px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B132B] hover:bg-[#FAF9F6] cursor-pointer"
          >
            {demoActive ? <PowerOff className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            <span>{demoActive ? "Exit demo mode" : "Start demo mode"}</span>
          </button>

          {demoActive && !confirmResetDemo && (
            <button
              type="button"
              onClick={() => setConfirmResetDemo(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D8D5CE] px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-[#FAF9F6] cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset demo records</span>
            </button>
          )}

          {demoActive && confirmResetDemo && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs">
              <span className="font-medium text-amber-950">Restore default demo data?</span>
              <button
                type="button"
                onClick={handleResetDemo}
                className="font-bold text-amber-900 underline cursor-pointer"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetDemo(false)}
                className="text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Account & Data Erasure */}
      <section className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/30 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-rose-900 uppercase tracking-wider">
            <Trash2 className="h-4 w-4 text-rose-700" />
            <span>Account &amp; Data Deletion</span>
          </h2>
        </div>
        <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
          Permanently delete your account, including uploaded files in cloud storage, Firestore products, warranties, claims, documents, service logs, notifications, and your authentication credentials. Consider exporting a JSON backup first.
        </p>

        {!isAuthenticated || demoActive ? (
          <div className="text-xs text-slate-500">
            {demoActive
              ? "Exit Demo Mode and sign in to a real account to delete account records."
              : "Sign in to an authenticated account to delete cloud records and credentials."}
          </div>
        ) : !deleteDialogOpen ? (
          <button
            type="button"
            onClick={() => {
              setDeleteDialogOpen(true);
              setDeleteConfirmText("");
              setReauthPassword("");
              setNeedsPasswordReauth(false);
              setDeleteAccountError(null);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            <span>Delete My Account &amp; Cloud Data</span>
          </button>
        ) : (
          <form onSubmit={handleDeleteAccount} className="space-y-3 rounded-lg border border-rose-300 bg-white p-4 text-xs">
            <div className="font-bold text-rose-900">
              Confirm permanent deletion for {user.email || user.displayName}
            </div>
            <p className="text-slate-600">
              Type <span className="font-mono font-bold text-rose-800">DELETE</span> to permanently erase your products, warranties, documents, claims, and authentication record. This cannot be undone.
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type DELETE to confirm"
              aria-label="Type DELETE to confirm account deletion"
              className="w-full max-w-xs px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900"
            />
            {needsPasswordReauth && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Current Password (required for re-authentication)
                </label>
                <input
                  type="password"
                  required
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  className="w-full max-w-xs px-3 py-2 rounded-lg border border-slate-300 text-slate-900"
                />
              </div>
            )}
            {deleteAccountError && (
              <div role="alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
                {deleteAccountError}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={deleteConfirmText.trim() !== "DELETE" || isDeletingAccount}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {isDeletingAccount && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isDeletingAccount ? "Deleting Account..." : "Permanently Delete Account"}</span>
              </button>
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => setDeleteDialogOpen(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        WarrantyWise AI provides document organization and AI-assisted draft preparation. Final warranty eligibility decisions rest with the manufacturer or warranty provider.
      </p>
    </div>
  );
};
