import { CATEGORIES, guessCategoryFromText, type CategoryKey } from "@/lib/productCategories";

/** One search for whatever is in the Brand and Name boxes, without repeating the brand. */
export function suggestionQuery(name: string, brand: string): string {
  const n = name.trim();
  const b = brand.trim();
  if (!b || n.toLowerCase().includes(b.toLowerCase())) return n || b;
  return `${b} ${n}`.trim().slice(0, 100);
}

const SEARCH_CATEGORY: Record<string, CategoryKey> = { swaddle: "sleep_sack", monitor: "baby_monitor" };

/** The form category for a search result, or "" to keep what the parent chose. */
export function formCategoryFor(result: { name: string; category: string }): CategoryKey | "" {
  const mapped = SEARCH_CATEGORY[result.category];
  if (mapped) return mapped;
  // Search has no bassinet or play yard; the name is more exact there.
  const fromName = guessCategoryFromText(result.name);
  if (fromName) return fromName;
  return CATEGORIES.find((c) => c.key === result.category)?.key ?? "";
}
