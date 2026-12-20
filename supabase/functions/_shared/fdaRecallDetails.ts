// FDA enforcement records do not necessarily have a public announcement.
// Prefer a known announcement; enforcement JSON is not a parent-facing page.
export const FDA_RECALLS_PAGE = "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts";
export const TRACTOR_WHEELS_NOTICE = "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/once-upon-farm-recalls-all-lots-and-varieties-tractor-wheels-organic-toddler-soft-baked-bars-due";

export function fdaRecordUrl(record: { event_id?: string; recall_number?: string }): string {
  if (record.event_id === "100264") return TRACTOR_WHEELS_NOTICE;
  return FDA_RECALLS_PAGE;
}

/** Repair legacy saved/cached API links without discarding readable announcements. */
export function readableFdaUrl(url: string): string {
  try {
    if (new URL(url).hostname.toLowerCase() === "api.fda.gov") return FDA_RECALLS_PAGE;
  } catch {
    // The caller handles missing links; unrelated links remain unchanged.
  }
  return url;
}

export function fdaAffectedCodes(record: { code_info?: string; more_code_info?: string }): string | null {
  return [record.code_info, record.more_code_info].map((s) => s?.trim()).filter(Boolean).join("; ") || null;
}

export function canCompareRecallLot(pattern: string | null | undefined): boolean {
  return !!pattern && !/best\s*(?:by|if|before)|expir|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2}|all\s+lots/i.test(pattern);
}

// Missing details from older callers must not erase saved source information.
export function recallCodeFields(lotPattern?: string | null): { lot_pattern?: string } {
  return lotPattern?.trim() ? { lot_pattern: lotPattern.trim() } : {};
}