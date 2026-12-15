// The last 50 barcode lookups, kept on the device so a product scanned
// before shows instantly; the caller still refreshes it in the background.
import { normalizeBarcode } from "@/lib/normalizeBarcode";

export const SCAN_CACHE_KEY = "pom.scanCache.v1";
export const SCAN_CACHE_LIMIT = 50;

export type CachedScan<T> = { key: string; savedAt: number; value: T };

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readAll<T>(storage: StorageLike): CachedScan<T>[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SCAN_CACHE_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as CachedScan<T>[]) : [];
  } catch {
    return [];
  }
}

export function readCachedScan<T>(
  barcode: string,
  storage: StorageLike | null = defaultStorage(),
): T | null {
  const key = normalizeBarcode(barcode);
  if (!storage || !key) return null;
  return readAll<T>(storage).find((entry) => entry.key === key)?.value ?? null;
}

export function writeCachedScan<T>(
  barcode: string,
  value: T,
  storage: StorageLike | null = defaultStorage(),
): void {
  const key = normalizeBarcode(barcode);
  if (!storage || !key) return;
  const rest = readAll<T>(storage).filter((entry) => entry.key !== key);
  const next = [{ key, savedAt: Date.now(), value }, ...rest].slice(0, SCAN_CACHE_LIMIT);
  try {
    storage.setItem(SCAN_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the scan still works, just without the shortcut.
  }
}
