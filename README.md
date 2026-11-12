WarrantyWise AI
An evidence-based warranty tracking and claim-preparation copilot.

WarrantyWise AI helps consumers organize product and warranty records, extract information from purchase documents, understand what evidence is available, and prepare clearer warranty claim communications. It combines multimodal document extraction, warranty record management, and an AI-assisted claim workflow while keeping verified policy text separate from information printed on an invoice or entered manually.
Important: WarrantyWise AI is an assistance and record-organization tool. It does not provide legal advice, guarantee warranty coverage, approve or reject claims, or submit claims directly to a manufacturer. The warranty provider makes the final decision.

Project
- Live application: https://warrantywise-ai.ai.studio/
- Source repository: mrinmoycontent/WarrantyWise-AI
- Current status: Testing / prototype release
- AI model configured in the current release: Gemini 3 Flash Preview
Testing notice: WarrantyWise AI is currently being tested. Some workflows, AI responses, and interface details may change as testing continues. Please verify extracted information against the original documents and review every AI-generated assessment or letter before relying on it. For testing, use sample or non-sensitive documents wherever possible. The application does not make official warranty decisions or submit claims on your behalf.

Sign-in is required to use the application
You must sign in before accessing the WarrantyWise AI tools. This is required because the application uses an authenticated account to associate your workspace with your own product records, warranty information, uploaded documents, claim assessments, saved claim letters, claim status, and alerts.

Signing in helps the application:
- Identify which account is using the workspace.
- Save and retrieve that account's product, warranty, document, and claim records across sessions.
- Keep each user's workspace and records separated from other users, subject to the application's Firebase authentication and security-rule configuration.
- Authorize access to features and backend operations that require an authenticated user.
The sign-in is for WarrantyWise AI, not a Samsung account or a warranty-provider account. It does not register a product with Samsung, validate a warranty, or submit a claim. After signing in, users can access the application's available tools, including product and warranty management, document extraction, Claim Copilot, the evidence checklist, and the Claims Vault.
AI document and claim processing consent
After signing in, users must also enable AI document and claim processing to use the AI-powered extraction and claim-analysis features. This is a separate privacy consent; signing in with Google does not automatically enable it.

When this setting is enabled, the documents a user chooses to scan and the claim details they submit are sent to the configured AI service to generate document extraction or claim analysis. Users can turn this permission off at any time. If it is turned off, AI-powered document extraction and claim analysis will not be available until the user enables it again.

For competition reviewers and testers: sign in with your own Google account, then enable AI document and claim processing when the application asks for consent. You do not need the project owner's Google, Samsung, or warranty-provider credentials. Use sample or non-sensitive documents when evaluating the prototype.
What it does
Product and warranty records
- Maintain product details, purchase information, warranty provider, and recorded warranty dates.
- Keep purchase evidence distinct from a manufacturer warranty card, booklet, or policy document.
- Preserve unknown or unverified coverage details instead of inventing parts coverage, labour coverage, or exclusions.
- Show the source of a recorded value, such as an uploaded invoice, an uploaded policy document, or manual entry.
Multimodal document extraction
- Upload supported document images or PDFs for AI-assisted extraction.
- Capture a document with the device camera where browser and hosting permissions allow it.
- Review, retake, or use a captured image before sending it for extraction.
- Use file upload as an alternative when camera access is unavailable.
- Treat an invoice as proof of purchase; do not treat it as a complete warranty policy unless the document actually contains policy terms.
Four-tier claim evidence assessment
The Claim Copilot organizes evidence into four distinct categories:
1. Tier 1 — Confirmed Coverage: coverage supported by supplied policy terms or other verified evidence.
2. Tier 2 — Potential Coverage: possible coverage that depends on policy conditions, prerequisites, or provider inspection.
3. Tier 3 — Potential Exclusions: possible exclusions to investigate. A potential exclusion is not an automatic rejection.
4. Tier 4 — Unknown Information: missing policy terms, dates, diagnostics, or other factual gaps that prevent a stronger assessment.
The assessment distinguishes evidence completeness from the likelihood of claim approval. If the official policy is missing, the app should say so rather than invent clauses or assume that an exclusion does not exist.
Claim preparation
- Generate an editable, evidence-based claim letter for user review.
- Identify missing information and suggest useful supporting evidence.
- Provide a checklist that distinguishes Provided, Required, Recommended, and Not Applicable items.
- Support follow-up dialogue so users can clarify details and refine their evidence.
- Keep the requested remedy neutral and ask the provider to confirm the applicable remedy and written return or collection instructions.
Claims Vault and alerts
- Review saved claim records and their supporting information.
- Track claim progress through available status actions.
- View a saved claim's letter and reasoning.
- Clear demo claims and mark notifications as read.
How a typical workflow works
1. Add a product. Enter the product and purchase details, or extract them from a document.
2. Add warranty evidence. Upload the actual warranty card, booklet, or written terms when available. An invoice alone is recorded as proof of purchase.
3. Review extracted details. Check the source document and correct any uncertain values before saving.
4. Describe the defect. Select or enter the reported issue and provide the relevant timeline and troubleshooting history.
5. Review the four-tier assessment. Check confirmed evidence, conditional possibilities, potential exclusions, and missing information.
6. Complete the evidence checklist. Add useful photos, videos, serial-number evidence, or provider documents where relevant.
7. Prepare the claim letter. Review and edit the letter before sending it to the manufacturer or warranty provider yourself.
8. Track the claim. Keep the record and update its status in the Claims Vault.
Technology stack
Layer	Technology
Frontend	React 19, TypeScript, Vite
UI and styling	Tailwind CSS, Lucide React, Motion
Backend	Node.js, Express
AI	Google Gemini through @google/genai
Authentication	Firebase Authentication
Database	Cloud Firestore
File storage	Firebase Storage
Deployment	Google AI Studio / Cloud Run


