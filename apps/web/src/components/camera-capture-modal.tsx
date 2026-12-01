'use client';

import React, { useEffect, useRef, useState } from 'react';
import { detectBarcodeFromCanvasOrVideo } from '@/lib/local-scanner';

interface CameraCaptureModalProps {
  title?: string;
  enableBarcodeDetection?: boolean;
  onBarcodeDetected?: (barcode: string) => void;
  onCapture: (file: File) => void;
  onClose: () => void;
}

/**
 * Opens a temporary live camera stream (phone rear camera or laptop/desktop webcam)
 * for on-device Barcode detection + single-frame OCR capture. No photo is saved.
 */
export function CameraCaptureModal({
  title = 'Local Camera Scanner (OCR + Barcode • Not Saved)',
  enableBarcodeDetection = true,
  onBarcodeDetected,
  onCapture,
  onClose,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [ready, setReady] = useState(false);
  const [detectedBarcode, setDetectedBarcode] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const stopStream = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };

    async function startCamera() {
      stopStream();
      setReady(false);
      setCameraError(null);
      setDetectedBarcode(null);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera unavailable on this browser. Please upload a photo/PDF below.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err instanceof Error
              ? `Camera permission/device error (${err.message}). Upload an image/PDF instead.`
              : 'Could not access camera. Upload an image/PDF instead.',
          );
        }
      }
    }

    void startCamera();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
      stopStream();
    };
  }, [facingMode, onClose]);

  // Poll live camera frames on-device for barcodes (BarcodeDetector + ZXing fallback)
  useEffect(() => {
    if (!ready || !enableBarcodeDetection) return;
    let active = true;
    const probeCanvas = document.createElement('canvas');

    const timer = window.setInterval(async () => {
      if (!active) return;
      const video = videoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) return;
      probeCanvas.width = video.videoWidth;
      probeCanvas.height = video.videoHeight;
      const ctx = probeCanvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, probeCanvas.width, probeCanvas.height);

      const code = await detectBarcodeFromCanvasOrVideo(probeCanvas);
      if (active && code) {
        setDetectedBarcode(code);
      }
    }, 550);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [ready, enableBarcodeDetection]);

  function stopTracksAndClose() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    onClose();
  }

  function handleSnap() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-scan-${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopTracksAndClose();
        onCapture(file);
      },
      'image/jpeg',
      0.88,
    );
  }

  function handleFallbackFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopTracksAndClose();
    onCapture(file);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-md">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-700/80 bg-slate-900 text-white shadow-2xl animate-ios-scale-in">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-5 py-3.5 text-xs">
          <span className="font-bold uppercase tracking-wide">{title}</span>
          <button
            type="button"
            onClick={stopTracksAndClose}
            className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/20"
          >
            Esc
          </button>
        </div>

        <div className="p-4 space-y-3">
          {cameraError ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/60 p-4 text-xs text-amber-200">
              {cameraError}
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-lg bg-black aspect-[4/3] flex items-center justify-center">
              <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
              {!ready && (
                <span className="absolute text-xs text-slate-300">Starting camera preview...</span>
              )}
              {detectedBarcode && (
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 rounded-lg bg-emerald-600/95 px-3 py-2 text-xs font-semibold text-white shadow">
                  <span>Barcode Detected: {detectedBarcode}</span>
                  {onBarcodeDetected && (
                    <button
                      type="button"
                      onClick={() => {
                        const code = detectedBarcode;
                        stopTracksAndClose();
                        onBarcodeDetected(code);
                      }}
                      className="rounded bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50"
                    >
                      Use Barcode
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <p className="text-[11px] text-slate-400">
            100% On-Device Local OCR + Barcode Scanner — zero external AI API, and no raw photo is uploaded unless saved.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Switch Camera
              </button>
              <label className="cursor-pointer rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
                Upload Photo / PDF
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  onChange={handleFallbackFile}
                  className="hidden"
                />
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={stopTracksAndClose}
                className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!ready}
                onClick={handleSnap}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                Click & Scan OCR
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ProductScanControlsProps {
  scanning: boolean;
  statusText?: string | null;
  onFileSelected: (file: File) => void;
  onBarcodeDetected?: (barcode: string) => void;
  compact?: boolean;
  cameraLabel?: string;
  uploadLabel?: string;
}

export function ProductScanControls({
  scanning,
  statusText,
  onFileSelected,
  onBarcodeDetected,
  compact = false,
  cameraLabel = 'Camera Scan (OCR + Barcode)',
  uploadLabel = 'Upload Photo / PDF',
}: ProductScanControlsProps) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const btnClass = compact
    ? 'rounded border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50'
    : 'rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50';

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={scanning}
          onClick={() => setCameraOpen(true)}
          className={btnClass}
        >
          {scanning ? statusText || 'Scanning Locally...' : cameraLabel}
        </button>
        <label className={`cursor-pointer ${btnClass}`}>
          {uploadLabel}
          <input
            type="file"
            accept="image/*,application/pdf,.pdf"
            disabled={scanning}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onFileSelected(file);
            }}
            className="hidden"
          />
        </label>
      </div>
      {cameraOpen && (
        <CameraCaptureModal
          enableBarcodeDetection
          onBarcodeDetected={onBarcodeDetected}
          onCapture={(file) => onFileSelected(file)}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </>
  );
}
