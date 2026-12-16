// Supabase Edge Function: recall-audit
//
// Independent twice-daily audit (called at 8am and 7pm ET by a scheduled
// check): re-reads CPSC, FDA and the extra recall sources directly, then
// confirms that (1) every baby-related recall they published today or
// yesterday is saved in `recalls`, and (2) every family whose product
// matched a recall in that window was notified. Logic lives in
// _shared/recallAudit.ts.
//
// Public (verify_jwt = false) so a monitor can call it without a key. That
// is safe because the response holds only counts and public recall titles —
// never user ids, emails or product names — and because a result less than
// 10 minutes old is returned from `recall_health_checks` instead of
// re-fetching the sources, so the URL can't be used to hammer CPSC/FDA.
// `?fresh=1` is ignored inside that window for the same reason.
//
// Each run is saved to `recall_health_checks` (trigger "independent_audit")
// so it shows on the admin Recall system check page next to the SQL check.
import "../_shared/appEmail.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  fetchCpscRecentRecalls,
  fetchFdaWeeklyBabyRecalls,
  isCpscBabyRelevant,
  cpscRecallToCatalogRow,
  extraRecallToCatalogRow,
} from "../_shared/recallBatch.ts";
import { fetchAllExtraRecallSources, getLastSourceStatus } from "../_shared/allRecallSources.ts";
import { emailCheckAlert } from "../_shared/checkAlert.ts";
import { easternHour } from "../_shared/easternTime.ts";
import {
  evaluateRecallAudit,
  recallKey,
  type ExpectedRecall,
  type WindowMatch,
} from "../_shared/recallAudit.ts";

const CACHE_MS = 10 * 60_000;
const TRIGGER = "independent_audit";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** YYYY-MM-DD for `daysAgo` days before now, in US Eastern time. */
function easternDate(now: Date, daysAgo: number): string {
  const d = new Date(now.getTime() - daysAgo * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const now = new Date();

  // pg_cron runs in UTC, so it calls this (POST) at both UTC hours that can
  // be 8am/7pm Eastern; only the call that lands on 8am or 7pm ET runs, which
  // keeps the schedule right across daylight saving. GET always runs.
  if (req.method === "POST" && ![8, 19].includes(easternHour(now))) {
    return json({ skipped: true, reason: "outside the 8am/7pm ET window" });
  }

  // Recent result? Return it rather than re-fetching every source.
  const { data: recent } = await supabase
    .from("recall_health_checks")
    .select("checked_at, status, checks")
    .eq("trigger", TRIGGER)
    .gte("checked_at", new Date(now.getTime() - CACHE_MS).toISOString())
    .order("checked_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (recent) {
    const items = Array.isArray(recent.checks) ? (recent.checks as Array<Record<string, unknown>>) : [];
    const meta = (items.find((c) => c?.key === "_report")?.report ?? {}) as Record<string, unknown>;
    return json({
      cached: true,
      status: recent.status,
      checked_at: recent.checked_at,
      ...meta,
      list: items.filter((c) => c?.key !== "_report"),
    });
  }

  const windowStart = easternDate(now, 1); // yesterday, ET
  const unreachable: string[] = [];

  // ── What the sources published ─────────────────────────────────────────
  const [cpsc, extra, fdaWeekly] = await Promise.all([
    fetchCpscRecentRecalls(fetch, windowStart).catch(() => {
      unreachable.push("CPSC");
      return [];
    }),
    fetchAllExtraRecallSources(fetch),
    fetchFdaWeeklyBabyRecalls(fetch, now),
  ]);
  const health = getLastSourceStatus();
  for (const [source, h] of Object.entries(health)) {
    if (source !== "cpsc" && h && h.ok === false) unreachable.push(source.replace(/_/g, " ").toUpperCase());
  }

  const inWindow = (date: string | null | undefined) => !!date && date.slice(0, 10) >= windowStart;
  const expected: ExpectedRecall[] = [
    ...cpsc.filter(isCpscBabyRelevant).map(cpscRecallToCatalogRow),
    ...extra.map(extraRecallToCatalogRow),
    ...fdaWeekly,
  ]
    .filter((r) => inWindow(r.recall_date))
    .map((r) => ({ source: r.source, source_id: r.source_id, title: r.title, recall_date: r.recall_date }));

  // ── What we saved ──────────────────────────────────────────────────────
  const savedKeys = new Set<string>();
  const bySource = new Map<string, string[]>();
  for (const r of expected) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r.source_id]);
  for (const [source, ids] of bySource) {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase
        .from("recalls")
        .select("source, source_id")
        .eq("source", source)
        .in("source_id", ids.slice(i, i + 200));
      if (error) return json({ status: "fail", error: `recalls lookup failed: ${error.message}` }, 500);
      for (const row of data ?? []) savedKeys.add(recallKey(row as { source: string; source_id: string }));
    }
  }

  // ── Who was matched, and were they told ────────────────────────────────
  const windowStartIso = new Date(now.getTime() - 36 * 3_600_000).toISOString();
  const { data: matchRows, error: matchErr } = await supabase
    .from("product_recalls")
    .select("user_id, created_at, notified_at")
    .gte("created_at", windowStartIso)
    .limit(5000);
  if (matchErr) return json({ status: "fail", error: `product_recalls lookup failed: ${matchErr.message}` }, 500);
  const matches = (matchRows ?? []) as WindowMatch[];

  const pendingUsers = [...new Set(matches.filter((m) => !m.notified_at).map((m) => m.user_id))];
  const alertsOffUserIds = new Set<string>();
  if (pendingUsers.length) {
    const { data: settings } = await supabase
      .from("user_notification_settings")
      .select("user_id, recalls_enabled")
      .in("user_id", pendingUsers);
    for (const s of settings ?? []) if (s.recalls_enabled === false) alertsOffUserIds.add(s.user_id as string);
  }

  const { data: lastScan } = await supabase
    .from("recall_scan_runs")
    .select("finished_at")
    .in("status", ["success", "partial"])
    .not("finished_at", "is", null)
    .order("finished_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const result = evaluateRecallAudit({
    now,
    expected,
    savedKeys,
    matches,
    alertsOffUserIds,
    lastGoodScanAt: (lastScan?.finished_at as string | undefined) ?? null,
    unreachableSources: [...new Set(unreachable)],
  });

  const report = {
    window_start: windowStart,
    counts: result.counts,
    missing: result.missing.slice(0, 20),
    list: result.checks,
  };

  // The admin page shows array items that have a label and detail; the
  // "_report" item has neither, so the page skips it, and the cached
  // response above reads the counts back from it.
  const { error: insErr } = await supabase.from("recall_health_checks").insert({
    status: result.status,
    trigger: TRIGGER,
    checks: [
      ...result.checks,
      { key: "_report", report: { window_start: windowStart, counts: result.counts, missing: report.missing } },
    ],
  });
  if (insErr) console.warn("[recall-audit] could not save result:", insErr.message);

  if (result.status !== "pass") await emailCheckAlert("Recall audit", result.status, result.checks);

  return json({ cached: false, status: result.status, checked_at: now.toISOString(), ...report });
});