The browser application sends AI-dependent requests to the Express /api backend. The Gemini API key is held server-side and must not be exposed in browser code.
Architecture overview
```mermaid
flowchart TD
    U[Consumer] --> UI[React + TypeScript application]
    UI --> AUTH[Firebase Authentication]
    UI --> DB[Cloud Firestore]
    UI --> FS[Firebase Storage]
    UI --> API[Express /api backend]
    API --> GEM[Google Gemini API]
    GEM --> API
    API --> UI
    UI --> OUT[Warranty record, evidence assessment, claim draft]
```
Run locally
Prerequisites
- Node.js and npm versions compatible with the dependencies in package.json.
- A Firebase project configured for the application.
- A Gemini API key for AI-powered extraction and Claim Copilot features.
1. Install dependencies
npm install
2. Configure environment variables
Copy the example file:
cp .env.example .env
Set the server-side values in .env:
GEMINI_API_KEY=your_gemini_api_key
APP_URL=http://localhost:3000
Do not commit .env, real API keys, service-account credentials, or other private secrets. In Google AI Studio, configure GEMINI_API_KEY through the Secrets panel rather than placing it in frontend code. AI Studio can supply the hosted application URL at runtime.
3. Start the development app
npm run dev
The development server is configured to listen on port 3000 and host 0.0.0.0.
4. Run checks
npm run lint
npm test
npm run build
The repository also includes a button regression check:
npx tsx tests/button_handlers.test.ts
5. Run the production build locally
Build the frontend and compiled server:
npm run build
Start the compiled production server:
npm run start:compiled
The server uses the hosting platform's PORT environment variable when supplied.
API health check
After starting the application, open:
http://localhost:3000/api/health
A healthy response is JSON and includes fields similar to:
{
  "status": "ok",
  "service": "WarrantyWise AI Engine",
  "geminiConfigured": true,
  "model": "gemini-3-flash-preview"
}
The exact timestamp and other response metadata may vary. An unknown /api/... route should return a JSON 404 response rather than the frontend HTML page.
Google AI Studio deployment
The current application is associated with the Google AI Studio project linked above.
1. Open the existing WarrantyWise AI application in Google AI Studio.
2. Confirm the latest source changes are present in the Build workspace.
3. Configure GEMINI_API_KEY in the AI Studio Secrets panel.
4. Publish the existing application to its Cloud Run deployment.
5. Open the published HTTPS URL and verify /api/health returns JSON with geminiConfigured: true.
6. Sign in and test one real document extraction and one Claim Copilot request.
7. Test camera capture in the published environment. Camera access depends on HTTPS, browser permission, and any embedding or iframe permission policy; retain file upload as a fallback.
Publishing a new version is a deployment step. A successful local build alone does not prove that the published application has been updated or that its runtime secrets are configured.
Firebase and security notes
- Firebase Authentication identifies signed-in users.
- Firestore stores application records and must be protected by the deployed Firestore security rules.
- Firebase Storage is used for user document files and must be protected by the deployed Storage rules.
- Verify that the Firebase project, Firestore database, Storage bucket, authorized domains, and deployed rules all correspond to the intended environment.
- Firebase browser configuration is client configuration; it is not a substitute for security rules. Never put a Firebase service-account private key in frontend code.
- Keep Gemini credentials on the server. Do not use a VITE_-prefixed variable for the Gemini API key.
- Do not log private document contents, authentication tokens, or sensitive user identifiers.
Testing and release verification
The latest Antigravity stabilization report recorded:
- TypeScript lint: passed.
- Production build: passed.
- Regression suite: 33/33 tests passed.
- Button regression checks: passed.
- Local production Express/API checks: passed.
- Headless Chrome production workflow checks: passed.
The live application was subsequently published. The following checks were also observed in the published application during manual verification:
- /api/health returned JSON with status: "ok" and geminiConfigured: true.
- Claim Copilot generated a live response.
- Camera capture was reported working.
- The product/warranty details and evidence checklist were reviewed successfully.
These checks describe the reported test session; they are not a guarantee that every Firebase account, device, browser, or provider workflow will behave identically. Repeat the relevant checks after changing deployment configuration or dependencies.
Important limitations
- AI extraction can make mistakes. Users should compare extracted values with the original document.
- An invoice may establish purchase details and printed warranty-duration information, but it does not necessarily contain the full warranty policy.
- Missing policy terms must remain unknown. Do not infer parts or labour coverage, exclusions, or claim eligibility without supporting evidence.
- A potential coverage item is conditional, not a promise of approval.
- A potential exclusion is not a rejection decision.
- Camera access may be unavailable because of device hardware, browser settings, permissions, or iframe policies. File upload remains an alternative.
- WarrantyWise AI prepares and organizes information. Users must review generated content and contact the warranty provider for an official decision and instructions.
Responsible use
Before sharing a claim letter externally, review every product detail, date, symptom, quotation, and supporting document. Remove information that is not relevant to the claim. Do not upload documents unless you are authorized to use them.
WarrantyWise AI — organize the evidence, understand the gaps, and prepare a clearer warranty claim.
