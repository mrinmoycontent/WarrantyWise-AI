# WarrantyWise AI — Pre-Sale Technical & Handover Documentation

## 1. Product Overview

**WarrantyWise AI** is a full-stack web MVP enabling consumers to store hardware purchase proofs, track warranty dates, scan invoices or policy documents using Google Gemini, and prepare structured, evidence-grounded warranty claim letters.

> **Commercial Status:** Pre-revenue, pre-acquisition MVP. No live revenue metrics, paying customer counts, or traction claims are asserted.

---

## 2. Architecture & Technology Stack

| Layer | Technology / File(s) | Purpose |
| --- | --- | --- |
| **Frontend UI** | React 19, TypeScript, Tailwind CSS v4, Lucide Icons (`src/App.tsx`, `src/views/*`, `src/components/*`) | Client-side SPA covering Dashboard, Products Registry, Document Scanner, Warranty Details, Claim Copilot, Claim History, Service History, Alerts, Settings & Privacy, and Legal Disclosures |
| **Client State & Sync** | `src/services/storageService.ts`, `src/context/AuthContext.tsx` | Firebase Auth state + real-time Firestore `onSnapshot` listeners for authenticated users, UID-scoped browser cache, and isolated local Demo Mode |
| **Authentication** | Firebase Authentication (`src/services/firebase.ts`, `src/views/AuthModal.tsx`) | Google OAuth popup + Email/Password Sign-In, Sign-Up, and Password Reset UI (email/password requires provider activation in Firebase Console) |
| **Cloud Persistence** | Cloud Firestore (`firestore.rules`) & Firebase Storage (`storage.rules`) | Owner-scoped collections under `users/{userId}/*` and private storage objects under `users/{userId}/documents/*` |
| **Backend Server** | Node.js, Express 4 (`server.ts`, `server/app.ts`, `server/apiRouter.ts`) | Serves `/api/*` before `express.static('dist')` + SPA fallback, verifies Firebase RS256 ID tokens, enforces rate/input limits, proxies Gemini calls |
| **AI Service** | Google Gemini API (`@google/genai`, `server/geminiService.ts`, `server/piiMinimizer.ts`) | Structured document extraction, Claim Copilot 4-tier assessment, and follow-up dialogue (server-side secret `GEMINI_API_KEY`) |
| **Build Tooling** | Vite 8 + esbuild (`package.json`, `vite.config.ts`) | Builds frontend (`dist/`) and bundled backend (`server.js`) |

---

## 3. Repository Structure

- `server.ts`, `server/app.ts`: Express server entrypoint, security headers (`Permissions-Policy: camera=(self)`, `COOP`, `X-Content-Type-Options`, `Referrer-Policy`), API mount ordering, JSON 404 fallback on `/api/*`.
- `server/apiRouter.ts`: IP & UID rate limiters, Firebase RS256 ID token verification against Google x509 certs, input validation, document magic-byte verification, API error handling.
- `server/geminiService.ts`: Gemini model invocation (`DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview"`), extraction grounding sanitizer, Claim Copilot system instructions.
- `server/piiMinimizer.ts`: Redacts incidental emails, phone numbers, PAN/Aadhaar-shaped numbers, payment cards, and labeled addresses before free-text AI prompts.
- `src/utils/`: Deterministic claim sanitization (`claimSanitizer.ts`), calendar-clamped expiry date rules (`warrantyExtraction.ts`), document classification (`documentClassification.ts`), evidence confidence (`evidenceStatus.ts`), category safety guidance (`claimSafety.ts`), camera diagnostics (`cameraSupport.ts`).
- `src/tests/regression.test.ts` & `tests/button_handlers.test.ts`: Automated Node test suites.

---

## 4. Environment Variables & Configuration

