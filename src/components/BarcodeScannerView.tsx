import { hapticSuccess } from "@/lib/haptic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Flashlight, FlashlightOff, Keyboard, Loader2, X } from "lucide-react";
import { useScanTimeout } from "@/hooks/useScanTimeout";
import {
  WebBarcodeScannerView,
  type BarcodeScannerViewProps,
} from "@/components/WebBarcodeScannerView";
import { useIsNativeIOS } from "@/hooks/useIsNativeIOS";
import {
  startBarcodeSession,
  type BarcodeSession,
  type MlKitLike,
} from "@/lib/nativeBarcodeSession";
import { validateBarcode } from "@/lib/barcodeValidation";
import { ScannerAlternatives } from "@/components/ScannerAlternatives";

// Platform dispatcher: uses the native ML Kit barcode scanner
// (@capacitor-mlkit/barcode-scanning — Google's ML Kit on-device detector)
// when running as a native iOS build, falling back to the web-based scanner
// (html5-qrcode, see WebBarcodeScannerView.tsx) everywhere else.
//
// IMPORTANT (this was the TestFlight bug): the plugin exposes TWO scanning
// APIs and they are NOT both available on iOS.
//   • scan()      → Google's ready-made code-scanner *Activity*. Android only.
//                   On iOS it rejects ("not implemented"/"not available"), so
//                   the scanner appeared permanently broken in TestFlight
//                   while working fine in the browser preview.
//   • startScan() → starts the camera session behind the WebView and streams
//                   results through the `barcodeScanned` listener. This is
//                   the supported iOS path, and it requires the WebView to be
//                   made transparent so the native preview shows through
//                   (see `.barcode-scanner-active` in src/styles.css).
// We now use startScan() on iOS and keep scan() for other native platforms.
export function BarcodeScannerView(props: BarcodeScannerViewProps) {
  const isNativeIOS = useIsNativeIOS();
  const [nativeAvailable, setNativeAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    if (isNativeIOS === null) return;
    if (!isNativeIOS) {
      setNativeAvailable(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { BarcodeScanner } = await import(
          "@capacitor-mlkit/barcode-scanning"
        );
        const { supported } = await BarcodeScanner.isSupported();
        if (!cancelled) setNativeAvailable(supported);
      } catch {
        // The plugin isn't available (e.g. a web preview build that never
        // bundled it) — that's expected on web, fall back.
        if (!cancelled) setNativeAvailable(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isNativeIOS]);

  // Still checking — render nothing rather than flashing the web camera
  // preview for a frame on a device that's about to use the native one.
  if (nativeAvailable === null) return null;

  if (nativeAvailable) {
    return <NativeMlKitBarcodeScannerView {...props} />;
  }

  return <WebBarcodeScannerView {...props} />;
}

const SCANNER_ACTIVE_CLASS = "barcode-scanner-active";

function setPageTransparent(transparent: boolean) {
  const method = transparent ? "add" : "remove";
  document.documentElement.classList[method](SCANNER_ACTIVE_CLASS);
  document.body.classList[method](SCANNER_ACTIVE_CLASS);
}

function NativeMlKitBarcodeScannerView({
  onDetected,
  onError,
  onCancel,
  onManualEntry,
  onSearchProduct,
  onTakePhoto,
  active = true,
  className,
}: BarcodeScannerViewProps) {
  const detectedRef = useRef(false);
  const stopRef = useRef<(() => Promise<void>) | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [sessionRunning, setSessionRunning] = useState(false);
  // Flashlight: only offered when the phone reports one.
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const showManualPrompt = useScanTimeout(active && sessionRunning && !permissionDenied);

  // Callers pass fresh inline callbacks on every render. Keep the latest ones
  // in refs so the camera effect below depends only on `active` — previously
  // it listed these callbacks as deps, so ANY parent re-render tore down and
  // restarted the native camera session mid-scan.
  const onDetectedRef = useRef(onDetected);
  const onErrorRef = useRef(onError);
  const onCancelRef = useRef(onCancel);
  const onManualEntryRef = useRef(onManualEntry);
  const onSearchProductRef = useRef(onSearchProduct);
  const onTakePhotoRef = useRef(onTakePhoto);
  onDetectedRef.current = onDetected;
  onErrorRef.current = onError;
  onCancelRef.current = onCancel;
  onManualEntryRef.current = onManualEntry;
  onSearchProductRef.current = onSearchProduct;
  onTakePhotoRef.current = onTakePhoto;

  const cancel = useCallback(() => {
    if (detectedRef.current) return;
    detectedRef.current = true;
    void stopRef.current?.();
    onCancelRef.current?.();
  }, []);

  // Stop the native camera first: it sits behind a transparent page, so the
  // parent's text field wouldn't be visible until the session ends.
  const manualEntry = useCallback(() => {
    if (detectedRef.current) return;
    detectedRef.current = true;
    setSessionRunning(false);
    void (stopRef.current?.() ?? Promise.resolve()).finally(() => {
      onManualEntryRef.current?.();
    });
  }, []);

  const chooseAlternative = (callback: (() => void) | undefined) => {
    if (detectedRef.current) return;
    detectedRef.current = true;
    setSessionRunning(false);
    void (stopRef.current?.() ?? Promise.resolve()).finally(() => callback?.());
  };

  useEffect(() => {
    if (!active) return;
    detectedRef.current = false;
    setPermissionDenied(false);
    setSessionRunning(false);
    let cancelled = false;
    const abort = new AbortController();
    let session: BarcodeSession | null = null;

    (async () => {
      const { BarcodeScanner, BarcodeFormat } = await import(
        "@capacitor-mlkit/barcode-scanning"
      );
      if (cancelled) return;

      // Retail product codes only. Baby-gear boxes also carry QR codes,
      // Code 128 serial/lot labels and shipping codes; with those enabled the
      // camera often locked onto one of them first, which then failed as
      // "not a recognized product code" and dropped parents into the manual
      // form — the scanner looked broken.
      const formats = [
        BarcodeFormat.UpcA,
        BarcodeFormat.UpcE,
        BarcodeFormat.Ean13,
        BarcodeFormat.Ean8,
      ];

      try {
        session = await startBarcodeSession(
          BarcodeScanner as unknown as MlKitLike,
          formats,
          {
            onDetected: (code) => {
              if (detectedRef.current) return;
              // Not a product barcode (e.g. a stray code next to the UPC):
              // keep the camera running instead of ending the scan.
              if (!validateBarcode(code).ok) return;
              detectedRef.current = true;
              setSessionRunning(false);
              hapticSuccess();
              onDetectedRef.current(code);
            },
            onError: (message) => {
              if (cancelled) return;
              setPermissionDenied(true);
              onErrorRef.current?.(message);
            },
            setTransparent: setPageTransparent,
          },
          { signal: abort.signal },
        );
        if (cancelled) {
          await session?.stop();
          return;
        }
        stopRef.current = session?.stop ?? null;
        if (session) {
          setSessionRunning(true);
          setTorchOn(false);
          BarcodeScanner.isTorchAvailable()
            .then(({ available }) => {
              if (!cancelled) setTorchAvailable(available);
            })
            .catch(() => {});
        }
      } catch (e) {
        if (cancelled || detectedRef.current) return;
        const message =
          e instanceof Error ? e.message : "Could not start scanner";
        if (/cancel/i.test(message)) {
          onCancelRef.current?.();
        } else {
          onErrorRef.current?.(message);
        }
      }
    })();

    return () => {
      cancelled = true;
      abort.abort();
      stopRef.current = null;
      setSessionRunning(false);
      if (session) {
        void session.stop();
      } else {
        // Unmounted before the session existed. The aborted start cleans up
        // after itself; this just makes sure the app is never left invisible.
        setPageTransparent(false);
      }
    };
  }, [active]);

  const toggleTorch = async () => {
    try {
      const { BarcodeScanner } = await import("@capacitor-mlkit/barcode-scanning");
      await BarcodeScanner.toggleTorch();
      const { enabled } = await BarcodeScanner.isTorchEnabled();
      setTorchOn(enabled);
    } catch {
      setTorchAvailable(false);
    }
  };

  // Camera never started (e.g. permission declined): there is no native
  // preview to overlay, so rendering a full-screen layer would just swallow
  // every tap on the error message and the page's own back/close controls.
  if (permissionDenied) {
    return (
      <div className={className}>
        <div className="flex h-full w-full items-center justify-center bg-black/60 p-6 text-center text-sm text-white">
          Camera access is needed to scan barcodes
        </div>
      </div>
    );
  }

  return (
    <div className={className}>
      {/* Stays visible while the rest of the page is transparent (see the
          .barcode-scanner-active rules in styles.css) so the user always has
          a way out of the native camera session. */}
      <div className="barcode-scanner-ui pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-between p-6">
        <div className="flex w-full justify-end gap-2">
          {torchAvailable && sessionRunning && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              aria-pressed={torchOn}
              aria-label={torchOn ? "Turn flashlight off" : "Turn flashlight on"}
              className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white"
            >
              {torchOn ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
            </button>
          )}
          <button
            type="button"
            onClick={cancel}
            aria-label="Close scanner"
            className="pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="h-40 w-64 rounded-2xl border-2 border-white/70" />
        {(showManualPrompt || onSearchProduct) && onManualEntry ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl bg-black/70 px-4 py-3 text-center text-white">
            <p className="text-sm">Point the camera at the barcode</p>
            {onSearchProduct ? <ScannerAlternatives
              onManualEntry={manualEntry}
              onSearchProduct={() => chooseAlternative(onSearchProductRef.current)}
              onTakePhoto={onTakePhoto ? () => chooseAlternative(onTakePhotoRef.current) : undefined}
            /> : <button
              type="button"
              onClick={manualEntry}
              className="pointer-events-auto inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black"
            >
              <Keyboard className="h-4 w-4" /> Type the name instead
            </button>}
          </div>
        ) : (
          <p className="rounded-full bg-black/60 px-4 py-2 text-center text-sm text-white">
            {permissionDenied
              ? "Camera access is needed to scan barcodes"
              : "Point the camera at the barcode"}
          </p>
        )}
      </div>
      {!permissionDenied && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40 text-white">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}
    </div>
  );
}
