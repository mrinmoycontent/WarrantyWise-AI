/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ref,
  uploadBytesResumable,
  deleteObject,
} from "firebase/storage";
import { storage, auth } from "./firebase.ts";

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export function validateDocumentFile(file: File): FileValidationResult {
  if (!file) return { valid: false, error: "No file was selected." };

  const extensionAllowed = /\.(pdf|jpe?g|png|webp)$/i.test(file.name);
  const mimeAllowed = !file.type || ALLOWED_MIME_TYPES.includes(file.type.toLowerCase());
  if (!mimeAllowed || !extensionAllowed) {
    return { valid: false, error: "Allowed formats: PDF, JPG, JPEG, PNG and WEBP." };
  }
  if (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
    return { valid: false, error: "The file must be smaller than 10 MB." };
  }
  return { valid: true };
}

function getSafeMimeType(file: File): string {
  const supplied = (file.type || "").toLowerCase();
  if (ALLOWED_MIME_TYPES.includes(supplied)) return supplied;
  const extension = file.name.split(".").pop()?.toLowerCase();
  const byExtension: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
  };
  const inferred = extension ? byExtension[extension] : undefined;
  if (!inferred) throw new Error("The file type could not be verified.");
  return inferred;
}

export interface UploadResult {
  storagePath: string;
  isCloudStorage: true;
}

export async function uploadDocumentToStorage(
  userId: string,
  file: File,
  docId: string = `doc_${Date.now()}`,
  onProgress?: (progressPercent: number) => void
): Promise<UploadResult> {
  if (!auth.currentUser || auth.currentUser.uid !== userId) {
    throw new Error("Sign in to your own account before uploading a private document.");
  }

  const validation = validateDocumentFile(file);
  if (!validation.valid) throw new Error(validation.error || "File validation failed.");

  const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "") || "document";
  const storagePath = `users/${userId}/documents/${docId}_${sanitizedName}`;
  const fileRef = ref(storage, storagePath);
  const safeMimeType = getSafeMimeType(file);
  const uploadTask = uploadBytesResumable(fileRef, file, {
    contentType: safeMimeType,
    customMetadata: { originalName: file.name, uploadedBy: userId, docId },
  });

  const uploadResult = await new Promise<UploadResult>((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      uploadTask.cancel();
      reject(new Error("Document upload timed out. The file was not saved to cloud storage."));
    }, 30000);

    uploadTask.on(
      "state_changed",
      (snapshot) => {
        const progress = snapshot.totalBytes > 0
          ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          : 0;
        onProgress?.(progress);
      },
      (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        reject(new Error("Cloud document upload failed. Check that document storage is enabled and try again."));
      },
      async () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        resolve({ storagePath, isCloudStorage: true });
      }
    );
  });

  return uploadResult;
}

export async function deleteDocumentFromStorage(storagePath: string): Promise<void> {
  if (!storagePath) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err: unknown) {
    const code = typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code || "")
      : "";
    if (code === "storage/object-not-found") {
      return;
    }
    throw err;
  }
}
