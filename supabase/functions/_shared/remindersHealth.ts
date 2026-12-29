// Daily reminders check (run by the `reminders-health` edge function, 8am ET).
//
// Answers, for every product families have added:
//   1. Did it get size-up / replacement guidelines? (Free for everyone since
//      GUIDELINES_FREE_SINCE; every non-food product needs a product_guidelines row.)
//   2. When the guidelines give a replacement interval, was a replacement
//      date written onto the product?
//   3. Is every product that is due (or coming due) carrying a reminder row
//      in lifecycle_alerts — i.e. did the nightly expiration job run?
//   4. Was every reminder actually delivered?
//   5. Are push notifications configured and actually reaching iPhones?
// Pure: the edge function loads the rows and passes them in.
import { findLifecycleMatches, type LifecycleProduct } from "./lifecycleCheck.ts";
import type { AuditCheck, AuditStatus } from "./recallAudit.ts";

export type HealthProduct = LifecycleProduct & {
  added_at: string | null;
  is_pro_owner: boolean;
  has_guideline: boolean;
  guideline_interval_months: number | null;
  marked_done: boolean;
  /** products.product_type as stored ("food" for Food Log items). */
  raw_product_type: string | null;
};

export type DeliveredAlert = {
  kind: "recall" | "replacement";
  user_id: string;
  created_at: string;
  notified_at: string | null;
  notification_channel: string | null;
};

export type RemindersHealthInput = {
  now: Date;
  products: HealthProduct[];
  /** `${product_id}:${urgency}` rows present in lifecycle_alerts. */
  lifecycleKeys: Set<string>;
  /** Alerts (recall matches + replacement reminders) from the past 7 days. */
  recentAlerts: DeliveredAlert[];
  /** Users who switched the relevant alert type off. */
  recallsOff: Set<string>;
  replacementsOff: Set<string>;
  /** Users with an iPhone push token registered. */
  usersWithDevice: Set<string>;
  apnsConfigured: boolean;
};

const HOUR = 3_600_000;
/** New products get their guideline lookup within seconds; allow for retries. */
export const GUIDELINE_GRACE_MS = 24 * HOUR;
/**
 * Guidelines were Pro-only before this day. Free families' older products get
 * theirs when they next open Products, so a missing one isn't a failure.
 */
export const GUIDELINES_FREE_SINCE = "2026-12-30";
/** The scans run every 30 min (recalls) and nightly (replacements). */
export const DELIVERY_GRACE_MS = 2 * HOUR;

