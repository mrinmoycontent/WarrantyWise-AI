/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import {
  Clock,
  ShieldAlert,
  AlertTriangle,
  PackageCheck,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
import type { SafeRecommendedAction } from "../types/warranty.ts";

interface SafeActionsViewProps {
  actions: SafeRecommendedAction[];
}

export const SafeActionsView: React.FC<SafeActionsViewProps> = ({ actions }) => {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-200 gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600" />
            <span>Safe & Practical Next Actions</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Defect-specific steps designed to safeguard your warranty standing and personal safety.
          </p>
        </div>
      </div>

      {/* Safety & RMA Mandates Notice */}
      <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950 space-y-2">
        <div className="flex items-center gap-2 font-bold text-amber-900">
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Core Safety & Return Shipping Rules:</span>
        </div>
        <ul className="list-disc pl-5 space-y-1 text-[11px] leading-relaxed text-amber-900/90">
          <li>
            <strong>No Unsafe Disassembly:</strong> Never open appliance casings, bypass safety cutoffs, or attempt high-voltage circuit testing. Unauthorized repairs void manufacturer coverage and risk electrical injury.
          </li>
          <li>
            <strong>No Return Shipping Before Authorization:</strong> Never ship defective units back until the manufacturer or retailer explicitly provides an official Return Merchandise Authorization (RMA) number or prepaid shipping label. Unsolicited shipments risk rejection or warehouse loss.
          </li>
        </ul>
      </div>

      {/* Actions List */}
      <div className="space-y-3">
        {actions.map((act) => (
          <div
            key={act.step}
            className="p-4 rounded-xl border border-slate-200 hover:border-slate-300 transition-all bg-slate-50/40 space-y-3 text-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center shrink-0 text-xs">
                  {act.step}
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">
                    {act.title}
                  </h4>
                  <p className="text-slate-600 mt-1 leading-relaxed text-xs">
                    {act.description}
                  </p>
                </div>
              </div>

              <div className="shrink-0 flex items-center gap-1.5">
                {act.urgency === "immediate" && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-100 text-rose-800">
                    Immediate Action
                  </span>
                )}
                {act.urgency === "standard" && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-slate-200 text-slate-700">
                    Standard
                  </span>
                )}
                {act.urgency === "optional" && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-blue-100 text-blue-700">
                    Optional
                  </span>
                )}
              </div>
            </div>

            {/* Safety Precaution Badge if present */}
            {act.safety_precaution && (
              <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <strong className="font-semibold">Safety Precaution:</strong> {act.safety_precaution}
                </div>
              </div>
            )}

            {/* RMA Precondition Badge if present */}
            {act.rma_dependent && (
              <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 flex items-start gap-2">
                <PackageCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <strong className="font-semibold">RMA Prerequisite:</strong> Do not dispatch unit for return or repair until provider officially issues an RMA number and shipping instructions.
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
