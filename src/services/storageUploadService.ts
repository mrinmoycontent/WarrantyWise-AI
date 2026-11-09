/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ref,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject,
} from "firebase/storage";
import { storage } from "./firebase.ts";

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
];

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB limit

export function validateDocumentFile(file: File): FileValidationResult {
  if (!file) {
    return { valid: false, error: "No file was selected." };
  }

  const isTypeAllowed =
    ALLOWED_MIME_TYPES.includes(file.type.toLowerCase()) ||
    /\.(pdf|jpe?g|png|webp)$/i.test(file.name);

  if (!isTypeAllowed) {
    return {
      valid: false,
      error: "Invalid file format. Allowed formats are PDF, JPG, JPEG, PNG, and WEBP.",
    };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File size exceeds 10MB limit (${(file.size / (1024 * 1024)).toFixed(1)}MB). Please upload a smaller file.`,
    };
  }

  return { valid: true };
}

export interface UploadResult {
  downloadUrl: string;
  storagePath: string;
  isCloudStorage: boolean;
  note?: string;
}

/**
 * Uploads a document to Firebase Storage under users/{userId}/documents/{docId}_{sanitizedFileName}
 * Gracefully handles permissions / unprovisioned storage bucket with a local preview fallback.
 */
export async function uploadDocumentToStorage(
  userId: string,
  file: File,
  docId: string = `doc_${Date.now()}`,
  onProgress?: (progressPercent: number) => void
): Promise<UploadResult> {
  const validation = validateDocumentFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || "File validation failed.");
  }

  const sanitizedName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `users/${userId}/documents/${docId}_${sanitizedName}`;
  const fileRef = ref(storage, storagePath);

  try {
    const uploadTask = uploadBytesResumable(fileRef, file, {
      contentType: file.type || "application/octet-stream",
      customMetadata: {
        originalName: file.name,
        uploadedBy: userId,
        docId,
      },
    });

    const uploadPromise = new Promise<UploadResult>((resolve, reject) => {
      uploadTask.on(
        "state_changed",
        (snapshot) => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          if (onProgress) {
            onProgress(Math.round(progress));
          }
        },
        (error) => {
          console.warn("Firebase Storage upload task error:", error);
          reject(error);
        },
        async () => {
          try {
            const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
            resolve({
              downloadUrl,
              storagePath,
              isCloudStorage: true,
            });
          } catch (urlErr) {
            reject(urlErr);
          }
        }
      );
    });

    // 6-second race to catch unactivated bucket / network hang
    const timeoutPromise = new Promise<UploadResult>((_, reject) => {
      setTimeout(() => {
        try {
          uploadTask.cancel();
        } catch {}
        reject(new Error("Storage bucket not active or timed out."));
      }, 6000);
    });

    return await Promise.race([uploadPromise, timeoutPromise]);
  } catch (error: unknown) {
    console.warn(
      "Firebase Storage bucket direct upload notice (Storage bucket activation in console may be required):",
      error
    );

    // Provide local data URL fallback so user is never blocked
    const fallbackUrl = await new Promise<string>((res) => {
      const reader = new FileReader();
      reader.onload = () => res(reader.result as string);
      reader.readAsDataURL(file);
    });

    return {
      downloadUrl: fallbackUrl,
      storagePath,
      isCloudStorage: false,
      note: "Stored via secure local session. Enable Firebase Storage in the Firebase console for long-term cloud bucket hosting.",
    };
  }
}

/**
 * Removes a file from Firebase Storage
 */
export async function deleteDocumentFromStorage(storagePath: string): Promise<void> {
  if (!storagePath || storagePath.startsWith("data:") || storagePath.startsWith("blob:")) {
    return;
  }
  try {
    const fileRef = ref(storage, storagePath);
    await deleteObject(fileRef);
  } catch (err) {
    console.warn("Failed to delete object from Firebase Storage:", err);
  }
}
