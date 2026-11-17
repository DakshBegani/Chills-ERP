"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * QR scanning with the camera owned by THIS component.
 *
 * It replaced html5-qrcode after three attempts to make that library release
 * the camera reliably. The failure was always the same shape: a successful
 * scan navigates away, React unmounts the subtree, and the library's async
 * teardown — which needs its container in the DOM — never finished, so on
 * Android WebView the next scan opened a black preview until the page was
 * reloaded. Chasing it from outside the library did not work because the
 * stream it had opened was never ours to close.
 *
 * Here the <video> is rendered by React and the MediaStream lives in a ref, so
 * teardown is one synchronous function with nothing to race: stop the loop,
 * detach the element, stop the tracks. No library state can go stale, and a
 * reload can never be the only way back.
 *
 * Decoding prefers the platform's own BarcodeDetector (present in Android
 * WebView) and falls back to jsQR, loaded lazily so the parser is only
 * downloaded where it is needed.
 */

type BarcodeDetectorLike = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

const DECODE_INTERVAL_MS = 160;
/** getUserMedia can briefly fail while the previous page still holds the camera. */
const OPEN_ATTEMPTS = 3;
const OPEN_RETRY_MS = 450;

function barcodeDetector(): BarcodeDetectorLike | null {
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!ctor) return null;
  try {
    return new ctor({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

export function QrScanner({
  onCode,
  onMessage,
  cameraFailedMessage
}: {
  /** Called once per accepted scan. Returning false keeps the camera running (e.g. unknown code). */
  onCode: (value: string) => boolean | void;
  onMessage: (message: string) => void;
  cameraFailedMessage: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [isStarting, setIsStarting] = useState(true);

  // Latest callbacks without restarting the camera when the parent re-renders.
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  /** Hands the camera back to the OS. Synchronous, idempotent, nothing to await. */
  const release = useCallback(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    streamRef.current = null;
    if (video) {
      try {
        video.pause();
      } catch {
        // Only the tracks really matter.
      }
      video.srcObject = null;
    }
    if (!stream) return;
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Already stopped.
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let handled = false;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const detector = barcodeDetector();
    let decodeJsQr: typeof import("jsqr").default | null = null;

    async function openCamera() {
      for (let attempt = 1; attempt <= OPEN_ATTEMPTS; attempt += 1) {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false
          });
        } catch (error) {
          // A camera the previous screen has not finished releasing throws
          // NotReadableError/AbortError; a refused permission throws
          // NotAllowedError and will never succeed, so stop asking.
          const name = (error as { name?: string })?.name ?? "";
          if (name === "NotAllowedError" || name === "SecurityError" || attempt === OPEN_ATTEMPTS) throw error;
          await new Promise((resolve) => setTimeout(resolve, OPEN_RETRY_MS));
          if (cancelled) throw error;
        }
      }
      throw new Error("camera unavailable");
    }

    async function decodeFrame() {
      const video = videoRef.current;
      if (!video || handled || cancelled) return;
      if (video.readyState < 2 || !video.videoWidth) return;

      let value: string | undefined;
      if (detector) {
        try {
          const codes = await detector.detect(video);
          value = codes[0]?.rawValue;
        } catch {
          // Some WebViews throw intermittently; the jsQR path below still runs.
        }
      }
      if (!value && context) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frame = context.getImageData(0, 0, canvas.width, canvas.height);
        decodeJsQr ??= (await import("jsqr")).default;
        value = decodeJsQr(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" })?.data;
      }
      if (!value || handled || cancelled) return;

      // The parent decides whether this code is usable; an unknown sticker
      // leaves the camera running so the next one can be tried.
      const accepted = onCodeRef.current(value) !== false;
      if (!accepted) return;
      handled = true;
      try {
        navigator.vibrate?.(40);
      } catch {
        // Optional.
      }
      // Release here as well as in cleanup: accepting a code navigates away,
      // and the camera must be free before the next screen asks for it.
      release();
    }

    async function start() {
      try {
        const stream = await openCamera();
        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        video.srcObject = stream;
        await video.play().catch(() => undefined);
        if (cancelled) {
          release();
          return;
        }
        setIsStarting(false);
        timer = window.setInterval(() => void decodeFrame(), DECODE_INTERVAL_MS);
      } catch {
        if (!cancelled) {
          setIsStarting(false);
          onMessageRef.current(cameraFailedMessage);
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      release();
    };
  }, [cameraFailedMessage, release]);

  return (
    <div className="qr-scanner-surface">
      <video ref={videoRef} playsInline muted autoPlay />
      {isStarting ? <span className="qr-scanner-starting" /> : null}
    </div>
  );
}