function worst(s: AuditStatus[]): AuditStatus {
  return s.includes("fail") ? "fail" : s.includes("warn") ? "warn" : "pass";
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function evaluateRemindersHealth(input: RemindersHealthInput): {
  status: AuditStatus;
  checks: AuditCheck[];
  counts: Record<string, number>;
} {
  const { now, products } = input;
  const age = (iso: string | null) => (iso ? now.getTime() - Date.parse(iso) : Infinity);
  const checks: AuditCheck[] = [];

  // 1. Guidelines for every product (foods don't get size-up guidance).
  const needGuidelines = products.filter((p) =>
      p.raw_product_type !== "food" &&
      (p.is_pro_owner || p.has_guideline || (p.added_at ?? "") >= GUIDELINES_FREE_SINCE),
  );
  const missing = needGuidelines.filter((p) => !p.has_guideline);
  const missingOld = missing.filter((p) => age(p.added_at) > GUIDELINE_GRACE_MS);
  checks.push({
    key: "guidelines_coverage",
    label: "Every product has size-up and replacement guidelines",
    status: missingOld.length ? "fail" : missing.length ? "warn" : "pass",
    detail:
      missing.length === 0
        ? `${plural(needGuidelines.length, "product")} checked; all have guidelines.`
        : `${plural(missing.length, "product")} without guidelines (${missingOld.length} added over a day ago), e.g. ${missing
            .slice(0, 3)
            .map((p) => `"${p.name}"`)
            .join(", ")}.`,
  });

  // 2. A replacement interval must turn into a replacement date.
  const noDate = needGuidelines.filter(
    (p) =>
      p.has_guideline &&
      p.guideline_interval_months != null &&
      !p.predicted_replacement_date &&
      !p.replace_at &&
      !p.expiration_date,
  );
  checks.push({
    key: "replacement_dates",
    label: "Products with a replacement interval have a replacement date",
    status: noDate.length ? "fail" : "pass",
    detail: noDate.length
      ? `${plural(noDate.length, "product")} ha${noDate.length === 1 ? "s" : "ve"} an interval but no date, e.g. "${noDate[0].name}".`
      : "Every replacement interval produced a date.",
  });

  // 3. Every due/coming-due product has its reminder row.
  const due = findLifecycleMatches(
    products.filter((p) => !p.marked_done),
    now,
  );
  const unrecorded = due.filter((m) => !input.lifecycleKeys.has(`${m.product_id}:${m.urgency}`));
  checks.push({
    key: "reminders_created",
    label: "Every product coming due has a replacement reminder",
    status: unrecorded.length ? "fail" : "pass",
    detail: unrecorded.length
      ? `${plural(unrecorded.length, "product")} due without a reminder — the nightly replacement check may not have run.`
      : `${plural(due.length, "product")} due in the next 90 days; all have reminders.`,
  });

  // 4. Every alert delivered (unless that alert type is switched off).
  const undelivered = input.recentAlerts.filter((a) => {
    if (a.notified_at) return false;
    if (age(a.created_at) < DELIVERY_GRACE_MS) return false;
    const off = a.kind === "recall" ? input.recallsOff : input.replacementsOff;
    return !off.has(a.user_id);
  });
  const sent = input.recentAlerts.filter((a) => a.notified_at);
  checks.push({
    key: "alerts_delivered",
    label: "Every recall and replacement alert was delivered",
    status: undelivered.length ? "fail" : "pass",
    detail: undelivered.length
      ? `${plural(undelivered.length, "alert")} from the past week never sent (${undelivered.filter((a) => a.kind === "recall").length} recall, ${undelivered.filter((a) => a.kind === "replacement").length} replacement).`
      : `${plural(sent.length, "alert")} sent in the past week; none stuck.`,
  });

  // 5. Push: configured, and actually used for people who have the app.
  const toDevices = sent.filter((a) => input.usersWithDevice.has(a.user_id));
  const pushed = toDevices.filter((a) => /(^|\+)push(\+|$)/.test(a.notification_channel ?? ""));
  const pushRate = toDevices.length ? pushed.length / toDevices.length : 1;
  checks.push({
    key: "push_delivery",
    label: "Push notifications are reaching iPhones",
    status: !input.apnsConfigured
      ? "fail"
      : toDevices.length === 0
        ? "pass"
        : pushRate >= 0.9
          ? "pass"
          : pushRate >= 0.5
            ? "warn"
            : "fail",
    detail: !input.apnsConfigured
      ? "Apple push keys (APNS_KEY_ID / APNS_TEAM_ID / APNS_KEY_P8) aren't set — alerts are going out by email only."
      : toDevices.length === 0
        ? `Push is configured; ${plural(input.usersWithDevice.size, "iPhone")} registered, no alerts to them this week.`
        : `${pushed.length} of ${toDevices.length} alerts to iPhone users went out as push${
            pushed.length < toDevices.length ? " — the rest fell back to email" : ""
          }.`,
  });

  return {
    status: worst(checks.map((c) => c.status)),
    checks,
    counts: {
      products: products.length,
      products_needing_guidelines: needGuidelines.length,
      missing_guidelines: missing.length,
      due_products: due.length,
      unrecorded_reminders: unrecorded.length,
      undelivered_alerts: undelivered.length,
      push_rate_pct: Math.round(pushRate * 100),
    },
  };
}
