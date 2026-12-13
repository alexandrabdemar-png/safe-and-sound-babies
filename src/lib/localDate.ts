/**
 * Calendar date ("YYYY-MM-DD") in the device's own time zone.
 *
 * `new Date().toISOString().slice(0, 10)` is the UTC date, which in the
 * evening in the US is already tomorrow — so date fields defaulted to
 * tomorrow (e.g. a purchase date logged at 8pm ET).
 */
export function localISODate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Adds whole days to a "YYYY-MM-DD" date, staying in local time. */
export function addLocalDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return localISODate(d);
}

/**
 * Timestamp for a picked "YYYY-MM-DD" date: local noon, so the stored
 * instant reads back as the same calendar date in any US time zone
 * (`new Date("2026-12-12")` is UTC midnight = Dec 11 in ET).
 */
export function localDateToTimestamp(dateStr: string): string {
  return new Date(dateStr + "T12:00:00").toISOString();
}
