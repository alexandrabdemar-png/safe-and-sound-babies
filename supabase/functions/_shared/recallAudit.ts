// Independent recall audit — the decision logic behind the `recall-audit`
// edge function, kept pure (no I/O) so it can be unit-tested.
//
// The scan (scheduled-recall-check, every 30 min) and the SQL health check
// (private.run_recall_health_check) both look at our own pipeline state. This
// audit instead re-reads the government sources directly and asks two
// questions about the audit window (today and yesterday):
//
//   1. Did we save every baby-related recall those sources published?
//      (each one must exist in `recalls` under the same source + source_id)
//   2. Was every family whose product matched a recall actually notified?
//      (every `product_recalls` row created in the window must have
//      notified_at, unless that user turned recall alerts off)
//
// Plus: has a scan succeeded recently, and did every source answer us.

export type AuditStatus = "pass" | "warn" | "fail";

export type AuditCheck = {
  key: string;
  label: string;
  status: AuditStatus;
  detail: string;
};

export type ExpectedRecall = {
  source: string;
  source_id: string;
  title: string;
  recall_date: string | null;
};

export type WindowMatch = {
  user_id: string;
  created_at: string;
  notified_at: string | null;
};

export type AuditInput = {
  now: Date;
  /** Baby-related recalls the sources published in the window. */
  expected: ExpectedRecall[];
  /** `${source}:${source_id}` keys present in our `recalls` table. */
  savedKeys: Set<string>;
  /** product_recalls rows created in the window. */
  matches: WindowMatch[];
  /** Users with recall alerts switched off. */
  alertsOffUserIds: Set<string>;
  /** finished_at of the most recent successful/partial scan, if any. */
  lastGoodScanAt: string | null;
  /** Sources the audit itself could not reach. */
  unreachableSources: string[];
};

export type AuditResult = {
  status: AuditStatus;
  checks: AuditCheck[];
  missing: ExpectedRecall[];
  counts: {
    published: number;
    saved: number;
    missing: number;
    matches: number;
    notified: number;
    unnotified: number;
    alertsOff: number;
  };
};

/** The scan runs every 30 minutes; give a new match time to be picked up. */
export const NOTIFY_GRACE_MS = 45 * 60_000;
/** A scan older than this means the 30-minute schedule has stalled. */
export const SCAN_STALE_MS = 2 * 60 * 60_000;
/** Source pages can lag the API by a little; don't fail on a brand-new recall. */
export const SAVE_GRACE_MS = 60 * 60_000;

export function recallKey(r: { source: string; source_id: string }): string {
  return `${r.source}:${r.source_id}`;
}

function worst(statuses: AuditStatus[]): AuditStatus {
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("warn")) return "warn";
  return "pass";
}

export function evaluateRecallAudit(input: AuditInput): AuditResult {
  const { now, expected, savedKeys, matches, alertsOffUserIds } = input;
  const checks: AuditCheck[] = [];

  // 1. Every published recall saved.
  const seen = new Set<string>();
  const unique = expected.filter((r) => {
    const k = recallKey(r);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const missing = unique.filter((r) => !savedKeys.has(recallKey(r)));
  const lastScanMs = input.lastGoodScanAt ? Date.parse(input.lastGoodScanAt) : NaN;
  // A recall can appear between two scans. If the last good scan was within
  // the grace window, a handful of misses is "not yet", not "lost".
  const scanIsFresh = Number.isFinite(lastScanMs) && now.getTime() - lastScanMs < SAVE_GRACE_MS;
  checks.push({
    key: "recalls_saved",
    label: "Every recall published today and yesterday is saved",
    status: missing.length === 0 ? "pass" : scanIsFresh && missing.length <= 2 ? "warn" : "fail",
    detail:
      missing.length === 0
        ? `${unique.length} baby-related recall${unique.length === 1 ? "" : "s"} published; all saved.`
        : `${missing.length} of ${unique.length} not saved: ${missing
            .slice(0, 5)
            .map((m) => `${m.source.toUpperCase()} "${m.title.slice(0, 80)}"`)
            .join("; ")}${missing.length > 5 ? "; …" : ""}`,
  });

  // 2. Every matched family notified.
  let notified = 0;
  let alertsOff = 0;
  const unnotified: WindowMatch[] = [];
  for (const m of matches) {
    if (m.notified_at) {
      notified++;
      continue;
    }
    if (alertsOffUserIds.has(m.user_id)) {
      alertsOff++;
      continue;
    }
    if (now.getTime() - Date.parse(m.created_at) < NOTIFY_GRACE_MS) continue; // next scan sends it
    unnotified.push(m);
  }
  const familiesWaiting = new Set(unnotified.map((m) => m.user_id)).size;
  checks.push({
    key: "families_notified",
    label: "Every family with a matching product was notified",
    status: unnotified.length === 0 ? "pass" : "fail",
    detail:
      matches.length === 0
        ? "No new product matches today or yesterday."
        : unnotified.length === 0
          ? `${matches.length} new match${matches.length === 1 ? "" : "es"}: ${notified} notified${
              alertsOff ? `, ${alertsOff} with alerts turned off` : ""
            }.`
          : `${unnotified.length} match${unnotified.length === 1 ? "" : "es"} (${familiesWaiting} famil${
              familiesWaiting === 1 ? "y" : "ies"
            }) not notified after ${NOTIFY_GRACE_MS / 60_000} min.`,
  });

  // 3. Scan schedule alive.
  const scanAgeMs = Number.isFinite(lastScanMs) ? now.getTime() - lastScanMs : Infinity;
  checks.push({
    key: "scan_recent",
    label: "Recall scan is running on schedule",
    status: scanAgeMs <= SCAN_STALE_MS ? "pass" : "fail",
    detail: Number.isFinite(scanAgeMs)
      ? `Last successful scan ${Math.round(scanAgeMs / 60_000)} min ago.`
      : "No successful scan found.",
  });

  // 4. Sources reachable (by the audit itself).
  checks.push({
    key: "sources_reachable",
    label: "All recall sources answered",
    status: input.unreachableSources.length === 0 ? "pass" : "warn",
    detail:
      input.unreachableSources.length === 0
        ? "CPSC, FDA and the extra sources all responded."
        : `Couldn't reach ${input.unreachableSources.join(", ")} — recalls from ${
            input.unreachableSources.length === 1 ? "it" : "them"
          } weren't audited this time.`,
  });

  return {
    status: worst(checks.map((c) => c.status)),
    checks,
    missing,
    counts: {
      published: unique.length,
      saved: unique.length - missing.length,
      missing: missing.length,
      matches: matches.length,
      notified,
      unnotified: unnotified.length,
      alertsOff,
    },
  };
}
