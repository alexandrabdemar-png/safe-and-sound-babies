// Extracted from BarcodeScannerView so the iOS scan session is unit-testable
// without a native device. See the long comment in BarcodeScannerView.tsx:
// on iOS only startScan() + the "barcodesScanned" listener work — scan()
// (Google's ready-made scanner Activity) is Android-only and rejects on iOS,
// which is what made scanning look broken in TestFlight.

export type PermissionState = "granted" | "denied" | "prompt" | "limited" | "prompt-with-rationale";

export type MlKitLike = {
  checkPermissions: () => Promise<{ camera: PermissionState }>;
  requestPermissions: () => Promise<{ camera: PermissionState }>;
  addListener: (
    event: "barcodesScanned",
    cb: (event: { barcodes: Array<{ rawValue?: string }> }) => void,
  ) => Promise<{ remove: () => Promise<void> }>;
  startScan: (options: { formats: unknown[] }) => Promise<void>;
  stopScan: () => Promise<void>;
};

/**
 * iOS sometimes reports UPC-A barcodes as EAN-13 with a leading "0" (13
 * digits). Most lookup databases index the 12-digit UPC-A form.
 */
export function stripEanLeadingZero(value: string): string {
  return /^0\d{12}$/.test(value) ? value.slice(1) : value;
}

export type BarcodeSessionCallbacks = {
  onDetected: (code: string) => void;
  onError?: (message: string) => void;
  /** Toggles the transparent-WebView class so the native preview is visible. */
  setTransparent: (transparent: boolean) => void;
};

export type BarcodeSession = { stop: () => Promise<void> };

export type BarcodeSessionOptions = {
  /**
   * Abort to cancel a session that is still starting (e.g. the scanner
   * unmounted while waiting for permissions). An aborted start never leaves
   * the camera running or the page transparent, and resolves to null.
   */
  signal?: AbortSignal;
};

// There is only one native camera, so only one session may own it. A new
// session takes over from the previous one: it cancels it if it is still
// starting, stops it, and waits for its stopScan()/setTransparent(false) to
// finish before calling startScan(). Without this, a session being torn down
// (e.g. the scanner re-mounting) could land its late stopScan() or
// setTransparent(false) *after* the new startScan() — killing the camera or
// hiding it behind an opaque page, so scanning looked frozen/broken.
type SessionHandle = { supersede: () => Promise<void> };
let currentSession: SessionHandle | null = null;

export async function startBarcodeSession(
  scanner: MlKitLike,
  formats: unknown[],
  { onDetected, onError, setTransparent }: BarcodeSessionCallbacks,
  { signal }: BarcodeSessionOptions = {},
): Promise<BarcodeSession | null> {
  let superseded = false;
  let stopFn: (() => Promise<void>) | null = null;
  let settle!: () => void;
  const startSettled = new Promise<void>((resolve) => (settle = resolve));
  const handle: SessionHandle = {
    supersede: async () => {
      superseded = true;
      await startSettled;
      await stopFn?.();
    },
  };
  const previous = currentSession;
  currentSession = handle;
  const cancelled = () => superseded || !!signal?.aborted;

  try {
    await previous?.supersede();
    if (cancelled()) return null;

    let { camera } = await scanner.checkPermissions();
    if (camera !== "granted" && camera !== "limited") {
      ({ camera } = await scanner.requestPermissions());
    }
    if (cancelled()) return null;
    if (camera !== "granted" && camera !== "limited") {
      onError?.("Camera access is needed to scan barcodes");
      return null;
    }

    let stopPromise: Promise<void> | null = null;
    let detected = false;
    let listener: { remove: () => Promise<void> } | null = null;

    const stop = (): Promise<void> => {
      stopPromise ??= (async () => {
        setTransparent(false);
        try {
          await listener?.remove();
        } catch {
          /* already removed */
        }
        try {
          await scanner.stopScan();
        } catch {
          /* already stopped */
        }
        if (currentSession === handle) currentSession = null;
      })();
      return stopPromise;
    };
    stopFn = stop;

    try {
      listener = await scanner.addListener("barcodesScanned", ({ barcodes }) => {
        if (detected || stopPromise) return;
        const raw = barcodes?.[0]?.rawValue;
        if (!raw) return;
        detected = true;
        void stop().then(() => onDetected(stripEanLeadingZero(raw)));
      });
      if (cancelled()) {
        await stop();
        return null;
      }
      setTransparent(true);
      await scanner.startScan({ formats });
    } catch (e) {
      await stop();
      throw e;
    }

    if (cancelled()) {
      await stop();
      return null;
    }
    return { stop };
  } finally {
    if (!stopFn && currentSession === handle) currentSession = null;
    settle();
  }
}
