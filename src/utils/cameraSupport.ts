/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type CameraErrorCode =
  | "NotAllowedError"
  | "NotFoundError"
  | "NotReadableError"
  | "OverconstrainedError"
  | "SecurityError"
  | "PermissionsPolicyError"
  | "UnsupportedError"
  | "UnknownCameraError";

export interface CameraErrorContext {
  inEmbeddedFrame?: boolean;
  permissionsPolicyAllowsCamera?: boolean | null;
  permissionState?: PermissionState | "unknown";
}

export interface CameraEnvironmentCheck {
  ok: boolean;
  errorCode?: CameraErrorCode;
  message?: string;
  secureContext: boolean;
  inEmbeddedFrame: boolean;
  permissionsPolicyAllowsCamera: boolean | null;
}

type DocumentWithPolicies = Document & {
  permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
  featurePolicy?: { allowsFeature?: (feature: string) => boolean };
};

export interface CameraEnvironmentInput {
  windowObj?: { isSecureContext?: boolean; self?: unknown; top?: unknown };
  navigatorObj?: { mediaDevices?: { getUserMedia?: unknown } };
  documentObj?: Partial<DocumentWithPolicies>;
}

/** Inspects secure context, iframe embedding, Permissions Policy, and getUserMedia availability. */
export function inspectCameraEnvironment(input?: CameraEnvironmentInput): CameraEnvironmentCheck {
  const win =
    input && "windowObj" in input
      ? input.windowObj
      : typeof window !== "undefined"
      ? window
      : undefined;
  const nav =
    input && "navigatorObj" in input
      ? input.navigatorObj
      : typeof navigator !== "undefined"
      ? navigator
      : undefined;
  const doc =
    input && "documentObj" in input
      ? (input.documentObj as DocumentWithPolicies | undefined)
      : typeof document !== "undefined"
      ? (document as DocumentWithPolicies)
      : undefined;

  if (!win || !nav) {
    return {
      ok: false,
      errorCode: "UnsupportedError",
      message: "Camera access requires an interactive browser session.",
      secureContext: false,
      inEmbeddedFrame: false,
      permissionsPolicyAllowsCamera: null,
    };
  }

  const secureContext = Boolean(win.isSecureContext);
  let inEmbeddedFrame = false;
  try {
    inEmbeddedFrame = win.self !== win.top;
  } catch {
    inEmbeddedFrame = true;
  }

  let permissionsPolicyAllowsCamera: boolean | null = null;
  if (doc) {
    const policy = doc.permissionsPolicy || doc.featurePolicy;
    if (policy && typeof policy.allowsFeature === "function") {
      try {
        permissionsPolicyAllowsCamera = Boolean(policy.allowsFeature("camera"));
      } catch {
        permissionsPolicyAllowsCamera = null;
      }
    }
  }

  if (!secureContext) {
    return {
      ok: false,
      errorCode: "SecurityError",
      message:
        "Camera access requires a secure HTTPS connection (or localhost). Open this app over HTTPS or upload a file from your device.",
      secureContext,
      inEmbeddedFrame,
      permissionsPolicyAllowsCamera,
    };
  }

  if (permissionsPolicyAllowsCamera === false) {
    return {
      ok: false,
      errorCode: "PermissionsPolicyError",
      message: inEmbeddedFrame
        ? "Camera access is blocked by the embedded frame's Permissions Policy (missing allow=\"camera\"). Open the app directly in its own HTTPS tab or select a document file from your device."
        : "Camera access is disabled by the site's Permissions-Policy header. Enable camera=(self) or select a document file from your device.",
      secureContext,
      inEmbeddedFrame,
      permissionsPolicyAllowsCamera,
    };
  }

  if (!nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== "function") {
    return {
      ok: false,
      errorCode: "UnsupportedError",
      message:
        "Live camera capture is unavailable in this browser context. Select a document file from your device or use mobile capture.",
      secureContext,
      inEmbeddedFrame,
      permissionsPolicyAllowsCamera,
    };
  }

  return {
    ok: true,
    secureContext,
    inEmbeddedFrame,
    permissionsPolicyAllowsCamera,
  };
}

/** Queries the Permissions API safely where "camera" is supported without throwing on Safari/Firefox. */
export async function queryCameraPermissionState(): Promise<PermissionState | "unknown"> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) {
    return "unknown";
  }
  try {
    const status = await navigator.permissions.query({ name: "camera" as PermissionName });
    return status?.state || "unknown";
  } catch {
    return "unknown";
  }
}

