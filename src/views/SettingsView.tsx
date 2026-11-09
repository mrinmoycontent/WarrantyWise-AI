/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  Settings,
  ShieldCheck,
  Download,
  Trash2,
  RotateCcw,
  Lock,
  User,
  CheckCircle2,
  AlertTriangle,
  Play,
  PowerOff,
  Info,
  Cloud,
  Database,
  Server,
  RefreshCw,
} from "lucide-react";
import { testConnection, auth } from "../services/firebase.ts";
import {
  exportAllDataJson,
  resetToDemoData,
  wipeAllUserData,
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

export const SettingsView: React.FC<SettingsViewProps> = ({ user, onNavigate }) => {
  const [consent, setConsent] = useState(user.consentAiProcessing);
  const [emailAlerts, setEmailAlerts] = useState(user.emailNotifications);
  const [thresholdDays, setThresholdDays] = useState(user.expiryAlertThresholdDays || 45);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [demoActive, setDemoActive] = useState(isDemoModeActive());
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<{
    ok: boolean;
    message: string;
    timestamp?: string;
  } | null>(null);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setConnectionStatus(null);
    const start = performance.now();
    try {
      const ok = await testConnection();
      const latency = Math.round(performance.now() - start);
      if (ok) {
        setConnectionStatus({
          ok: true,
          message: `Cloud Firestore online and responsive (latency: ${latency}ms)`,
          timestamp: new Date().toLocaleTimeString(),
        });
      } else {
        setConnectionStatus({
          ok: false,
          message: "Firestore connection test returned unverified.",
          timestamp: new Date().toLocaleTimeString(),
        });
      }
    } catch (err: unknown) {
      setConnectionStatus({
        ok: false,
        message: err instanceof Error ? err.message : "Connection error.",
        timestamp: new Date().toLocaleTimeString(),
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSavePreferences = () => {
    const updated: UserProfile = {
      ...user,
      consentAiProcessing: consent,
      emailNotifications: emailAlerts,
      expiryAlertThresholdDays: Number(thresholdDays),
    };
    saveUserProfile(updated);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2500);
  };

  const handleToggleDemo = () => {
    const nextState = !demoActive;
    setDemoMode(nextState);
    setDemoActive(nextState);
  };

  const handleExportData = () => {
    const jsonStr = exportAllDataJson();
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `WarrantyWise_Vault_Backup_${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleResetDemo = () => {
    if (confirm("Reset presentation sample records? This will reseed the demo dataset.")) {
      resetToDemoData();
      setDemoMode(true);
      setDemoActive(true);
    }
  };

  const handleWipeAccount = () => {
    if (
      confirm(
        "CRITICAL: Wipe all local data and reset account? This permanently removes all registered products, documents, and claim history."
      )
    ) {
      wipeAllUserData();
      window.location.reload();
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto space-y-8">
      {/* Page Header */}
      <div className="pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
          <Settings className="w-4 h-4" />
          <span>Account Preferences & Data Sovereign Governance</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
          Settings & Privacy Controls
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl leading-relaxed">
          Manage AI processing consent, export your product documentation vault, configure expiration alerts, or switch presentation Demo Mode.
        </p>
      </div>

      {savedSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Privacy preferences updated successfully.</span>
        </div>
      )}

      {/* Presentation Demo Mode (Requirement 7) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <span className="text-base">🎭</span>
            <span>Presentation Demo Mode</span>
          </h3>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
              demoActive ? "bg-amber-100 text-amber-900 border border-amber-300" : "bg-slate-100 text-slate-600"
            }`}
          >
            {demoActive ? "Active" : "Inactive (Real Records)"}
          </span>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed">
          Demo Mode provisions isolated presentation sample records showcasing Active, Expiring Soon, Expired, and Pending Verification statuses. Real user records are strictly separated and are never overwritten or mixed with demo data.
        </p>

        <div className="pt-2 flex flex-wrap items-center gap-3">
          <button
            onClick={handleToggleDemo}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer border ${
              demoActive
                ? "bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100"
                : "bg-blue-600 text-white border-blue-600 hover:bg-blue-700 shadow-sm"
            }`}
          >
            {demoActive ? (
              <>
                <PowerOff className="w-4 h-4 text-amber-700" />
                <span>Exit Demo Mode (Return to Private User Records)</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Launch Presentation Demo Mode</span>
              </>
            )}
          </button>

          {demoActive && (
            <button
              onClick={handleResetDemo}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold border border-slate-300 flex items-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-slate-600" />
              <span>Reseed Demo Records</span>
            </button>
          )}
        </div>
      </div>

      {/* User Profile Info */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <User className="w-4 h-4 text-blue-600" />
          <span>Active User Profile</span>
        </h3>

        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-400 block mb-0.5">Account Display Name</span>
            <span className="font-semibold text-slate-900">{user.displayName}</span>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-slate-400 block mb-0.5">Authenticated Email</span>
            <span className="font-mono text-slate-900">{user.email}</span>
          </div>
        </div>
      </div>

      {/* Firebase Cloud Infrastructure & Firestore Health */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Cloud className="w-4 h-4 text-blue-600" />
              <span>Firebase Cloud Architecture & Persistence Status</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Production Google Cloud infrastructure hosting encrypted user records and storage.
            </p>
          </div>

          <button
            onClick={handleTestConnection}
            disabled={testingConnection}
            className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-center border border-slate-300"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testingConnection ? "animate-spin text-blue-600" : ""}`} />
            <span>{testingConnection ? "Testing Ping..." : "Test Firestore Ping"}</span>
          </button>
        </div>

        {connectionStatus && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              connectionStatus.ok
                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                : "bg-rose-50 border-rose-200 text-rose-900"
            }`}
          >
            {connectionStatus.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <div className="flex-1 font-medium">{connectionStatus.message}</div>
            {connectionStatus.timestamp && (
              <span className="text-[10px] text-slate-400 font-mono">{connectionStatus.timestamp}</span>
            )}
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <span className="text-slate-400 text-[11px] block font-medium">Google Cloud Project</span>
            <span className="font-mono font-semibold text-slate-900 break-all text-[11px]">
              project-bee60241-86c9-44fa-aee
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <span className="text-slate-400 text-[11px] block font-medium">Firestore Database ID</span>
            <span className="font-mono font-semibold text-slate-900 break-all text-[11px]">
              ai-studio-warrantywiseai-df59ab7b-c19e-462a-b6dc-ff3150828e71
            </span>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1 sm:col-span-2 lg:col-span-1">
            <span className="text-slate-400 text-[11px] block font-medium">Cloud Storage Bucket</span>
            <span className="font-mono font-semibold text-slate-900 break-all text-[11px]">
              project-bee60241-86c9-44fa-aee.firebasestorage.app
            </span>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 text-xs space-y-2 text-slate-700">
          <div className="font-bold text-blue-950 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-600" />
            <span>Zero-Trust Owner Isolation Rules Deployed</span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-600">
            Cloud Firestore security rules enforce strict user-isolated read/write permissions at{" "}
            <code className="font-mono text-blue-800 bg-blue-100/70 px-1 py-0.5 rounded">/users/&#123;userId&#125;/*</code>. Unauthenticated access and cross-tenant reads are systematically rejected.
          </p>
        </div>
      </div>

      {/* AI Processing & Privacy Controls (MODULE 4) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Lock className="w-4 h-4 text-blue-600" />
          <span>AI Processing & Consent (Privacy Constitution)</span>
        </h3>

        <div className="space-y-4 text-xs">
          <div className="flex items-start justify-between gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <div className="font-bold text-slate-900">
                Gemini Multimodal Processing Consent
              </div>
              <p className="text-slate-500 mt-0.5 leading-relaxed">
                Allow WarrantyWise AI to transmit uploaded receipt images and claim details to server-side Gemini 3.8 Flash for OCR extraction and clause diagnosis.
              </p>
            </div>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-1 w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
            />
          </div>

          <div className="flex items-start justify-between gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <div className="font-bold text-slate-900">
                Proactive Expiration Reminder Threshold
              </div>
              <p className="text-slate-500 mt-0.5 leading-relaxed">
                Number of days prior to manufacturer warranty conclusion to flag an urgent in-app alert.
              </p>
            </div>
            <select
              value={thresholdDays}
              onChange={(e) => setThresholdDays(parseInt(e.target.value) || 45)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 font-semibold text-slate-900 bg-white"
            >
              <option value="15">15 Days Before</option>
              <option value="30">30 Days Before</option>
              <option value="45">45 Days Before (Recommended)</option>
              <option value="60">60 Days Before</option>
              <option value="90">90 Days Before</option>
            </select>
          </div>

          <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 text-blue-900 text-xs space-y-1.5">
            <div className="font-bold">Third-Party AI Policy Statement:</div>
            <p className="text-slate-600 leading-relaxed">
              API requests are dispatched via our backend proxy using private server credentials. We do not expose API keys to browser clients. In accordance with enterprise AI policies, data transmitted through paid enterprise Gemini endpoints is not used to train foundational models.
            </p>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              onClick={handleSavePreferences}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg transition-colors cursor-pointer"
            >
              Save Privacy Settings
            </button>
          </div>
        </div>
      </div>

      {/* Data Management & Export */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Download className="w-4 h-4 text-slate-700" />
          <span>Data Portability & Sovereign Export</span>
        </h3>

        <p className="text-xs text-slate-600 leading-relaxed">
          Download your complete warranty vault, including registered products, clause extractions, and claim records as machine-readable JSON.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            onClick={handleExportData}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export Complete Vault (JSON)</span>
          </button>
        </div>
      </div>

      {/* Dangerous Account Purge */}
      <div className="bg-rose-50/60 border border-rose-200 rounded-2xl p-6 shadow-xs space-y-3">
        <h3 className="text-sm font-bold text-rose-900 flex items-center gap-2">
          <Trash2 className="w-4 h-4 text-rose-600" />
          <span>Danger Zone: Purge Records & Delete Account</span>
        </h3>
        <p className="text-xs text-rose-800 leading-relaxed">
          Permanently wipes all product registrations, uploaded invoice images, warranty records, and filed claims from this browser session.
        </p>
        <button
          onClick={handleWipeAccount}
          className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
        >
          Wipe All Vault Records
        </button>
      </div>
    </div>
  );
};
