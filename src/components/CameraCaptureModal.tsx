/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  RotateCcw,
  Check,
  X,
  AlertTriangle,
  Loader2,
  UploadCloud,
} from "lucide-react";

/**
 * Returns true only for mobile/tablet browsers where the OS natively opens the
 * rear hardware camera for <input type="file" capture="environment">.
 * Desktop browsers always use the interactive getUserMedia webcam modal instead.
 */
export function shouldUseNativeMobileCapture(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const hasCoarseOnlyPointer =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches &&
    !window.matchMedia("(pointer: fine)").matches;
  return isMobileUa || hasCoarseOnlyPointer;
}

interface CameraCaptureModalProps {
  isOpen: boolean;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onCapture: (file: File) => void;
  onChooseFileInstead?: () => void;
}

function mapCameraErrorMessage(err: unknown): string {
  const errObj = typeof err === "object" && err !== null ? (err as { name?: string; message?: string }) : {};
  const name = errObj.name || "";

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in your browser site settings and click Try Again, or use Select File from Device instead.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera device was detected on this computer. Connect a webcam or upload a document file from your device.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your camera is currently busy in another application. Close the other app and retry, or upload a file from your device.";
  }
  if (name === "SecurityError") {
    return "Camera access requires a secure HTTPS connection (or localhost).";
  }
  return errObj.message || "Unable to access your camera. Please check permissions or upload a document file instead.";
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  isOpen,
  title = "Camera Document Capture",
  subtitle = "Position your invoice or warranty card clearly in the frame.",
  onClose,
  onCapture,
  onChooseFileInstead,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const capturedUrlRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);

  const [isStarting, setIsStarting] = useState(false);
  const [isStreamReady, setIsStreamReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);

  const stopCameraTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track cleanup errors on already-stopped tracks
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsStreamReady(false);
  }, []);

  const revokeCapturedPreview = useCallback(() => {
    if (capturedUrlRef.current) {
      URL.revokeObjectURL(capturedUrlRef.current);
      capturedUrlRef.current = null;
    }
    setCapturedPreviewUrl(null);
    setCapturedFile(null);
  }, []);

  const startCameraStream = useCallback(async () => {
    stopCameraTracks();
    revokeCapturedPreview();
    setCameraError(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Live camera capture is not supported in this browser or requires HTTPS/localhost. You can choose a file from your device instead."
      );
      return;
    }

    setIsStarting(true);
    try {
      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
      } catch (constraintErr: unknown) {
        const errName = (constraintErr as { name?: string })?.name;
        if (errName === "OverconstrainedError" || errName === "ConstraintNotSatisfiedError") {
          mediaStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        } else {
          throw constraintErr;
        }
      }

      if (!isMountedRef.current) {
        mediaStream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = mediaStream;
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        try {
          await videoRef.current.play();
        } catch {
          // Ignore autoplay promise rejection if metadata callback starts playback
        }
      }
      setIsStreamReady(true);
    } catch (err) {
      setCameraError(mapCameraErrorMessage(err));
    } finally {
      if (isMountedRef.current) {
        setIsStarting(false);
      }
    }
  }, [revokeCapturedPreview, stopCameraTracks]);

  // Start stream only when the modal opens; clean up tracks whenever it closes.
  useEffect(() => {
    if (isOpen) {
      startCameraStream();
    } else {
      stopCameraTracks();
      revokeCapturedPreview();
      setCameraError(null);
    }
  }, [isOpen, startCameraStream, stopCameraTracks, revokeCapturedPreview]);

  // Ensure tracks and object URLs are always released on unmount.
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopCameraTracks();
      revokeCapturedPreview();
    };
  }, [stopCameraTracks, revokeCapturedPreview]);

  if (!isOpen) return null;

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError("Camera preview is still warming up. Wait a moment and try capturing again.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setCameraError("Could not capture camera image frame in this browser.");
      return;
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError("Captured frame was empty. Please retake the photo.");
          return;
        }
        const photoFile = new File([blob], `camera_capture_${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        const previewUrl = URL.createObjectURL(blob);
        capturedUrlRef.current = previewUrl;
        setCapturedPreviewUrl(previewUrl);
        setCapturedFile(photoFile);
        // Stop webcam stream immediately after capture so the camera light turns off.
        stopCameraTracks();
      },
      "image/jpeg",
      0.92
    );
  };

  const handleRetake = () => {
    startCameraStream();
  };

  const handleUsePhoto = () => {
    if (!capturedFile) return;
    const fileToPass = capturedFile;
    stopCameraTracks();
    revokeCapturedPreview();
    onCapture(fileToPass);
    onClose();
  };

  const handleCancel = () => {
    stopCameraTracks();
    revokeCapturedPreview();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h2 id="camera-modal-title" className="text-sm sm:text-base font-bold text-slate-900">
                {title}
              </h2>
              <p className="text-xs text-slate-500">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close camera modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Viewport Area */}
        <div className="p-4 sm:p-5 bg-slate-950 flex flex-col items-center justify-center min-h-[280px] sm:min-h-[360px] relative">
          {cameraError ? (
            <div className="max-w-md text-center space-y-4 p-4">
              <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-300 flex items-center justify-center mx-auto border border-rose-500/30">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">{cameraError}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={startCameraStream}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Try Camera Again
                </button>
                {onChooseFileInstead && (
                  <button
                    type="button"
                    onClick={() => {
                      handleCancel();
                      onChooseFileInstead();
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>Select File from Device</span>
                  </button>
                )}
              </div>
            </div>
          ) : capturedPreviewUrl ? (
            <img
              src={capturedPreviewUrl}
              alt="Captured document preview"
              className="max-h-[420px] w-full object-contain rounded-lg"
            />
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={() => setIsStreamReady(true)}
                className="max-h-[420px] w-full object-contain rounded-lg bg-black"
              />
              {isStarting && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 text-white text-xs gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                  <span>Starting camera preview...</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">
            {capturedFile
              ? "Review sharpness before running extraction."
              : "Camera stream closes automatically after capture or cancel."}
          </span>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleCancel}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>

            {capturedFile ? (
              <>
                <button
                  type="button"
                  onClick={handleRetake}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retake</span>
                </button>
                <button
                  type="button"
                  onClick={handleUsePhoto}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Use Photo</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleCapturePhoto}
                disabled={isStarting || !isStreamReady || Boolean(cameraError)}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Capture Photo</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