/** Maps getUserMedia errors and policy diagnostics into distinct, actionable error details. */
export function mapCameraErrorDetails(
  err: unknown,
  ctx?: CameraErrorContext
): { code: CameraErrorCode; message: string } {
  const errObj =
    typeof err === "object" && err !== null ? (err as { name?: string; message?: string }) : {};
  const rawName = errObj.name || "";

  if (rawName === "OverconstrainedError" || rawName === "ConstraintNotSatisfiedError") {
    return {
      code: "OverconstrainedError",
      message:
        "This camera does not support the requested video resolution or lens constraints. Switch cameras or retry, or upload a document file from your device.",
    };
  }

  if (rawName === "NotAllowedError" || rawName === "PermissionDeniedError") {
    if (ctx?.permissionsPolicyAllowsCamera === false) {
      return {
        code: "PermissionsPolicyError",
        message: ctx.inEmbeddedFrame
          ? "Camera access is blocked by the embedded iframe Permissions Policy. Open WarrantyWise AI in a standalone HTTPS tab or select a document file from your device."
          : "Camera access is blocked by the page's Permissions Policy header. Select a document file from your device.",
      };
    }

    if (ctx?.inEmbeddedFrame) {
      return {
        code: "NotAllowedError",
        message:
          "Camera permission was denied in this embedded view. Allow camera access in your browser and OS privacy settings (or open WarrantyWise AI directly in its own HTTPS tab), or upload a document file from your device.",
      };
    }

    return {
      code: "NotAllowedError",
      message:
        "Camera permission was denied by the browser or operating system privacy settings. Allow camera access for this HTTPS site and click Try Camera Again, or select a document file from your device.",
    };
  }

  if (rawName === "NotFoundError" || rawName === "DevicesNotFoundError") {
    return {
      code: "NotFoundError",
      message:
        "No camera device was detected. Connect or enable a webcam, or upload an invoice or warranty card file from your device.",
    };
  }

  if (rawName === "NotReadableError" || rawName === "TrackStartError") {
    return {
      code: "NotReadableError",
      message:
        "Your camera is currently busy in another application or could not be opened by the operating system. Close other camera apps and retry, or upload a file from your device.",
    };
  }

  if (rawName === "SecurityError") {
    return {
      code: "SecurityError",
      message:
        "Camera access requires a secure HTTPS connection (or localhost). Open the app over HTTPS or select a file from your device.",
    };
  }

  return {
    code: "UnknownCameraError",
    message:
      errObj.message ||
      "Unable to access your camera. Check browser/system camera permissions or select a document file from your device.",
  };
}

/** Builds ordered video constraint fallbacks so desktop webcams never get stuck on mobile-oriented constraints. */
export function buildCameraConstraintAttempts(preferredDeviceId?: string): MediaStreamConstraints[] {
  if (preferredDeviceId) {
    return [
      {
        video: {
          deviceId: { exact: preferredDeviceId },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      },
      {
        video: { deviceId: { exact: preferredDeviceId } },
        audio: false,
      },
      { video: true, audio: false },
    ];
  }

  return [
    {
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
      audio: false,
    },
    {
      video: { facingMode: { ideal: "user" } },
      audio: false,
    },
    { video: true, audio: false },
  ];
}

/** Requests a camera stream across constraint fallbacks, failing fast on permission/security blocks. */
export async function requestBestCameraStream(
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
  preferredDeviceId?: string
): Promise<MediaStream> {
  const attempts = buildCameraConstraintAttempts(preferredDeviceId);
  let lastError: unknown;

  for (let i = 0; i < attempts.length; i += 1) {
    try {
      return await getUserMedia(attempts[i]);
    } catch (err) {
      lastError = err;
      const errName = (err as { name?: string })?.name || "";
      const isLast = i === attempts.length - 1;
      const isHardBlock =
        errName === "NotAllowedError" ||
        errName === "PermissionDeniedError" ||
        errName === "SecurityError" ||
        (errName === "NotFoundError" && !preferredDeviceId);

      if (isLast || isHardBlock) {
        throw err;
      }
    }
  }

  throw lastError;
}

/** Safely stops every active track on a MediaStream and returns the number of tracks stopped. */
export function stopMediaStreamTracks(
  stream: { getTracks?: () => Array<{ stop?: () => void }> } | null | undefined
): number {
  if (!stream || typeof stream.getTracks !== "function") return 0;
  let stopped = 0;
  for (const track of stream.getTracks()) {
    try {
      if (typeof track.stop === "function") {
        track.stop();
        stopped += 1;
      }
    } catch {
      // Ignore already-stopped track errors during teardown
    }
  }
  return stopped;
}
