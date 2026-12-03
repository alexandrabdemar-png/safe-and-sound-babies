import { useEffect, useState } from "react";

/**
 * How long the camera can run without reading a barcode before we offer to
 * let the parent type the product name instead. Worn, curved or glossy
 * labels often never scan, and without a prompt a parent just keeps waving
 * the phone at it.
 */
export const SCAN_MANUAL_ENTRY_DELAY_MS = 5_000;

/**
 * True once `running` has stayed true for `delayMs` without turning off.
 * Resets whenever `running` goes false (camera stopped, code detected,
 * scanner restarted), so every new scan attempt gets the full window.
 */
export function useScanTimeout(running: boolean, delayMs = SCAN_MANUAL_ENTRY_DELAY_MS): boolean {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    setTimedOut(false);
    if (!running) return;
    const t = setTimeout(() => setTimedOut(true), delayMs);
    return () => clearTimeout(t);
  }, [running, delayMs]);

  return timedOut;
}
