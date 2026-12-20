// Pure helpers extracted from recall-radar.tsx so the merge/dedupe/mapping
// logic is unit-testable independent of network calls and React.
import type { CpscRecall } from "@/lib/cpscSearch";
import { CRITICAL_RECALLS } from "@/lib/recallCheck";

export type RadarRecall = {
  id: string;
  source: string;
  title: string;
  description: string;
  dateLabel: string | null;
  sortDate: number;
  url: string;
  official: boolean;
  /**
   * Affected batch/lot code(s), when the source data specifies them.
   * Only ever populated from our own `recalls` table (mapExtraResults) —
   * the live CPSC/FDA APIs (mapCpscResults) don't return a structured lot
   * field, so this is always null for those.
   */
  lotPattern: string | null;
  /**
   * The id this saved recall had before saved CPSC/FDA rows started sharing
   * the live feed's id. Families may have marked a recall reviewed under it.
   */
  legacyId?: string;
  /** The issuing agency's own category label, when it gives one. */
  category?: string | null;
  /** The agency's own alert/reference number, when we have it (shown for
   * EU Safety Gate, whose site can't be deep-linked to a single alert). */
  referenceNumber?: string | null;
};

/** Recall Radar (and the Home preview) only list recalls from this window. */
export const RECALL_RADAR_DAYS = 30;
/** Recalls newer than this get a "New" tag in the list. */
export const RECALL_NEW_DAYS = 7;
const DAY_MS = 86_400_000;

/** The recall's real publication time, or 0 when unknown. Curated critical
 * alerts carry a synthetic sortDate (to pin them), so read their date label. */
export function recallPublishedAt(r: RadarRecall): number {
  if (r.source === "critical") {
    const t = r.dateLabel ? new Date(r.dateLabel).getTime() : NaN;
    return Number.isFinite(t) ? t : 0;
  }
  return Number.isFinite(r.sortDate) && r.sortDate > 0 ? r.sortDate : 0;
}

/**
 * Keeps only recalls published in the last `days` days. Undated recalls are
 * dropped: we can't honestly say they're from this month. This is what keeps
 * years-old notices (a 2020 or 2023 recall still sitting in our table) off
 * Recall Radar.
 */
export function keepRecentRecalls(
  recalls: RadarRecall[],
  now: Date = new Date(),
  days = RECALL_RADAR_DAYS,
): RadarRecall[] {
  const cutoff = now.getTime() - days * DAY_MS;
  // A day of slack in the future for time-zone differences in agency dates.
  const ceiling = now.getTime() + DAY_MS;
  return recalls.filter((r) => {
    const t = recallPublishedAt(r);
    return t > 0 && t >= cutoff && t <= ceiling;
  });
}

export function isNewRecall(r: RadarRecall, now: Date = new Date()): boolean {
  const t = recallPublishedAt(r);
  return t > 0 && t >= now.getTime() - RECALL_NEW_DAYS * DAY_MS;
}

/** Newest first, critical alerts pinned on top; ties broken A–Z. */
export function sortRecallsNewestFirst(recalls: RadarRecall[]): RadarRecall[] {
  return [...recalls].sort((a, b) => {
    const aCritical = a.source === "critical";
    const bCritical = b.source === "critical";
    if (aCritical !== bCritical) return aCritical ? -1 : 1;
    const diff = recallPublishedAt(b) - recallPublishedAt(a);
    if (diff !== 0) return diff;
    return sortableTitle(a.title).localeCompare(sortableTitle(b.title), undefined, {
      sensitivity: "base",
      numeric: true,
    });
  });
}

export type ExtraRecallRow = {
  id: string;
  source: string;
  source_id?: string | null;
  title: string;
  description: string | null;
  hazard: string | null;
  url: string | null;
  recall_date: string | null;
  official: boolean;
  lot_pattern: string | null;
  category?: string | null;
};

/** Maps CPSC/FDA API results into RadarRecall. Guards against malformed
 * entries (missing RecallID, etc.) from the third-party API instead of
 * letting one bad row throw and blank the whole page. */
export function mapCpscResults(cpscResults: CpscRecall[]): RadarRecall[] {
  return cpscResults
    .filter((r) => typeof r?.RecallID === "string" && r.RecallID.length > 0)
    .map((r) => ({
      id: r.RecallID.startsWith("fda-") ? r.RecallID : `cpsc-${r.RecallID}`,
      source: r.RecallID.startsWith("fda-") ? "fda" : "cpsc",
      title: r.RecallHeading ?? "Recall notice",
      description:
        r.Products?.map((p) => p.Description || p.Name)
          .filter(Boolean)
          .join("; ") ?? "",
      dateLabel: r.RecallDate
        ? new Date(r.RecallDate).toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          })
        : null,
      sortDate: r.RecallDate ? new Date(r.RecallDate).getTime() : 0,
      url: r.URL ?? "",
      official: true,
      lotPattern: null,
    }));
}

export function mapCriticalRecalls(): RadarRecall[] {
  return CRITICAL_RECALLS.map((c) => ({
    id: `critical-${c.id}`,
    source: "critical",
    title: c.title,
    description: c.reason,
    dateLabel: c.date || null,
    sortDate: Number.MAX_SAFE_INTEGER,
    url: c.url,
    official: true,
    lotPattern: null,
  }));
}