| Variable | Where Set | Required | Notes |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Server runtime / `.env.local` (never frontend) | Required for AI routes | Server-only secret. Never expose in Vite `VITE_*` vars. |
| `GEMINI_MODEL` | Server runtime (optional) | Optional | Defaults to `gemini-3-flash-preview`. |
| `FIREBASE_PROJECT_ID` | Server runtime (optional) | Optional | Defaults to `projectId` in `firebase-applet-config.json`. |
| `PORT` | Server runtime | Optional | Defaults to `3000`. Express binds `0.0.0.0`. |
| Client Firebase Config | `firebase-applet-config.json` | Required | Public web SDK config (`projectId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, `storageBucket`). Security comes from Firestore/Storage rules + GCP API key HTTP referrer restrictions. |

---

## 5. Installation, Build & Deployment

### Local Development
1. Install Node.js (v20+ LTS recommended; tested on Node v26.11.0).
2. `npm install`
3. Create `.env.local` with `GEMINI_API_KEY="your-key"` (`.env*` except `.env.example` is gitignored).
4. `npm run dev` (starts Vite with Express `/api` middleware on `http://localhost:3000`).

### Production Build & Run (Recommended Full-Stack Host: Cloud Run / Railway / Render / Node VM)
1. `npm run build` — builds `dist/` client bundle and `server.js` Express server bundle.
2. Start server with `npm run start:compiled` (`node server.js`) or `npm start` (`tsx server.ts`).
3. Verify `GET /api/health` returns HTTP `200` `application/json` and `GET /api/unknown` returns HTTP `404` `application/json`.

> **Important Note on Static Hosting (e.g. Cloudflare Pages):** Deploying `dist/` alone as static assets without an accompanying Functions proxy or Node server will cause `/api/*` requests to return `index.html`. Either host the full Node/Express service on Cloud Run / Node runtime or route `/api/*` to the Express backend origin.

### Deploying Firebase Security Rules
Updating `firestore.rules` and `storage.rules` locally does **not** deploy them automatically. Deploy via Firebase CLI against the target project:
```bash
firebase deploy --only firestore:rules,storage
```

---

## 6. Database Schema (`users/{userId}`)

All persistent user data lives under owner-scoped Firestore subcollections (`users/{userId}/...`):
- `users/{userId}`: `id`, `displayName`, `email`, `createdAt`, `consentAiProcessing`, `emailNotifications`, `expiryAlertThresholdDays`
- `products/{productId}`: Hardware specs, `purchaseDate`, `retailer`, `purchasePrice`, `currency`, `invoiceNumber`, `warrantyId`, `documentIds`, provenance metadata
- `warranties/{warrantyId}`: `provider`, `warrantyType`, `durationMonths`, `startDate`, `endDate`, `partsCoverage`, `labourCoverage`, `exclusions`, `conditions`, `policyDocumentId`, `hasPolicyDocument`, `verificationStatus`
- `documents/{documentId}`: File metadata, `documentType`, `storagePath`, `extractionResult` (never base64 bytes for real accounts)
- `claims/{claimId}`: `productId`, `warrantyId`, `reportedProblem`, `symptoms`, `status`, `productSnapshot`, `warrantySnapshot`, `copilotAnalysis`, `claimDraft`, `userApproved`
- `services/{serviceId}`: Maintenance/repair history entries
- `notifications/{notificationId}`: In-app alerts and read status

Firebase Storage objects are stored under `users/{userId}/documents/{docId}_{sanitizedFileName}` (max 10 MB; allowed types: `application/pdf`, `image/jpeg`, `image/png`, `image/webp`).

---

## 7. Feature Maturity & Honest Status Matrix

| Area | Status | Notes |
| --- | --- | --- |
| **Product & Warranty Registry (CRUD, Dates, Deduplication)** | Working (tested via automated suite + Chrome headless E2E) | Inclusive anniversary & leap-year math verified (`2026-10-15 + 12m = 2027-10-14`). |
| **Document Upload Validation & Classification** | Working (unit & API validation tested) | Validates MIME + extension + file magic bytes; live Storage upload depends on deployed Firebase Storage bucket. |
| **Desktop & Mobile Camera Capture** | Working locally / Needs live HTTPS device verification | Uses `getUserMedia` modal on desktop and `capture="environment"` on mobile; stops tracks cleanly on capture/cancel. |
| **AI Extraction & Claim Copilot Logic / Sanitization** | Working (sanitization verified deterministically) | Requires live `GEMINI_API_KEY` and authenticated Firebase session for end-to-end Gemini calls. |
| **Claims Vault & Alerts Actions** | Working (tested in Demo Mode + fail-honest real auth rejection) | Clear Claims, Mark All Read, View Letter & Reasoning, Claim Report PDF Preview/Export, and Claim Status actions verified. |
| **Deterministic Warranty Expiry Alerts** | Working (automated date/timezone/dedup tests passed) | Local calendar calculations trigger 30d, 15d, 7d, on-expiry, and expired reminders in-app per user without AI calls or duplicate notifications. |
| **Email/Password Auth UI** | Implemented in frontend | Requires enabling Email/Password provider in Firebase Console Authentication settings for live accounts. |
| **Email Alerts Delivery** | Preference flag only (Partial) | `emailNotifications` boolean preference is saved, but no transactional email worker/SMTP provider is bundled. Alerts render in-app. |
| **Account & Document Deletion** | Implemented in client & storage services | Deletes Storage objects, Firestore subcollections, profile doc, and Firebase Auth user; requires live Firebase project verification. |

---

## 8. Acquisition Transfer & Buyer Checklist

Transferable assets include:
1. Git repository (`src/`, `server/`, `tests/`, `firestore.rules`, `storage.rules`, configuration & docs).
2. Brand name UI & styling (verify trademark availability in target jurisdictions separately).
3. Firebase/GCP project ownership transfer **or** provisioning clean buyer-owned Firebase + Gemini keys (`firebase-applet-config.json` & `.env`).
4. Buyer pre-launch responsibilities:
   - Add your operating entity details and designated privacy contact channel in [src/views/PrivacyDocsView.tsx](file:///Users/mrinmoychoudhury/antigravity/WarrantyWise-AI/src/views/PrivacyDocsView.tsx) prior to commercial launch.
   - Enable Firebase Auth providers (Google + Email/Password) and add authorized domains in Firebase Console.
   - Deploy `firestore.rules` & `storage.rules`.
   - Configure GCP API key referrer restrictions and Cloud Logging / backup policies.
   - Re-verify third-party npm dependencies via `npm audit --omit=dev` (all 6 prior transitive advisories resolved via compatible updates as of 2026-12-14).
