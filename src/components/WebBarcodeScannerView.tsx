import { hapticSuccess } from "@/lib/haptic";
import { useEffect, useId, useRef, useState } from "react";
import { validateBarcode } from "@/lib/barcodeValidation";
import {
  Html5Qrcode,
  Html5QrcodeSupportedFormats,
  Html5QrcodeScannerState,
  type Html5QrcodeCameraScanConfig,
} from "html5-qrcode";
import { Flashlight, FlashlightOff, Keyboard, Loader2 } from "lucide-react";
import { useScanTimeout } from "@/hooks/useScanTimeout";

// Reads UPC-A, UPC-E, EAN-13, EAN-8 (retail product barcodes) and QR codes.
// html5-qrcode's `useBarCodeDetectorIfSupported` makes it use the native
// BarcodeDetector Web API directly when the browser supports it (fast,
// hardware-accelerated on most Android/Chrome), and falls back to its own
// pure-JS decoder automatically everywhere else (Safari, Firefox, etc.) —
// this is the same "BarcodeDetector primary, JS library fallback" behavior
// the product spec asks for, without us having to hand-roll the feature
// detection and dual code paths ourselves.
//
// This is the fallback path used on web and Android, and on iOS when
// VisionKit's native scanner isn't available (pre-iOS 16). See
// BarcodeScannerView.tsx for the platform dispatcher that picks between
// this and the native VisionKit scanner.
const SCAN_FORMATS = [
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
];

const SCAN_CONFIG: Html5QrcodeCameraScanConfig = {
  fps: 10,
  videoConstraints: {
    facingMode: "environment",
    // Cap resolution — every extra pixel is decoded on every frame, and
    // phone cameras default far higher than a barcode needs.
    width: { ideal: 1280 },
    height: { ideal: 720 },
  },
};

export type BarcodeScannerViewProps = {
  onDetected: (code: string) => void;
  onError?: (message: string) => void;
  /** Called when the user explicitly cancels/backs out of the scanner, if the active scanner implementation supports reporting that separately from an error. */
  onCancel?: () => void;
  /**
   * When set, a "Type the name instead" button appears if nothing has scanned
   * after a few seconds (see SCAN_MANUAL_ENTRY_DELAY_MS). The scanner stops
   * itself before calling this.
   */
  onManualEntry?: () => void;
  onSearchProduct?: () => void;
  onTakePhoto?: () => void;
  /** Set false to stop the camera without unmounting the component. */
  active?: boolean;
  className?: string;
};

export function WebBarcodeScannerView({
  onDetected,
  onError,
  onManualEntry,
  onSearchProduct,
  active = true,
  className,
}: BarcodeScannerViewProps) {
  const rawId = useId();
  const containerId = `barcode-scanner-${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const detectedRef = useRef(false);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detected, setDetected] = useState(false);
  // Flashlight: only offered when this camera reports a torch.
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const showManualPrompt = useScanTimeout(active && !starting && !error && !detected);
  // Latest callbacks, so the camera effect doesn't restart on every parent
  // re-render but also never calls a stale closure from the first render.
  const onDetectedRef = useRef(onDetected);
  const onErrorRef = useRef(onError);
  onDetectedRef.current = onDetected;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    detectedRef.current = false;
    setDetected(false);
    setStarting(true);
    setError(null);
    setTorchSupported(false);
    setTorchOn(false);

    const scanner = new Html5Qrcode(containerId, {
      formatsToSupport: SCAN_FORMATS,
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    });
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: "environment" },
        SCAN_CONFIG,
        (decodedText) => {
          if (detectedRef.current) return;
          // Skip anything that isn't a retail product code and keep scanning.
          if (!validateBarcode(decodedText).ok) return;
          detectedRef.current = true;
          setDetected(true);
          hapticSuccess();
          onDetectedRef.current(decodedText);
        },
        () => {
          // Per-frame "nothing decoded yet" callback — expected on nearly
          // every frame while the user lines up the barcode, not an error.
        },
      )
      .then(() => {
        if (cancelled) {
          // Unmounted (or `active` flipped off) while start() was still in
          // flight — the cleanup below already ran and had nothing to stop
          // at the time, so the camera is still acquired. Release it now,
          // otherwise the stream leaks until the tab is closed.
          scanner
            .stop()
            .then(() => scanner.clear())
            .catch(() => {});
          return;
        }
        setStarting(false);
        try {
          setTorchSupported(
            scanner.getRunningTrackCameraCapabilities().torchFeature().isSupported(),
          );
        } catch {
          // No torch information from this browser: leave the button hidden.
        }
      })
      .catch((e) => {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : "Could not start camera";
        setError(msg);
        setStarting(false);
        onErrorRef.current?.(msg);
      });

    return () => {
      cancelled = true;
      scannerRef.current = null;
      if (scanner.getState() === Html5QrcodeScannerState.NOT_STARTED) return;
      scanner
        .stop()
        .then(() => scanner.clear())
        .catch(() => {
          // Camera may already be gone (tab backgrounded, permissions
          // revoked mid-scan) — nothing actionable to do here.
        });
    };
  }, [active, containerId]);

  async function toggleTorch() {
    const scanner = scannerRef.current;
    if (!scanner) return;
    const next = !torchOn;
    try {
      await scanner.getRunningTrackCameraCapabilities().torchFeature().apply(next);
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  return (
    <div className={className}>
      {torchSupported && !detected && !error && (
        <button
          type="button"
          onClick={() => void toggleTorch()}
          aria-pressed={torchOn}
          aria-label={torchOn ? "Turn flashlight off" : "Turn flashlight on"}
          className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white"
        >
          {torchOn ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
        </button>
      )}
      <div
        id={containerId}
        className="h-full w-full overflow-hidden [&_video]:h-full [&_video]:w-full [&_video]:object-cover"
      />
      {starting && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40 text-white">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}
      {showManualPrompt && onManualEntry && !onSearchProduct && (
        <div className="absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 rounded-2xl bg-black/70 px-4 py-3 text-center text-white">
          <p className="font-body text-xs">Having trouble scanning?</p>
          <button
            type="button"
            onClick={() => {
              detectedRef.current = true;
              onManualEntry();
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 font-body text-sm font-semibold text-black"
          >
            <Keyboard className="h-4 w-4" /> Type the name instead
          </button>
        </div>
      )}
    </div>
  );
}
