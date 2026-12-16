// Sorts each Recall Radar notice into a plain-language group so a parent can
// jump to "Food" or "Toys" instead of reading the whole list.
import { sortRecallsAlphabetically, type RadarRecall } from "@/lib/recallRadarMerge";

export const RECALL_CATEGORIES = [
  "Baby gear & nursery",
  "Car seats & strollers",
  "Clothing & shoes",
  "Food & formula",
  "Toys & games",
  "Other",
] as const;

export type RecallCategory = (typeof RECALL_CATEGORIES)[number];

const FOOD_SOURCES = new Set(["fda", "fda_announcement", "usda_fsis"]);

// Checked in order: a "toy pram" is a toy, and a "high chair" is gear even
// though the notice may mention food.
const RULES: [RecallCategory, RegExp][] = [
  [
    "Toys & games",
    /\b(toys?|dolls?|puzzles?|balloons?|slime|plush|stuffed animal|rattles?|teethers?|games?|play ?sets?|building blocks|magnetic balls?|magnets?|water beads?|ride-on|scooters?|trampolines?)\b/i,
  ],
  [
    "Car seats & strollers",
    /\b(car seats?|child restraints?|booster seats?|strollers?|prams?|pushchairs?|travel systems?|buggy|buggies)\b/i,
  ],
  [
    "Clothing & shoes",
    /\b(cloth(es|ing)|textiles?|fashion|pajamas?|pyjamas?|sleepwear|nightgowns?|robes?|hoodies?|jackets?|coats?|sweaters?|sweatshirts?|shoes?|slippers?|clogs?|sandals?|boots?|costumes?|fancy-dress|dress(es)?|onesies?|rompers?|bodysuits?|socks?|hats?|mittens?|swimwear)\b/i,
  ],
  [
    "Baby gear & nursery",
    /\b(cribs?|bassinets?|cradles?|high ?chairs?|carriers?|slings?|swings?|bouncers?|rockers?|loungers?|sleepers?|play ?(pens?|yards?)|baby gates?|safety gates?|mattress(es)?|bottles?|pacifiers?|soothers?|sippy|monitors?|bath(tubs?| seats?)|walkers?|dressers?|changing (tables?|pads?)|nursing pillows?|bed rails?|childcare)\b/i,
  ],
  [
    "Food & formula",
    /\b(soft-baked|(granola|cereal|snack|toddler) bars?|formula|food|snacks?|purees?|pouch(es)?|cereals?|puffs|yogurt|milk|juice|berries|fruit|vegetables?|supplements?|vitamins?)\b/i,
  ],
];

function match(text: string): RecallCategory | null {
  for (const [category, pattern] of RULES) {
    if (pattern.test(text)) return category;
  }
  return null;
}

/**
 * The agency's own category wins, then the title, then the description.
 * Food-safety agencies only publish food notices, so their recalls are food
 * unless the title clearly says otherwise.
 */
export function recallCategory(
  recall: Pick<RadarRecall, "source" | "title" | "description" | "category">,
): RecallCategory {
  const fromAgency = recall.category ? match(recall.category) : null;
  if (fromAgency) return fromAgency;
  const fromTitle = match(recall.title);
  if (FOOD_SOURCES.has(recall.source)) {
    return fromTitle && fromTitle !== "Toys & games" ? fromTitle : "Food & formula";
  }
  if (recall.source === "nhtsa") return fromTitle ?? "Car seats & strollers";
  return fromTitle ?? match(recall.description) ?? "Other";
}

/**
 * Groups recalls by category. Groups come back A–Z with "Other" last, and
 * the recalls inside each group are A–Z too. Empty groups are left out.
 */
export function groupRecallsByCategory(
  recalls: RadarRecall[],
): { category: RecallCategory; recalls: RadarRecall[] }[] {
  const groups = new Map<RecallCategory, RadarRecall[]>();
  for (const recall of recalls) {
    const category = recallCategory(recall);
    const list = groups.get(category);
    if (list) list.push(recall);
    else groups.set(category, [recall]);
  }
  return RECALL_CATEGORIES.flatMap((category) => {
    const list = groups.get(category);
    return list ? [{ category, recalls: sortRecallsAlphabetically(list) }] : [];
  });
}