export function mapExtraResults(rows: ExtraRecallRow[]): RadarRecall[] {
  return rows
    .filter((r) => r && typeof r.id === "string" && typeof r.source === "string")
    .map((r) => ({
      // A saved CPSC/FDA recall uses the same id as the same recall arriving
      // from the live feed, so it is listed once and a "reviewed" mark holds
      // whichever copy is shown.
      id:
        (r.source === "cpsc" || r.source === "fda") && r.source_id
          ? `${r.source}-${r.source_id}`
          : `${r.source}-${r.id}`,
      legacyId: `${r.source}-${r.id}`,
      source: r.source,
      title: r.title ?? "Recall notice",
      // EU Safety Gate's "hazard" is only the alert group ("Consumer"), which
      // told parents nothing; its description is the actual defect.
      description:
        r.source === "eu_safety_gate"
          ? (r.description ?? r.hazard ?? "")
          : (r.hazard ?? r.description ?? ""),
      dateLabel: r.recall_date
        ? new Date(r.recall_date).toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          })
        : null,
      sortDate: r.recall_date ? new Date(r.recall_date).getTime() : 0,
      url: r.url ?? "",
      official: r.official,
      lotPattern: r.lot_pattern ?? null,
      category: r.category ?? null,
      ...(r.source === "eu_safety_gate" && r.source_id ? { referenceNumber: r.source_id } : {}),
    }));
}

export type RecallFetchStatus = {
  /** Set only when nothing loaded at all — recall-radar.tsx shows a
   * blocking error state instead of the list in this case. */
  error: string | null;
  /** Human-readable source labels that failed to load, shown as a
   * dismissible degraded-data banner above an otherwise-usable list. */
  degradedSources: string[];
};

/**
 * Decides what recall-radar.tsx should show given which of its two
 * sources failed and how many recalls ended up merged — extracted so this
 * decision (blocking error vs. degraded banner vs. nothing) is unit
 * testable independent of React/network calls.
 *
 * Note on wording: "CPSC & FDA" genuinely is a live API fetch, so a
 * failure there really did go unanswered. "USDA FSIS, NHTSA, Health
 * Canada & EU Safety Gate" is different — those aren't fetched live at
 * all; they're read from our own `recalls` table, pre-synced daily by a
 * scheduled job. A failure there means *our database read* failed, not
 * that those agencies "didn't respond" — the caller's copy should reflect
 * that rather than implying a live external timeout for a source that was
 * never contacted live in the first place.
 */
export function classifyRecallFetchStatus(
  cpscFailed: boolean,
  extraFailed: boolean,
  mergedCount: number,
): RecallFetchStatus {
  const failedSources: string[] = [];
  if (cpscFailed) failedSources.push("CPSC & FDA");
  if (extraFailed) failedSources.push("USDA FSIS, NHTSA, Health Canada & EU Safety Gate");

  if (failedSources.length === 0) {
    return { error: null, degradedSources: [] };
  }
  if (mergedCount === 0) {
    return {
      error:
        "Couldn't reach the recall databases right now. Try again in a moment or visit cpsc.gov/Recalls directly.",
      degradedSources: [],
    };
  }
  return { error: null, degradedSources: failedSources };
}

/**
 * Filters out recalls the user has already marked as done. Extracted as a
 * pure function so "a dismissed recall stays hidden" is unit-testable
 * without a live Supabase round-trip.
 */
export function filterDismissedRecalls(
  recalls: RadarRecall[],
  dismissedIds: Set<string>,
): RadarRecall[] {
  return recalls.filter((r) => !isRecallDismissed(r, dismissedIds));
}

export function isRecallDismissed(recall: RadarRecall, dismissedIds: Set<string>): boolean {
  return dismissedIds.has(recall.id) || (!!recall.legacyId && dismissedIds.has(recall.legacyId));
}

/** Dedupe by id and by lowercased title (across sources), then sort newest-first. */
export function mergeRecallSources(...groups: RadarRecall[][]): RadarRecall[] {
  const seen = new Set<string>();
  const seenIds = new Set<string>();
  const merged = groups.flat().filter((item) => {
    const key = item.title.toLowerCase().trim();
    if (seen.has(key) || seenIds.has(item.id)) return false;
    seen.add(key);
    seenIds.add(item.id);
    return true;
  });
  merged.sort((a, b) => b.sortDate - a.sortDate);
  return merged;
}

/** Title used for A–Z ordering: ignores leading quotes/punctuation so a
 * recall titled "“Brand” Bottles…" files under B, not before A. */
function sortableTitle(title: string): string {
  return title.replace(/^[^\p{L}\p{N}]+/u, "");
}

/**
 * Orders Recall Radar alphabetically by title (case-insensitive, numbers in
 * natural order). Curated critical alerts stay pinned at the top: they are
 * the most serious recalls and must not get buried mid-list.
 */
export function sortRecallsAlphabetically(recalls: RadarRecall[]): RadarRecall[] {
  return [...recalls].sort((a, b) => {
    const aCritical = a.source === "critical";
    const bCritical = b.source === "critical";
    if (aCritical !== bCritical) return aCritical ? -1 : 1;
    return sortableTitle(a.title).localeCompare(sortableTitle(b.title), undefined, {
      sensitivity: "base",
      numeric: true,
    });
  });
}
