# WarrantyWise AI — Privacy & Indian Legal Readiness Notes

**Review Date:** 2026-12-14  
**Scope:** Technical privacy & security alignment review of the WarrantyWise AI repository. This document is **not formal legal advice**. Before commercial launch, the operating entity must obtain review from qualified Indian legal counsel.

---

## 1. Applicable Indian Framework & Phased Commencement (Verified as of Dec 2026)

1. **Digital Personal Data Protection Act, 2023, DPDP Rules, 2025 (`G.S.R. 846(E)`, notified Nov 13, 2025; Corrigendum `G.S.R. 892(E)`, Dec 11, 2025) & DPDP (Removal of Difficulties) Order, 2026 (`S.O. 5458(E)`, Oct 5, 2026):**
   - **Phase 1 (Effective Nov 13, 2025):** Rules 1, 2, 17–21 (definitions and Data Protection Board of India establishment).
   - **Phase 2 (Effective Nov 13, 2026):** Rule 4 and Consent Manager registration provisions (`Sec. 6(9)`, `Sec. 27(1)(d)`).
   - **2025 Corrigendum & 2026 Order:** Clarified statutory wording in the 2025 Rules (`G.S.R. 892(E)`) and Sec. 9(1) guardian consent / Sec. 10(2)(c)(ii) periodic data audits (`S.O. 5458(E)`) without altering compliance commencement dates.
   - **Phase 3 (Effective May 13, 2027):** Rules 3, 5–16, 22, 23 and substantive Data Fiduciary duties (mandatory itemized notices, consent mechanisms, reasonable security safeguards, breach intimation, children's data verification, cross-border restrictions, access/correction/erasure rights, grievance redressal, and Board penalties).
2. **Information Technology Act, 2000 (Sec. 43A) & SPDI Rules, 2011:**
   - Govern sensitive personal data and reasonable security practices during the interim transition period prior to Phase 3 DPDP commencement (May 13, 2027), where applicable.
3. **CERT-In Directions (April 28, 2022):**
   - Applicable to covered data centres, VPS/cloud providers, intermediaries, and body corporates regarding 6-hour cybersecurity incident reporting, 180-day ICT log retention in India, and NTP clock synchronization. Note that cloud hosting configuration (Cloud Run / Firebase / Cloudflare) controls infrastructure-level log retention and NTP.

---

## 2. Safeguards Implemented in Code

- **Opt-In AI Consent:** `consentAiProcessing` defaults to `false` for all newly created profiles and is isolated per Firebase UID (no cross-account preference inheritance via shared localStorage keys). AI Extraction and Claim Copilot endpoints/UI reject execution until explicitly opted in.
- **Data Minimisation:**
  - Server-side extraction sanitizer discards `purchase.customer_name` (`null`) rather than persisting third-party/buyer names into saved extraction metadata.
  - `server/piiMinimizer.ts` masks email addresses, Indian/international phone numbers, Aadhaar-like 12-digit numbers, Indian PAN identifiers, payment card sequences, and labeled shipping/billing addresses in free-text inputs sent to Claim Copilot and Copilot Chat while retaining product/serial/invoice/symptom facts necessary for warranty claims.
- **Access Control & User Deletion Rights:**
  - `firestore.rules` & `storage.rules` implement default-deny and strict `request.auth.uid == userId` isolation across profiles, products, warranties, documents, claims, service records, notifications, and uploaded blobs.
  - Document removal (`deleteDocumentAsync`) removes the Storage binary, deletes the Firestore record, and cleans dangling `product.documentIds` and warranty links.
  - Account deletion (`deleteAccountAndAllDataAsync`) removes Storage documents, Firestore subcollections, profile document, local browser cache, and the Firebase Auth account (with `requires-recent-login` re-authentication handling).
- **Transparent Disclosures:** Dedicated in-app **Privacy & Legal** screen (`src/views/PrivacyDocsView.tsx`) publishing Privacy Policy, AI Processing Disclosure, Retention & Deletion, Terms of Service, and Indian Legal Readiness disclosures.

---

## 3. Items Requiring Buyer / Legal Action Before Commercial Launch

1. Publish the operating entity's official legal name, registered office address, and designated Grievance Officer contact email before commercial consumer onboarding.
2. Verify any cross-border data transfer disclosures and contractual DPAs with **Google Firebase / Google Cloud** and **Google Gemini API**.
3. Configure persistent **180-day infrastructure logging**, NTP synchronization, and incident response runbooks on the chosen production host (if in scope of CERT-In Directions, 2022).
4. Evaluate age-gating / parental consent mechanics and regional language notice support if targeting pan-India general consumers ahead of **May 13, 2027**.
