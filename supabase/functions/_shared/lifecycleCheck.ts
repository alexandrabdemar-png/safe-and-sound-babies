// Pure helpers for expiration/lifecycle urgency classification, shared by
// the scheduled-expiration-check edge function and its unit tests. Kept
// free of any Supabase/Deno imports so it can be tested directly with
// vitest, same pattern as recallBatch.ts / notify.ts.

export type ProductType = "car_seat" | "formula" | "medicine" | "other";

export type LifecycleProduct = {
  id: string;
  user_id: string;
  name: string;
  child_id: string | null;
  product_type: ProductType;
  expiration_date: string | null;
  /** Replacement dates (pacifiers, bottles, sleep sacks…). Previously ignored
   * here, so only car seats — the one category that gets an expiration_date —
   * ever produced a notification. */
  replace_at?: string | null;
  predicted_replacement_date?: string | null;
};

export type Urgency = "expired" | "today" | "7" | "30" | "90";

/**
 * The date a product is due: the earliest of its expiration date and its
 * replacement dates, so whichever comes first is what the parent hears about.
 */
export function effectiveDueDate(p: LifecycleProduct): string | null {
  const dates = [p.expiration_date, p.predicted_replacement_date, p.replace_at]
    .filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d))
    .map((d) => d.slice(0, 10))
    .sort();
  return dates[0] ?? null;
}

/**
 * Mirrors the trigger in 20260706000000_expiration_lifecycle_tracking.sql
 * (public.set_default_car_seat_expiration) so the same default can be
 * computed in application code / tests without a live database.
 */
export function computeDefaultCarSeatExpiration(
  manufactureDate: string | null,
  productType: ProductType,
  explicitExpiration: string | null,
): string | null {
  if (explicitExpiration) return explicitExpiration;
  if (productType !== "car_seat" || !manufactureDate) return null;
  const d = new Date(manufactureDate + "T00:00:00Z");
  d.setUTCFullYear(d.getUTCFullYear() + 6);
  return d.toISOString().slice(0, 10);
}

/**
 * Classifies how urgent a product's expiration is, relative to `today`.
 * Anything more than 90 days out (or with no expiration date) is not yet
 * actionable and returns null.
 */
export function classifyUrgency(expirationDate: string | null, today: Date): Urgency | null {
  if (!expirationDate) return null;
  const exp = new Date(expirationDate + "T00:00:00Z");
  const todayMidnight = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  const days = Math.round((exp.getTime() - todayMidnight.getTime()) / 86_400_000);
  if (days < 0) return "expired";
  if (days === 0) return "today";
  if (days <= 7) return "7";
  if (days <= 30) return "30";
  if (days <= 90) return "90";
  return null;
}

export type LifecycleMatch = {
  user_id: string;
  product_id: string;
  urgency: Urgency;
  due_date: string;
};

export function findLifecycleMatches(products: LifecycleProduct[], today: Date): LifecycleMatch[] {
  const matches: LifecycleMatch[] = [];
  for (const p of products) {
    const due = effectiveDueDate(p);
    const urgency = classifyUrgency(due, today);
    if (urgency && due) matches.push({ user_id: p.user_id, product_id: p.id, urgency, due_date: due });
  }
  return matches;
}

const URGENCY_LABEL: Record<Urgency, string> = {
  expired: "may be past its estimated safe-use window",
  today: "reaches its estimated replacement date today",
  "7": "may be approaching its estimated window within the next week",
  "30": "may be approaching its estimated window within the next month",
  "90": "may be approaching its estimated window within the next 90 days",
};

export function buildLifecycleNotification(
  productName: string,
  urgency: Urgency,
): { title: string; body: string } {
  return {
    title: `⏳ Safety check — ${productName}`,
    body: `Based on the information you've entered, ${productName} ${URGENCY_LABEL[urgency]} — worth checking against the manufacturer's guidance to see if it's still recommended for use.`,
  };
}

/** Most urgent first; drives which item headlines a multi-item notification. */
export const URGENCY_RANK: Record<Urgency, number> = {
  expired: 0,
  today: 1,
  "7": 2,
  "30": 3,
  "90": 4,
};

/**
 * True when a stored lifecycle_alerts row belongs to an EARLIER due date, not
 * the current one. The table is unique on (product_id, urgency), so without
 * this a parent who replaced the pacifier (new replacement date) would never
 * be notified again for the same urgency. A row created before the current
 * date's 90-day window could even open can only be from a previous cycle.
 */
export function isStaleLifecycleRow(createdAt: string, dueDate: string): boolean {
  const windowOpens = new Date(dueDate.slice(0, 10) + "T00:00:00Z").getTime() - 91 * 86_400_000;
  const created = new Date(createdAt).getTime();
  return Number.isFinite(created) && created < windowOpens;
}
