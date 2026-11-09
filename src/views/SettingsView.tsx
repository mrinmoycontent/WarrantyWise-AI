/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  Settings,
  ShieldCheck,
  Download,
  User,
  CheckCircle2,
  Play,
  PowerOff,
  RotateCcw,
  FileText,
} from "lucide-react";
import {
  exportAllDataJson,
  resetToDemoData,
  saveUserProfile,
  isDemoModeActive,
  setDemoMode,
} from "../services/storageService.ts";
import type { UserProfile } from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface SettingsViewProps {
  user: UserProfile;
  onNavigate: (view: NavView) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ user }) => {
  const [consent, setConsent] = useState(user.consentAiProcessing);
  const [emailAlerts, setEmailAlerts] = useState(user.emailNotifications);
  const [thresholdDays, setThresholdDays] = useState(user.expiryAlertThresholdDays || 30);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [demoActive, setDemoActive] = useState(isDemoModeActive());

  const handleSavePreferences = () => {
    saveUserProfile({
      ...user,
      consentAiProcessing: consent,
      emailNotifications: emailAlerts,
      expiryAlertThresholdDays: Number(thresholdDays),
    });
    setSavedSuccess(true);
    window.setTimeout(() => setSavedSuccess(false), 2500);
  };

  const handleToggleDemo = () => {
    const next = !demoActive;
    setDemoMode(next);
    setDemoActive(next);
  };

  const handleResetDemo = () => {
    if (window.confirm("Reset the presentation sample records? Your real account records will not be changed.")) {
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
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">Settings & Privacy</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Manage your account preferences, AI processing consent and personal warranty records.
        </p>
      </header>

      {savedSuccess && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="h-4 w-4" />
          Preferences saved.
        </div>
      )}

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <User className="h-4 w-4 text-blue-600" /> Account
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Name</div>
            <div className="mt-1 break-words text-sm font-semibold text-slate-900">{user.displayName || "Guest"}</div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Email</div>
            <div className="mt-1 break-words text-sm font-semibold text-slate-900">{user.email || "Not signed in"}</div>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <ShieldCheck className="h-4 w-4 text-blue-600" /> Privacy & preferences
        </h2>
        <label className="flex items-start justify-between gap-4 rounded-xl bg-slate-50 p-4">
          <span>
            <span className="block text-sm font-semibold text-slate-900">AI document and claim processing</span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-600">
              When enabled, documents you choose to scan and the claim details you submit are sent to the AI service to generate extraction or analysis. You can turn this off at any time.
            </span>
          </span>
          <input aria-label="Allow AI processing" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-blue-600" />
        </label>
        <label className="flex items-start justify-between gap-4 rounded-xl bg-slate-50 p-4">
          <span>
            <span className="block text-sm font-semibold text-slate-900">Email notifications preference</span>
            <span className="mt-1 block text-xs text-slate-600">Save your preference for future notification features.</span>
          </span>
          <input aria-label="Email notifications" type="checkbox" checked={emailAlerts} onChange={(e) => setEmailAlerts(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-blue-600" />
        </label>
        <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold text-slate-900">Warranty expiry reminder</div>
            <div className="mt-1 text-xs text-slate-600">Choose how early the app should flag an approaching expiry.</div>
          </div>
          <select value={thresholdDays} onChange={(e) => setThresholdDays(Number(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
            <option value={15}>15 days</option>
            <option value={30}>30 days</option>
            <option value={45}>45 days</option>
            <option value={60}>60 days</option>
            <option value={90}>90 days</option>
          </select>
        </div>
        <div className="flex justify-end">
          <button onClick={handleSavePreferences} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">Save preferences</button>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <FileText className="h-4 w-4 text-blue-600" /> Your data
        </h2>
        <p className="text-sm leading-relaxed text-slate-600">
          Your saved products, warranty records and claim history are associated with your account. Uploaded documents are stored in cloud storage only when an upload completes successfully. A failed upload must not be treated as a permanent backup.
        </p>
        <button onClick={handleExportData} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <Download className="h-4 w-4" /> Export available account data
        </button>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Presentation demo</h2>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${demoActive ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
            {demoActive ? "Active" : "Inactive"}
          </span>
        </div>
        <p className="text-sm text-slate-600">Demo records are for presentation only and must remain separate from your account records.</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleToggleDemo} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            {demoActive ? <PowerOff className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {demoActive ? "Exit demo mode" : "Start demo mode"}
          </button>
          {demoActive && (
            <button onClick={handleResetDemo} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              <RotateCcw className="h-4 w-4" /> Reset demo records
            </button>
          )}
        </div>
      </section>

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        WarrantyWise AI provides document organisation and AI-assisted information. Warranty decisions remain with the manufacturer or warranty provider.
      </p>
    </div>
  );
};
