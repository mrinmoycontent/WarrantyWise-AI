/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { Download, FileText, Loader2, ShieldAlert, X, CheckCircle2 } from "lucide-react";
import { generateClaimReportPdf, type ClaimReportData } from "../utils/claimReportPdf.ts";

interface ClaimReportPreviewModalProps {
  report: ClaimReportData | null;
  onClose: () => void;
}

export const ClaimReportPreviewModal: React.FC<ClaimReportPreviewModalProps> = ({
  report,
  onClose,
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedOnce, setExportedOnce] = useState(false);

  if (!report) return null;

  const handleDownloadPdf = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setExportError(null);
    setExportedOnce(false);
    try {
      const pdfBytes = await generateClaimReportPdf(report);
      const blob = new Blob([pdfBytes.slice().buffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const safeName = report.productNameAndBrand
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 48) || "Claim_Report";
      const link = document.createElement("a");
      link.href = url;
      link.download = `WarrantyWise_Claim_Report_${safeName}_${report.generatedDateDisplay}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      setExportedOnce(true);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Could not generate Claim Report PDF."
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Claim Report PDF Preview"
      className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-[#F7F7F5] rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-[#D8D5CE]">
        {/* Modal Chrome Header */}
        <div className="bg-white border-b border-[#D8D5CE] px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0B132B] text-white flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#0B132B] truncate">
                Claim Report PDF Preview
              </h2>
              <p className="text-[11px] text-slate-500">
                Review structured report contents before downloading your A4 PDF document.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 cursor-pointer"
            aria-label="Close report preview"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Paper Sheet Preview */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="bg-white rounded-xl border border-[#D8D5CE] shadow-xs overflow-hidden max-w-2xl mx-auto">
            {/* Dark Navy PDF Masthead */}
            <div className="bg-[#0B132B] text-white px-6 py-5">
              <div className="text-[10px] font-semibold uppercase tracking-widest text-[#2DD4BF]">
                Structured Consumer Claim Packet
              </div>
              <h3 className="text-base sm:text-lg font-bold mt-1">{report.reportTitle}</h3>
              <div className="mt-1.5 text-[11px] text-slate-300 font-mono flex flex-wrap gap-x-4 gap-y-1">
                <span>Generated: {report.generatedDateDisplay}</span>
                <span>Claim ID: {report.claimId}</span>
                <span>Status: {report.claimStatusLabel}</span>
              </div>
            </div>

            <div className="p-6 space-y-6 text-xs text-slate-700 leading-relaxed">
              {/* 1. Product, Purchase & Claim Summary */}
              <section className="space-y-2.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] border-b border-[#E4E2DD] pb-1.5">
                  1. Product, Purchase &amp; Claim Summary
                </h4>
                <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
                  <div>
                    <dt className="text-[11px] font-semibold text-slate-500">Product &amp; Brand</dt>
                    <dd className="font-semibold text-[#0B132B]">{report.productNameAndBrand}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold text-slate-500">Model &amp; Serial / IMEI</dt>
                    <dd className="font-mono text-[#0B132B]">
                      {report.modelNumber} · {report.serialNumber}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold text-slate-500">Purchase Date &amp; Price</dt>
                    <dd className="font-mono text-[#0B132B]">
                      {report.purchaseDate} · {report.purchasePriceDisplay}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold text-slate-500">Retailer / Seller</dt>
                    <dd className="text-[#0B132B]">{report.retailer}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold text-slate-500">Claim Created</dt>
                    <dd className="font-mono text-[#0B132B]">{report.claimCreatedDate}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold text-slate-500">Claim Status</dt>
                    <dd className="font-semibold text-[#0B132B]">{report.claimStatusLabel}</dd>
                  </div>
                </dl>
              </section>

              {/* 2. Warranty Period & Coverage Summary */}
              <section className="space-y-2.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] border-b border-[#E4E2DD] pb-1.5">
                  2. Warranty Period &amp; Coverage Summary
                </h4>
                <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
                  <div>
                    <dt className="text-[11px] font-semibold text-slate-500">Warranty Provider</dt>
                    <dd className="font-semibold text-[#0B132B]">{report.warrantyProvider}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold text-slate-500">Warranty Dates (Start → Expiry)</dt>
                    <dd className="font-mono text-[#0B132B]">
                      {report.warrantyStartDate} → {report.warrantyExpiryDate}
                    </dd>
                  </div>
                </dl>
                <ul className="list-disc pl-4 space-y-1 text-slate-700">
                  {report.coverageSummary.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </section>

              {/* 3. Reported Issue */}
              <section className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] border-b border-[#E4E2DD] pb-1.5">
                  3. Reported Defect &amp; Symptoms
                </h4>
                <div>
                  <span className="font-semibold text-[#0B132B]">Date Manifested:</span>{" "}
                  <span className="font-mono">{report.problemDate}</span>
                </div>
                {report.symptoms.length > 0 && (
                  <div>
                    <span className="font-semibold text-[#0B132B]">Symptoms:</span>{" "}
                    {report.symptoms.join(", ")}
                  </div>
                )}
                <p className="p-3 rounded-lg bg-[#FAF9F6] border border-[#E4E2DD] text-slate-800">
                  {report.reportedIssue}
                </p>
              </section>

              {/* 4. Generated Claim Letter */}
              <section className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] border-b border-[#E4E2DD] pb-1.5">
                  4. Formal Claim Letter
                </h4>
                <div className="text-[11px] space-y-0.5">
                  <div>
                    <strong className="text-[#0B132B]">Subject:</strong> {report.letterSubject}
                  </div>
                  <div>
                    <strong className="text-[#0B132B]">Recipient:</strong> {report.letterRecipient}
                  </div>
                </div>
                <pre className="p-4 rounded-lg bg-[#FAF9F6] border border-[#E4E2DD] font-mono text-[11px] text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {report.letterBody}
                </pre>
                <div className="text-[11px]">
                  <strong className="text-[#0B132B]">Requested Resolution:</strong>{" "}
                  {report.requestedResolution}
                </div>
              </section>

              {/* 5. Supporting Document References */}
              <section className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0F766E] border-b border-[#E4E2DD] pb-1.5">
                  5. Supporting Document References (Separate Files)
                </h4>
                {report.supportingDocuments.length === 0 ? (
                  <p className="text-slate-500 italic">
                    No uploaded supporting documents linked to this product record.
                  </p>
                ) : (
                  <ul className="list-disc pl-4 space-y-1">
                    {report.supportingDocuments.map((doc, idx) => (
                      <li key={idx} className="font-mono text-[11px]">
                        {doc.fileName} — {doc.roleLabel} (Uploaded: {doc.uploadedAt})
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-white border-t border-[#D8D5CE] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs">
            {exportError ? (
              <span className="text-rose-700 font-medium flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                {exportError}
              </span>
            ) : exportedOnce ? (
              <span className="text-[#0F766E] font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                PDF Claim Report downloaded.
              </span>
            ) : (
              <span className="text-slate-500">
                Original uploaded invoices/policies remain separate from this summary PDF.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#D8D5CE] text-xs font-semibold text-slate-700 hover:bg-[#FAF9F6] cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={isExporting}
              className="px-4 py-2 rounded-lg bg-[#0B132B] hover:bg-[#162145] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isExporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{isExporting ? "Generating PDF..." : "Export Claim Report PDF"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
