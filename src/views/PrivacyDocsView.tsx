/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { Shield, FileText, Trash2, Cpu, Scale, Mail, ArrowRight } from "lucide-react";
import type { NavView } from "../components/Sidebar.tsx";

interface PrivacyDocsViewProps {
  onNavigate: (view: NavView) => void;
}

type DocTab = "privacy" | "terms" | "retention" | "ai" | "india";

export const PrivacyDocsView: React.FC<PrivacyDocsViewProps> = ({ onNavigate }) => {
  const [activeTab, setActiveTab] = useState<DocTab>("privacy");

  const tabs: Array<{ id: DocTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "privacy", label: "Privacy Policy", icon: Shield },
    { id: "ai", label: "AI Processing Disclosure", icon: Cpu },
    { id: "retention", label: "Retention & Deletion", icon: Trash2 },
    { id: "terms", label: "Terms of Service", icon: FileText },
    { id: "india", label: "Indian Legal Readiness", icon: Scale },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#D8D5CE] pb-5">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#0F766E]">
            Trust, Governance & Transparency
          </div>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[#0B132B]">
            Privacy Policy & Legal Disclosures
          </h1>
          <p className="mt-1 max-w-2xl text-xs sm:text-sm text-slate-600">
            Factual description of data collection, cloud storage, AI processing consent, user deletion workflows, and phased readiness under Indian data protection frameworks.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate("settings")}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D8D5CE] bg-white hover:bg-[#FAF9F6] text-xs font-semibold text-[#0B132B] cursor-pointer shrink-0"
        >
          <span>Manage Consent & Account Data</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </header>

      <div className="rounded-lg border border-amber-300 bg-amber-50/70 px-4 py-3 text-xs text-amber-950 leading-relaxed">
        <strong>Operator Disclosure Note (Pre-Sale MVP):</strong> Before commercial launch or customer onboarding, the acquiring operator must populate their registered legal entity name, registered office address, and designated Grievance Officer contact email below and have a qualified Indian advocate review final statutory wording.
      </div>

      {/* Horizontal Tab Bar */}
      <nav aria-label="Privacy and legal documents" className="flex items-center gap-1.5 overflow-x-auto border-b border-[#E4E2DD] pb-2 text-xs">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? "bg-[#0B132B] text-white"
                  : "text-slate-600 hover:bg-white hover:text-[#0B132B]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Legal Document Body */}
      <article className="bg-white rounded-xl border border-[#D8D5CE] p-6 sm:p-8 space-y-6 text-xs sm:text-sm text-slate-700 leading-relaxed">
        {activeTab === "privacy" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E2DD] pb-3">
              <h2 className="text-lg font-bold text-[#0B132B]">1. Privacy Policy (Operational Draft)</h2>
              <span className="text-[11px] font-mono text-slate-500">Draft Review Date: 2026-12-14</span>
            </div>

            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">1.1 Information Collected</h3>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>Account Profile Data:</strong> Display name, email address, Firebase UID, and preference flags (AI processing opt-in, email notification flag, expiry reminder threshold) provided when you sign in via Google OAuth or email/password authentication.
                </li>
                <li>
                  <strong>Product, Warranty & Service Records:</strong> Product names, brands, model numbers, serial numbers/IMEIs, retailer names, purchase prices, invoice/order numbers, warranty start/expiry dates, coverage clauses, claims drafts, and service logs you save.
                </li>
                <li>
                  <strong>Uploaded Documents:</strong> PDF, JPG, JPEG, PNG, or WEBP files you explicitly upload (invoices, receipts, warranty cards, policy booklets, service reports). Files are stored in private owner-scoped Firebase Storage paths only when cloud upload succeeds; unauthenticated real-user uploads are rejected.
                </li>
                <li>
                  <strong>Technical Logs:</strong> Transient server request diagnostics (request ID, HTTP status, model fallback telemetry, error codes) without raw private document bytes or private API keys.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">1.2 Purpose of Processing</h3>
              <p>
                Your data is processed solely to: (a) maintain your personal hardware & warranty registry; (b) compute warranty validity windows and in-app expiration reminders; (c) perform optional AI document field extraction and claim drafting when you opt in; and (d) authenticate access and protect records against unauthorized cross-account reads or writes. Data is <strong>not</strong> sold, rented, or used for third-party advertising.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">1.3 Third-Party Service Providers & Transfers</h3>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>Google Firebase (Authentication, Cloud Firestore, Cloud Storage):</strong> Stores account identity, structured product/warranty/claim metadata, and private uploaded files under owner-only security rules. Infrastructure regions depend on the configured Firebase/Google Cloud project.
                </li>
                <li>
                  <strong>Google Gemini API (Server-Side Proxy):</strong> Invoked through the Express backend only when authenticated AND after you enable <em>AI document and claim processing</em> in Settings & Privacy.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">1.4 Local Browser Cache &amp; Demo Mode</h3>
              <p>
                Signed-in users maintain per-UID browser cache keys (<code>localStorage</code>) strictly isolated from other accounts; signing out clears cached session records from the browser without removing cloud records. Demo Mode uses local-only illustrative fixtures separated completely from real user data.
              </p>
            </section>

            <section className="space-y-2 rounded-lg bg-[#FAF9F6] border border-[#E4E2DD] p-4">
              <h3 className="font-bold text-[#0B132B] flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#0F766E]" />
                <span>1.5 Grievance Officer & Privacy Contact</span>
              </h3>
              <p className="text-xs text-slate-600">
                Operator Entity: <span className="font-mono">[TO BE COMPLETED BY OPERATOR / BUYER BEFORE LAUNCH]</span>
                <br />
                Privacy / Grievance Email: <span className="font-mono">[privacy@operator-domain.example]</span>
                <br />
                Postal Address: <span className="font-mono">[Registered Business Address Placeholder]</span>
              </p>
            </section>
          </div>
        )}

        {activeTab === "ai" && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B132B] border-b border-[#E4E2DD] pb-3">
              2. AI Document & Claim Processing Disclosure
            </h2>
            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">2.1 Opt-In Requirement</h3>
              <p>
                AI processing is disabled by default (<code>consentAiProcessing = false</code>) for every new account. You can use manual product registration, date tracking, document storage, and warranty expiry tracking without enabling AI. Enabling or disabling AI processing takes effect immediately in Settings &amp; Privacy.
              </p>
            </section>
            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">2.2 Data Sent to Google Gemini &amp; Data Minimisation</h3>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>Document Extraction (<code>/api/extract-document</code>):</strong> The file you choose to scan is transmitted over HTTPS to the WarrantyWise backend and sent to Gemini to extract product, purchase, and explicitly printed warranty fields. Avoid uploading sensitive identity or unrelated financial documents. Buyer names are discarded (<code>customer_name = null</code>) by the server sanitizer rather than persisted into extraction history.
                </li>
                <li>
                  <strong>Claim Copilot &amp; Chat (<code>/api/claim-copilot</code>, <code>/api/chat-copilot</code>):</strong> Sends product/warranty identifiers and issue descriptions. Server-side PII minimisation masks incidental email addresses, phone numbers, Aadhaar/PAN-shaped identifiers, payment card sequences, and labeled residential addresses in free-text fields before prompt transmission, while retaining hardware model/serial numbers, dates, and symptom details required for accurate warranty drafts.
                </li>
              </ul>
            </section>
            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">2.3 Evidence Grounding & No Legal Guarantees</h3>
              <p>
                Extracted outputs categorize field support as High, Medium, Low Evidence, or Not Found. Invoices are never automatically converted into official manufacturer policy exclusions, and AI claim drafts require explicit human review and approval before copying or sending.
              </p>
            </section>
          </div>
        )}

        {activeTab === "retention" && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B132B] border-b border-[#E4E2DD] pb-3">
              3. Data Retention & Deletion Instructions
            </h2>
            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">3.1 Retention Periods</h3>
              <p>
                Structured warranty, product, document metadata, claim, and service records are retained in your Firebase account until you delete them or delete your account. Server runtime API logs are transient unless external hosting infrastructure retains access logs per platform retention configuration.
              </p>
            </section>
            <section className="space-y-2">
              <h3 className="font-bold text-[#0B132B]">3.2 Self-Service Deletion Controls</h3>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>Delete Individual Documents:</strong> Open any product in <em>Products & Warranties → Linked Documents</em> and select Remove Document. This deletes the cloud file in Firebase Storage, removes Firestore document metadata, and unlinks the reference from the product.
                </li>
                <li>
                  <strong>Delete Products & Warranties:</strong> Open <em>Products & Warranties → Delete Product</em>. Deletes the product and linked warranty record; you may choose whether to preserve or delete linked uploaded document files. Claim and service history are preserved by default unless separately cleared.
                </li>
                <li>
                  <strong>Delete Claims:</strong> Delete single claims or use <em>Clear Claims</em> in <em>Claims Vault</em> without erasing products or documents.
                </li>
                <li>
                  <strong>Delete Entire Account &amp; Associated Data:</strong> Open <em>Settings &amp; Privacy → Account &amp; Data Deletion</em>. Permanently deletes uploaded Storage objects, all Firestore subcollections (<code>products</code>, <code>warranties</code>, <code>claims</code>, <code>documents</code>, <code>services</code>, <code>notifications</code>), your <code>{"users/{uid}"}</code> profile, local browser cache, and your Firebase Auth user record (subject to recent re-authentication).
                </li>
              </ul>
            </section>
          </div>
        )}

        {activeTab === "terms" && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B132B] border-b border-[#E4E2DD] pb-3">
              4. Terms of Service (MVP Scope)
            </h2>
            <p>
              WarrantyWise AI is an evidence organization and consumer claim-preparation workspace. It does not provide legal representation, binding legal advice, or guaranteed manufacturer claim approval. Coverage decisions belong exclusively to the manufacturer, retailer, or warranty underwriter.
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>You are responsible for verifying extracted dates, serial numbers, and drafted letters before submitting any claim externally.</li>
              <li>Do not upload files containing unlawful content or documents you do not have authority to process.</li>
              <li>Service availability and AI quotas depend on upstream Firebase and Google Gemini API availability.</li>
            </ul>
          </div>
        )}

        {activeTab === "india" && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B132B] border-b border-[#E4E2DD] pb-3">
              5. Indian Privacy & Regulatory Readiness Assessment
            </h2>
            <p className="text-xs text-slate-600">
              Note: This technical assessment summarizes current architectural readiness and phased statutory commencement as of December 2026. It is not formal legal advice; operator-specific applicability must be verified with qualified Indian legal counsel.
            </p>
            <div className="overflow-x-auto border border-[#E4E2DD] rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#FAF9F6] border-b border-[#E4E2DD] text-[#0B132B]">
                  <tr>
                    <th className="p-3 font-semibold">Instrument</th>
                    <th className="p-3 font-semibold">Status (Dec 2026)</th>
                    <th className="p-3 font-semibold">Current Readiness & Remaining Steps</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E2DD]">
                  <tr>
                    <td className="p-3 font-semibold text-[#0B132B]">DPDP Act, 2023 &amp; DPDP Rules, 2025 (G.S.R. 846(E))</td>
                    <td className="p-3">Phased commencement: Phase 1 (Nov 13, 2025) &amp; Phase 2 Consent Manager framework (Nov 13, 2026) in force; Phase 3 substantive Data Fiduciary duties effective May 13, 2027.</td>
                    <td className="p-3">Opt-in AI consent (off by default), privacy &amp; AI disclosures, data minimisation, export, document deletion, and account erasure implemented. Before May 2027, operator must finalize legal entity/Grievance Officer details, breach notification SOPs, and multilingual notice support if targeting pan-India consumer scale.</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-semibold text-[#0B132B]">IT Act, 2000 (Sec. 43A) &amp; SPDI Rules, 2011</td>
                    <td className="p-3">In force during interim transition where sensitive personal data / reasonable security practices apply.</td>
                    <td className="p-3">Firebase Auth isolation, owner-only Firestore &amp; Storage rules, HTTPS transport, privacy policy publishing, and payment card / gov ID masking in AI prompts implemented. Audit logging &amp; formal ISO-aligned InfoSec policy recommended for commercial operation.</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-semibold text-[#0B132B]">CERT-In Directions, 2022</td>
                    <td className="p-3">In force for covered service providers / intermediaries / corporate entities.</td>
                    <td className="p-3">Application emits structured request telemetry without PII, but currently has no persistent 180-day security log warehouse or 6-hour incident alerting runbook; acquiring operator must configure hosting/Cloud Logging retention and NTP synchronization if in scope.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </article>
    </div>
  );
};
