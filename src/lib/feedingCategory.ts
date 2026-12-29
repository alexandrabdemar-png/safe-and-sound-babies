/**
 * Things milk or formula go INTO are gear, not milk. A listing database can
 * file "Dr Brown's glass bottle" under breast milk; believing it gave the
 * bottle breast milk's 4-day window and a false replacement reminder.
 */
export type FeedingKind = "bottle" | "not_food" | null;

/** "bottle", other feeding gear ("not_food"), or null when the name isn't feeding gear. */
export function feedingGearKind(name: string): FeedingKind {
  const t = name.toLowerCase();
  if (/bottle ?(warmer|brush|rack|sterili[sz]er|bag|holder)|sterili[sz]er|drying rack/.test(t)) return "not_food";
  // Ready-to-feed formula and drinks are sold by the bottle, so the word
  // alone doesn't make these a feeding bottle.
  const contents =
    /infant formula|baby formula|toddler formula|ready[- ]to[- ](feed|use|drink)|liquid formula|powder|similac|enfamil|juice|\bpuree|\bdrops?\b|vitamin|shampoo|lotion|\bwash\b|\boil\b/.test(t);
  if (!contents && /\bbottles?\b|sippy|\bnipples?\b/.test(t)) return "bottle";
  if (/(milk|formula).*(storage|freezer|bags?|pump|pitcher|dispenser|mixer|maker|container|organi[sz]er|cooler|trays?|collector|catcher)|breast ?pump/.test(t))
    return "not_food";
  return null;
}
