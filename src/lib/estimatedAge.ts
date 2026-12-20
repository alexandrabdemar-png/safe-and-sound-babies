import type { MilestoneKey } from "@/lib/milestoneKeys";
import { categoryFromLabel } from "@/lib/productCategories";

// Guesses a rough age range for the child so Home's daily tip can fit
// their stage. The app does not collect a birthdate (privacy decision), so
// the guess comes from what the family has saved:
//
// 1. Logged milestones, when there are any — the stronger clue.
// 2. Otherwise, the products they've added — a weaker clue, since parents
//    buy ahead and keep hand-me-downs.
// 3. Nothing to go on → null, and the tip rotation stays all-ages.
//
// The window is wide on purpose: it only narrows which tips are in the
// pool, and it is never shown as the child's age.

export type AgeWindow = {
  /** Lower bound in months (inclusive). */
  min: number;
  /** Upper bound in months (inclusive). */
  max: number;
  basis: "milestones" | "products";
};

export type LoggedMilestone = { key: MilestoneKey; loggedAt: string | null };

export type AgeProduct = {
  category: string | null;
  created_at?: string | null;
  purchased_at?: string | null;
};

/** Typical age range (months) when each milestone first shows up. */
export const MILESTONE_WINDOWS: Record<MilestoneKey, [number, number]> = {
  rolling: [3, 7],
  sitting: [5, 9],
  crawling: [6, 11],
  pulling_to_stand: [8, 12],
  standing: [9, 14],
  first_steps: [9, 18],
  first_tooth: [4, 15],
  first_food: [4, 8],
};

/** How far ahead of need parents commonly buy gear, in months. */
const BUY_AHEAD_MONTHS = 3;
/** Upper reach for gear that only has a start age (high chair, gate…). */
const OPEN_ENDED_SPAN_MONTHS = 18;
/** Tips run past this, but a guess from baby gear shouldn't. */
const MAX_GUESS_MONTHS = 60;

const MS_PER_MONTH = (365.25 / 12) * 86400000;

function monthsSince(iso: string | null | undefined, now: Date): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 0;
  // Whole months: the guess is rough, and this keeps it from jittering.
  return Math.max(0, Math.round((now.getTime() - t) / MS_PER_MONTH));
}

type Span = [number, number];

/**
 * Intersects every span; when they disagree (no overlap), trusts the one
 * pointing to the oldest child, since gear or milestones for an older baby
 * are rarely logged early, while newborn items linger.
 */
function combine(spans: Span[]): Span | null {
  if (spans.length === 0) return null;
  const lo = Math.max(...spans.map((s) => s[0]));
  const hi = Math.min(...spans.map((s) => s[1]));
  if (lo <= hi) return [lo, hi];
  return spans.reduce((best, s) => (s[0] > best[0] ? s : best));
}

function finish(span: Span | null, basis: AgeWindow["basis"]): AgeWindow | null {
  if (!span) return null;
  const min = Math.max(0, Math.floor(span[0]));
  const max = Math.min(MAX_GUESS_MONTHS, Math.max(min, Math.ceil(span[1])));
  return { min, max, basis };
}

export function estimateFromMilestones(
  milestones: LoggedMilestone[],
  now: Date = new Date(),
): AgeWindow | null {
  // Earliest log per milestone: that's closest to when it first happened.
  const earliest = new Map<MilestoneKey, string | null>();
  for (const m of milestones) {
    if (!(m.key in MILESTONE_WINDOWS)) continue;
    const prev = earliest.get(m.key);
    if (prev === undefined || (m.loggedAt && (!prev || m.loggedAt < prev))) {
      earliest.set(m.key, m.loggedAt);
    }
  }
  const spans: Span[] = [];
  for (const [key, loggedAt] of earliest) {
    const [lo, hi] = MILESTONE_WINDOWS[key];
    const elapsed = monthsSince(loggedAt, now);
    spans.push([lo + elapsed, hi + elapsed]);
  }
  return finish(combine(spans), "milestones");
}

export function estimateFromProducts(
  products: AgeProduct[],
  now: Date = new Date(),
): AgeWindow | null {
  const spans: Span[] = [];
  for (const p of products) {
    const cat = categoryFromLabel(p.category);
    if (!cat) continue;
    const min = cat.minAgeMonths ?? 0;
    const max = cat.maxAgeMonths;
    // Gear that fits from birth with no upper limit (car seat, crib,
    // stroller…) says nothing about age.
    if (min <= 0 && max === undefined) continue;
    const elapsed = monthsSince(p.purchased_at ?? p.created_at, now);
    const lo = min - BUY_AHEAD_MONTHS + elapsed;
    const hi = (max ?? min + OPEN_ENDED_SPAN_MONTHS) + elapsed;
    spans.push([lo, hi]);
  }
  return finish(combine(spans), "products");
}

/** Milestones first; products only when no milestones are logged. */
export function estimateAgeWindow(input: {
  milestones: LoggedMilestone[];
  products: AgeProduct[];
  now?: Date;
}): AgeWindow | null {
  const now = input.now ?? new Date();
  if (input.milestones.length > 0) {
    const fromMilestones = estimateFromMilestones(input.milestones, now);
    if (fromMilestones) return fromMilestones;
  }
  return estimateFromProducts(input.products, now);
}

/** "about 6–12 months" — for the tip's "why this tip" line. */
export function describeAgeWindow(w: AgeWindow): string {
  const inYears = (m: number) => m >= 24 && m % 12 === 0;
  if (inYears(w.min) && inYears(w.max)) {
    return w.min === w.max
      ? `about ${w.min / 12} years`
      : `about ${w.min / 12}–${w.max / 12} years`;
  }
  return w.min === w.max ? `about ${w.min} months` : `about ${w.min}–${w.max} months`;
}
