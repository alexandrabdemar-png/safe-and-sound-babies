import { reachedMobilityStage, type MilestoneKey } from "@/lib/milestoneKeys";
import { dailyTipPool, selectDailyTip, type SafetyTip } from "@/lib/safetyTips";

// Personalizes Home's daily safety tip with what the family has saved:
// the products they've added and the milestones they've logged.
//
// Rules (owner's request):
// - Only sourced tips are used for personalization, and the wording stays
//   general guidance — a tip never says a product is safe or recall-free.
// - Matching tips take turns with the general rotation (every other day)
//   and each list is walked in order, so a tip doesn't come back until the
//   others in its list have had their day.
// - When nothing the family saved has matching guidance, the general
//   rotation is used unchanged.

export type TipProduct = { category: string | null; created_at?: string | null };

type Topic = {
  /** Finishes the sentence "Chosen because you …". */
  because: string;
  /** Which sourced tips belong to this topic, matched on the tip's text. */
  tips: RegExp;
};

const SLEEP_SPACE = /\bcribs?\b|bassinet|play yard|room-sharing|fitted sheet|surface that's flat/i;
const SEATED_SLEEP = /swings, and bouncers/i;
const WALKERS = /baby walkers/i;
const FEEDING =
  /honey|grapes|whole nuts|peanut|need juice|rice cereal|raw sprouts|sitting upright at the table|choking first aid/i;

/** Product topics: `category` is tested against the saved category (key or label). */
export const PRODUCT_TOPICS: (Topic & { category: RegExp })[] = [
  {
    category: /car[ _]?seat/i,
    because: "added a car seat",
    tips: /car seat|harness|chest clip|rear-facing|forward-facing|LATCH|back seat until/i,
  },
  { category: /\bcrib\b/i, because: "added a crib", tips: SLEEP_SPACE },
  { category: /bassinet/i, because: "added a bassinet", tips: SLEEP_SPACE },
  { category: /play[ _]?yard|pack/i, because: "added a play yard", tips: SLEEP_SPACE },
  {
    category: /sleep[ _]?sack|swaddle/i,
    because: "added a sleep sack",
    tips: /swaddl|wearable blanket|overheating/i,
  },
  { category: /stroller/i, because: "added a stroller", tips: /stroller/i },
  { category: /carrier/i, because: "added a baby carrier", tips: /baby carriers/i },
  {
    category: /high[ _]?chair/i,
    because: "added a high chair",
    tips: /high chair|sitting upright at the table/i,
  },
  { category: /swing/i, because: "added a swing", tips: SEATED_SLEEP },
  { category: /bouncer/i, because: "added a bouncer", tips: SEATED_SLEEP },
  { category: /activity[ _]?center/i, because: "added an activity center", tips: WALKERS },
  { category: /walker/i, because: "added a walker", tips: WALKERS },
  { category: /gate/i, because: "added a baby gate", tips: /hardware-mounted gates/i },
  { category: /pacifier/i, because: "added a pacifier", tips: /pacifier/i },
  {
    category: /formula/i,
    because: "added formula",
    tips: /prepared formula|microwaving bottles|propping the bottle/i,
  },
  {
    category: /bottle/i,
    because: "added a bottle",
    tips: /microwaving bottles|propping the bottle/i,
  },
  { category: /breast[ _]?milk/i, because: "added breast milk", tips: /breast milk/i },
  { category: /baby[ _]?food/i, because: "added baby food", tips: FEEDING },
  {
    category: /\btoys?\b/i,
    because: "added toys",
    tips: /\btoys?\b|magnet|water beads|balloons|button batter|toilet paper tube/i,
  },
  { category: /\bbath\b/i, because: "added bath products", tips: /bath seats|bathtime|water heater/i },
  { category: /monitor/i, because: "added a baby monitor", tips: /baby monitors/i },
  { category: /teether/i, because: "added a teether", tips: /teething/i },
  {
    category: /vitamin|supplement/i,
    because: "added vitamins or supplements",
    tips: /prenatal vitamins|dosing cup|child-resistant caps|unused medicines/i,
  },
];

const STANDING: RegExp = /can stand|tip-over|tablecloths|hot drinks|window screens/i;

export const MILESTONE_TOPICS: Record<MilestoneKey, Topic> = {
  rolling: { because: "logged rolling", tips: /\broll\b/i },
  sitting: {
    because: "logged sitting up",
    tips: /high chair|bath seats|sitting upright at the table/i,
  },
  crawling: {
    because: "logged crawling",
    tips: /crawlers|outlet covers|anchoring dressers|toilet paper tube|button batter|hardware-mounted gates/i,
  },
  pulling_to_stand: { because: "logged pulling to stand", tips: STANDING },
  standing: { because: "logged standing", tips: STANDING },
  first_steps: {
    because: "logged first steps",
    tips: /hardware-mounted gates|cribs and furniture away|toilet lid|back burners|kid-free zone/i,
  },
  first_tooth: { because: "logged a first tooth", tips: /teething/i },
  first_food: { because: "logged first foods", tips: FEEDING },
};

