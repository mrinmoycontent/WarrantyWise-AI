/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { Wrench, Plus, CheckCircle2, X, AlertTriangle, Loader2 } from "lucide-react";
import { saveServiceRecordAsync } from "../services/storageService.ts";
import { formatCurrencyAmount } from "../utils/currencies.ts";
import { formatProductDisplayName } from "../utils/productFormat.ts";
import type { ServiceRecord, ProductItem } from "../types/warranty.ts";
import type { NavView } from "../components/Sidebar.tsx";

interface ServiceHistoryViewProps {
  services: ServiceRecord[];
  products: ProductItem[];
  onNavigate: (view: NavView) => void;
}

export const ServiceHistoryView: React.FC<ServiceHistoryViewProps> = ({
  services,
  products,
  onNavigate,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [productId, setProductId] = useState(products.length > 0 ? products[0].id : "");
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().split("T")[0]);
  const [serviceProvider, setServiceProvider] = useState("");
  const [serviceType, setServiceType] = useState<ServiceRecord["serviceType"]>("repair");
  const [partsReplacedText, setPartsReplacedText] = useState("");
  const [cost, setCost] = useState(0);
  const [coveredUnderWarranty, setCoveredUnderWarranty] = useState(false);
  const [technicianNotes, setTechnicianNotes] = useState("");
  const [workOrderNumber, setWorkOrderNumber] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (products.length === 0) {
      setProductId("");
      return;
    }
    if (!products.some((p) => p.id === productId)) {
      setProductId(products[0].id);
    }
  }, [products, productId]);

  const getProduct = (prodId: string) => products.find((p) => p.id === prodId);

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const selectedProduct = getProduct(productId);
    if (!selectedProduct || !serviceProvider.trim()) return;

    setIsSubmitting(true);
    setSubmitError(null);

    const newRecord: ServiceRecord = {
      id: `serv_${Date.now()}`,
      productId,
      userId: selectedProduct.userId,
      serviceDate,
      serviceProvider: serviceProvider.trim(),
      serviceType,
      partsReplaced: partsReplacedText.split(",").map((s) => s.trim()).filter(Boolean),
      cost: Number(cost) || 0,
      currency: selectedProduct.currency || "INR",
      coveredUnderWarranty,
      technicianNotes,
      invoiceOrWorkOrderNumber: workOrderNumber,
      createdAt: new Date().toISOString(),
    };

    try {
      await saveServiceRecordAsync(newRecord);
      setModalOpen(false);
      // Reset form
      setServiceProvider("");
      setPartsReplacedText("");
      setCost(0);
      setWorkOrderNumber("");
      setTechnicianNotes("");
      setCoveredUnderWarranty(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not save service record. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-200 gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
            <Wrench className="w-4 h-4" />
            <span>Hardware Maintenance & Repair Ledger</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-950 tracking-tight">
            Service History & Work Orders
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Historical logs of technician interventions, swapped parts, calibrations, and invoice work orders.
          </p>
        </div>

        <button
          onClick={() => {
            setSubmitError(null);
            setModalOpen(true);
          }}
          disabled={products.length === 0}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Log Service Entry</span>
        </button>
      </div>

      {products.length === 0 && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-blue-900">
          <span>Register a product first before recording a maintenance or repair entry.</span>
          <button
            onClick={() => onNavigate("add-product")}
            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Product</span>
          </button>
        </div>
      )}

      {services.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs">
          <Wrench className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-900">No service history recorded</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Log routine calibrations, repairs, or warranty swaps to build an official service chain of custody.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {services.map((rec) => {
            const prod = getProduct(rec.productId);
            return (
              <div
                key={rec.id}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">
                      {prod?.name || "Removed product (historical record)"}
                    </span>
                    <span className="text-xs font-semibold capitalize bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                      {rec.serviceType}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    <span className="font-mono">{rec.serviceDate}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-700">{rec.serviceProvider}</span>
                  </div>
                </div>

                <div className="text-xs text-slate-700 leading-relaxed">
                  <strong>Technician Notes:</strong> {rec.technicianNotes}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <span>Parts Swapped:</span>
                    <span className="font-medium text-slate-800">
                      {rec.partsReplaced.length > 0 ? rec.partsReplaced.join(", ") : "None reported"}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`font-semibold px-2 py-0.5 rounded ${
                        rec.coveredUnderWarranty
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {rec.coveredUnderWarranty ? "Marked as covered (confirm with provider)" : `Out-of-pocket: ${formatCurrencyAmount(rec.cost, rec.currency)}`}
                    </span>
                    {rec.invoiceOrWorkOrderNumber && (
                      <span className="font-mono text-slate-400">
                        WO: {rec.invoiceOrWorkOrderNumber}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Service Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddService}
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <h3 className="font-bold text-base text-slate-900">Log Maintenance or Repair</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Product</label>
                <select
                  value={productId}
                  onChange={(e) => setProductId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-medium text-slate-900"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatProductDisplayName(p.brand, p.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Service Date</label>
                  <input
                    type="date"
                    value={serviceDate}
                    onChange={(e) => setServiceDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Service Type</label>
                  <select
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 capitalize"
                  >
                    <option value="repair">Repair</option>
                    <option value="inspection">Inspection</option>
                    <option value="replacement">Full Replacement</option>
                    <option value="maintenance">Preventative Maintenance</option>
                    <option value="recall">Manufacturer Recall</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Service Center / Provider</label>
                <input
                  type="text"
                  required
                  value={serviceProvider}
                  onChange={(e) => setServiceProvider(e.target.value)}
                  placeholder="e.g. Authorized Sony Repair Center, Best Buy Geek Squad"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Parts Swapped (comma separated)
                </label>
                <input
                  type="text"
                  value={partsReplacedText}
                  onChange={(e) => setPartsReplacedText(e.target.value)}
                  placeholder="e.g. Main logic board, Power regulator"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Technician Notes</label>
                <textarea
                  rows={3}
                  value={technicianNotes}
                  onChange={(e) => setTechnicianNotes(e.target.value)}
                  placeholder="Diagnostic details, tests conducted, or calibration remarks..."
                  className="w-full p-2.5 rounded-lg border border-slate-300"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="covCheck"
                  checked={coveredUnderWarranty}
                  onChange={(e) => setCoveredUnderWarranty(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor="covCheck" className="font-semibold text-slate-700 cursor-pointer">
                  Covered under warranty (no out-of-pocket consumer charge)
                </label>
              </div>
            </div>

            {submitError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSubmitting ? "Saving..." : "Save Record"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
