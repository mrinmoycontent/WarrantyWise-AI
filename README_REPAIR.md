# WarrantyWise AI (repaired source snapshot)

This package contains targeted source repairs based on the project ZIP supplied for review.

## Open in Antigravity
1. Extract this ZIP to a new folder. Do not overwrite the original project.
2. In Antigravity choose **File → Open Folder** and select the extracted `warrantywise_ai_repaired` folder.
3. Open a terminal in that folder and run `npm install`.
4. Run `npm run lint` and then `npm run build`.
5. If both pass, run `npm run dev` for the local preview.

## Changes in this repair snapshot
- Invoice/receipt extraction no longer populates warranty conditions, coverage or exclusions unless the document is explicitly a warranty card/booklet/extended contract and those terms are supported by document evidence.
- Extraction failures no longer return fabricated sample invoice/product data. They return a clear error.
- Scanning a new file clears previous form data; purchase date is not copied into warranty start date.
- Removed the generated sample invoice injection from the product scanner.
- Document uploads now use private Firebase Storage paths, do not persist bearer download URLs, and real uploads fail visibly rather than silently falling back to local-only storage.
- Real user documents do not store base64 file contents in localStorage or Firestore metadata. Demo Mode can retain local sample previews.
- Service records use the selected product owner and currency; the incorrect hardcoded demo UID and USD display were removed.
- Synthetic reminder simulation is limited to Demo Mode.
- Privacy-safe Firestore error messages/logs avoid printing account identifiers, document paths or raw exception objects.
- Removed unsupported statutory-warranty statements from user-facing explanatory copy.

## Firebase configuration and security
- `firebase-applet-config.json` is intentionally retained. Firebase browser configuration (including project ID and web API key) is public client configuration and is required by the app; it is not an admin credential. Do not delete it. Security must come from Authentication, Firestore Rules, Storage Rules, and server-side secret handling.
- Gemini API credentials remain server-side in `GEMINI_API_KEY`. Do not add this secret to client code or commit a `.env` file containing it.
- `firestore.rules` is preserved. `storage.rules` was tightened to owner-only access, 10 MB maximum and the PDF/JPEG/PNG/WEBP allow-list. Deploy rules from the Firebase Console/CLI only after checking the target Firebase project.

## Important verification limits
This source repair was made from the uploaded ZIP. It cannot verify your live Firebase project, actual Storage bucket activation, Google OAuth authorized domains, production API secrets, or current live database records. Those must be checked in the actual deployment. Do not describe those as verified solely from a local build.
