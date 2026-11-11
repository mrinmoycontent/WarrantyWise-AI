/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import type { WarrantyStatus, ClaimStatus, WarrantyValidity } from "../types/warranty.ts";

interface StatusBadgeProps {
  status: WarrantyStatus | ClaimStatus | WarrantyValidity | string;
  size?: "sm" | "md";
  policyVerified?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  size = "md",
  policyVerified = true,
}) => {
  const sizeClass = size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-xs";

  switch (status) {
    // Warranty statuses
    case "active":
    case "valid":
      if (!policyVerified) {
        return (
          <span className={`inline-flex items-center font-medium rounded-md bg-amber-50 text-amber-800 border border-amber-200/80 ${sizeClass}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mr-1.5"></span>
            Warranty Period Active — Policy Unverified
          </span>
        );
      }
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/60 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5"></span>
          Active Coverage
        </span>
      );
    case "expiring_soon":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-amber-50 text-amber-800 border border-amber-200/60 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mr-1.5"></span>
          Expiring Soon
        </span>
      );
    case "expired":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-slate-100 text-slate-700 border border-slate-200 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-slate-400 mr-1.5"></span>
          Expired
        </span>
      );
    case "pending_verification":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-purple-50 text-purple-700 border border-purple-200/70 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 mr-1.5"></span>
          Pending Verification
        </span>
      );
    case "unknown":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-slate-100 text-slate-600 border border-slate-200 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-slate-400 mr-1.5"></span>
          Unknown Status
        </span>
      );
    case "unregistered":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-sky-50 text-sky-700 border border-sky-200 ${sizeClass}`}>
          Unregistered
        </span>
      );

    // Claim statuses
    case "potentially_covered":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 mr-1.5"></span>
          Potentially Covered
        </span>
      );
    case "potentially_excluded":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-rose-50 text-rose-800 border border-rose-200 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mr-1.5"></span>
          Potentially Excluded
        </span>
      );
    case "insufficient_information":
    case "uncertain":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-blue-50 text-blue-800 border border-blue-200 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-blue-500 mr-1.5"></span>
          Needs Evidence
        </span>
      );
    case "manual_review_required":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-purple-50 text-purple-800 border border-purple-200 ${sizeClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 mr-1.5"></span>
          Manual Review
        </span>
      );
    case "submitted":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 ${sizeClass}`}>
          Submitted
        </span>
      );
    case "approved":
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 ${sizeClass}`}>
          Claim Approved
        </span>
      );

    default:
      return (
        <span className={`inline-flex items-center font-medium rounded-md bg-slate-100 text-slate-700 border border-slate-200 ${sizeClass}`}>
          {status.replace("_", " ")}
        </span>
      );
  }
};