const MILESTONE_ORDER = Object.keys(MILESTONE_TOPICS) as MilestoneKey[];

// ── Outgrown tips ──
// The app doesn't collect a birth date, so the daily pool isn't age-filtered.
// A logged milestone tells us the baby is past a stage, though: once a family
// logs first steps, "stop swaddling before baby rolls" is no longer for them.
//
// Each milestone implies a conservative lower bound on age (the early end of
// the typical range, so we only drop tips that are clearly behind the baby);
// a tip whose age range ends before that bound is outgrown. Later mobility
// stages imply the earlier ones (a parent may log "walking" without "rolling").
export const MILESTONE_MIN_MONTHS: Record<MilestoneKey, number> = {
  rolling: 4,
  sitting: 5,
  crawling: 6,
  pulling_to_stand: 7,
  standing: 8,
  first_steps: 9,
  first_tooth: 4,
  first_food: 4,
};

/** Tips about a stage a baby leaves once it can roll (or move further). */
const PRE_ROLLING = /swaddl|trying to roll/i;

export function milestoneAgeFloor(milestones: ReadonlySet<MilestoneKey>): number {
  let floor = 0;
  for (const key of milestones) floor = Math.max(floor, MILESTONE_MIN_MONTHS[key] ?? 0);
  return floor;
}

/** True when the family's logged milestones show the baby is past this tip. */
export function isOutgrown(tip: SafetyTip, milestones: ReadonlySet<MilestoneKey>): boolean {
  if (milestones.size === 0) return false;
  if (tip.maxMonths < milestoneAgeFloor(milestones)) return true;
  return reachedMobilityStage(milestones, "rolling") && PRE_ROLLING.test(tip.text);
}

function activeTopics(products: TipProduct[], milestones: ReadonlySet<MilestoneKey>): Topic[] {
  // Most recently added products first, so a new addition shows up soon.
  const newestFirst = [...products].sort((a, b) =>
    (b.created_at ?? "").localeCompare(a.created_at ?? ""),
  );
  const topics: Topic[] = [];
  for (const product of newestFirst) {
    const category = product.category;
    if (!category) continue;
    const topic = PRODUCT_TOPICS.find((t) => t.category.test(category));
    if (topic && !topics.includes(topic)) topics.push(topic);
  }
  for (const key of MILESTONE_ORDER) {
    if (milestones.has(key)) topics.push(MILESTONE_TOPICS[key]);
  }
  return topics;
}

export type PersonalizedTip = { tip: SafetyTip; reason: string | null };

/**
 * The family's matching tips in rotation order: one from each topic in
 * turn, so a family with a car seat and a crib alternates between them
 * rather than reading every car seat tip first. Each tip appears once.
 */
export function relevantTips(
  pool: SafetyTip[],
  products: TipProduct[],
  milestones: ReadonlySet<MilestoneKey>,
): PersonalizedTip[] {
  const sourced = pool.filter((t) => !!t.source);
  const perTopic = activeTopics(products, milestones).map((topic) => ({
    reason: `Chosen because you ${topic.because}.`,
    tips: sourced.filter((t) => topic.tips.test(t.text)),
  }));
  const longest = Math.max(0, ...perTopic.map((t) => t.tips.length));
  const seen = new Set<string>();
  const out: PersonalizedTip[] = [];
  for (let i = 0; i < longest; i++) {
    for (const topic of perTopic) {
      const tip = topic.tips[i];
      if (!tip || seen.has(tip.id)) continue;
      seen.add(tip.id);
      out.push({ tip, reason: topic.reason });
    }
  }
  return out;
}

export function selectPersonalizedTip(input: {
  products: TipProduct[];
  milestones: ReadonlySet<MilestoneKey>;
  dayIndex: number;
  hasStairs?: boolean | null | undefined;
  homeType?: string | null | undefined;
  hasPool?: boolean | null | undefined;
  month?: number;
}): PersonalizedTip {
  const { products, milestones, dayIndex, hasStairs, homeType, hasPool } = input;
  const month = input.month ?? new Date().getMonth() + 1;
  const fullPool = dailyTipPool(null, hasStairs, homeType, hasPool, month);
  const outgrown = fullPool.filter((t) => isOutgrown(t, milestones));
  const pool = fullPool.filter((t) => !isOutgrown(t, milestones));
  const relevant = relevantTips(pool, products, milestones);

  // Even days: the next tip from the family's own list.
  if (relevant.length > 0 && dayIndex % 2 === 0) {
    const pick = relevant[Math.floor(dayIndex / 2) % relevant.length];
    if (pick) return pick;
  }
  // Other days (and families with no matches): the general rotation,
  // skipping tips already taking turns in the family's own list.
  // Outgrown tips are left out too (selectDailyTip never empties the pool).
  const exclude = new Set([...relevant.map((r) => r.tip.id), ...outgrown.map((t) => t.id)]);
  return {
    tip: selectDailyTip(null, dayIndex, hasStairs, homeType, hasPool, month, exclude),
    reason: null,
  };
}
