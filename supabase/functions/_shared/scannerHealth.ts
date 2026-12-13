// Daily barcode-scanner check (run by the `scanner-health` edge function).
//
// The camera part of the scanner is covered by unit tests
// (src/lib/barcodeValidation.test.ts, nativeBarcodeSession.test.ts). What can
// break silently in production is the lookup: a product database going down,
// changing its API, or rate-limiting us. This checks, from our own servers:
//
//   1. End to end: a well-known barcode resolves to the right product
//      through the same lookupProduct() the app's lookup-product function uses.
//   2. Each free database answers (200 found / 404 not found both count as up).
//   3. The paid fallbacks have their API keys configured.
import { lookupProduct, type PaidSourceConfig } from "./lookupProduct.ts";
import type { AuditCheck, AuditStatus } from "./recallAudit.ts";

/** Nutella 400g — a long-standing, fully populated Open Food Facts entry. */
export const KNOWN_BARCODE = "3017620422003";
export const KNOWN_NAME = /nutella/i;

const FREE_SOURCES: Array<{ name: string; url: (code: string) => string }> = [
  { name: "Open Food Facts", url: (c) => `https://world.openfoodfacts.org/api/v2/product/${c}.json` },
  { name: "Open Products Facts", url: (c) => `https://world.openproductsfacts.org/api/v2/product/${c}.json` },
  { name: "Open Beauty Facts", url: (c) => `https://world.openbeautyfacts.org/api/v2/product/${c}.json` },
  { name: "UPCitemdb", url: (c) => `https://api.upcitemdb.com/prod/trial/lookup?upc=${c}` },
];

async function probe(fetchImpl: typeof fetch, url: string): Promise<{ up: boolean; detail: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchImpl(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (res.status === 429) return { up: false, detail: "rate-limited (HTTP 429)" };
    if (res.status !== 200 && res.status !== 404) return { up: false, detail: `HTTP ${res.status}` };
    await res.json(); // must still be JSON — catches HTML error pages
    return { up: true, detail: `HTTP ${res.status}` };
  } catch (err) {
    return { up: false, detail: err instanceof Error ? err.message : "no response" };
  } finally {
    clearTimeout(timer);
  }
}

function worst(s: AuditStatus[]): AuditStatus {
  return s.includes("fail") ? "fail" : s.includes("warn") ? "warn" : "pass";
}

export async function runScannerHealth(
  fetchImpl: typeof fetch,
  paid: PaidSourceConfig,
): Promise<{ status: AuditStatus; checks: AuditCheck[] }> {
  const checks: AuditCheck[] = [];

  const result = await lookupProduct(KNOWN_BARCODE, fetchImpl, paid).catch(() => null);
  const name = result?.name ?? "";
  checks.push({
    key: "scanner_end_to_end",
    label: "A test barcode finds the right product",
    status: result && KNOWN_NAME.test(`${name} ${result.brand ?? ""}`) ? "pass" : "fail",
    detail: result
      ? `${KNOWN_BARCODE} → "${name || "no name"}" via ${result.source}.`
      : `${KNOWN_BARCODE} returned nothing — parents scanning products would see "not found".`,
  });

  const probes = await Promise.all(FREE_SOURCES.map(async (s) => ({ s, r: await probe(fetchImpl, s.url(KNOWN_BARCODE)) })));
  const down = probes.filter((p) => !p.r.up);
  checks.push({
    key: "scanner_sources",
    label: "Every product database is answering",
    // One database down still leaves the others; all down means scanning is broken.
    status: down.length === 0 ? "pass" : down.length === probes.length ? "fail" : "warn",
    detail:
      down.length === 0
        ? `${probes.map((p) => p.s.name).join(", ")} all responded.`
        : `Not answering: ${down.map((p) => `${p.s.name} (${p.r.detail})`).join("; ")}.`,
  });

  const missingKeys = [
    !paid.goUpcApiKey ? "Go-UPC" : null,
    !paid.barcodeLookupApiKey ? "Barcode Lookup" : null,
  ].filter(Boolean);
  checks.push({
    key: "scanner_paid_fallbacks",
    label: "Paid fallback databases are configured",
    status: missingKeys.length === 0 ? "pass" : "warn",
    detail:
      missingKeys.length === 0
        ? "Go-UPC and Barcode Lookup keys are set."
        : `No API key for ${missingKeys.join(" and ")} — barcodes missing from the free databases won't be found.`,
  });

  return { status: worst(checks.map((c) => c.status)), checks };
}
