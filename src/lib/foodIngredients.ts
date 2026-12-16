// Helpers for the First Foods scanner: turning a packaged product's
// ingredient list (as returned by Open Food Facts) into something a parent
// can read, and rolling every logged food up into a single "ingredients
// your child has tried" list.

import { TOP_ALLERGENS, type Allergen } from "@/lib/topAllergens";

/**
 * Splits a printed ingredient list into individual ingredients.
 *
 * Package ingredient text is messy: commas inside parentheses ("vitamin
 * blend (b1, b2)"), semicolons, trailing periods, "contains 2% or less of"
 * preambles, and ALL CAPS. We split only on top-level separators so
 * sub-ingredients stay attached to their parent, then tidy each piece.
 */
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  deg: "°",
  reg: "®",
  trade: "™",
  copy: "©",
};

/**
 * Decodes HTML entities in ingredient text from Open Food Facts ("&lt;2%",
 * "&amp;", "&#233;") and drops any markup it carries ("<span
 * class="allergen">milk</span>"). Must run BEFORE splitting: the ";" that
 * ends an entity was previously treated as an ingredient separator, which
 * produced a stray "&lt" pill.
 */
export function decodeIngredientText(text: string): string {
  // Run twice so double-encoded text ("&amp;lt;") also comes out clean.
  let out = text;
  for (let i = 0; i < 2; i++) {
    out = out.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (match, body: string) => {
      if (body[0] === "#") {
        const code =
          body[1] === "x" || body[1] === "X"
            ? parseInt(body.slice(2), 16)
            : parseInt(body.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      const named = NAMED_ENTITIES[body.toLowerCase()];
      return named ?? match;
    });
  }
  // Strip real tags only — "<2% salt" (a "<" followed by a digit) stays.
  return out.replace(/<\/?[a-z][^<>]*>/gi, "");
}

export function parseIngredients(text: string | null | undefined): string[] {
  if (!text) return [];
  text = decodeIngredientText(text);
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === ";") && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);

  const seen = new Set<string>();
  const out: string[] = [];
  for (let raw of parts) {
    // Everything after the ingredient list on a package (maker's address,
    // phone number, certifications) is not something the child has eaten.
    // "Pear. Distributed by Acme" still keeps the pear.
    const credit = raw.search(MAKER_CREDIT);
    const last = credit >= 0 || isPackageSmallPrint(raw);
    if (last) raw = credit > 0 ? raw.slice(0, credit) : "";
    const cleaned = tidyIngredient(raw);
    if (!cleaned) {
      if (last) break;
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      if (last) break;
      continue;
    }
    seen.add(key);
    out.push(cleaned);
    if (last) break;
  }
  return out;
}

const MAKER_CREDIT =
  /\b((distributed|manufactured|packed|produced|imported|made) (by|for|in)|certified (organic )?by)\b/i;

const SMALL_PRINT = [
  MAKER_CREDIT,
  /\b(p\.?\s?o\.? box|www\.|https?:|\.com\b)/i,
  // US phone number, street address, "City ST 12345"
  /\b\d{3}[-.\s]\d{3}[-.\s]\d/,
  /\b\d{2,6}\s+[a-z0-9 .'-]{2,30}\b(rd|road|st|street|ave|avenue|blvd|boulevard|dr|drive|ln|lane|way|hwy|highway|pkwy|parkway|suite|ste)\b/i,
  /\b[a-z]{2}\s+\d{5}(-\d{4})?\b/i,
];

/** True for package text that follows the ingredient list, such as the
 * maker's address — a photo scan often reads it as more ingredients. */
export function isPackageSmallPrint(piece: string): boolean {
  return SMALL_PRINT.some((pattern) => pattern.test(piece));
}

function tidyIngredient(raw: string): string {
  let s = raw
    .replace(/^[\s.*_•\-–]+|[\s.*_•\-–]+$/g, "")
    .replace(/\s+/g, " ")
    // Order matters: strip the "contains 2% or less of" preamble as a whole
    // before the plain "contains"/"and" prefix rule, otherwise the shorter
    // rule eats "contains" and leaves "2% or less of salt" behind.
    .replace(/^contains\s+\d+%?\s*(or less)?\s*(of)?\s*/i, "")
    .replace(/^(and|contains|including)\s+/i, "")
    .replace(/\.$/, "")
    .trim();
  if (!s || s.length > 80) return s.slice(0, 80).trim();
  // "SWEET POTATO" reads better as "Sweet potato"; leave mixed-case text alone.
  if (s === s.toUpperCase() && /[a-z]/i.test(s)) s = s.toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Unique, alphabetised ingredients across every logged food entry. */
export function collectIngredients(
  foods: { ingredients?: string | null; food_name?: string }[],
): { name: string; foods: string[] }[] {
  const map = new Map<string, { name: string; foods: Set<string> }>();
  for (const f of foods) {
    for (const ing of parseIngredients(f.ingredients)) {
      const key = ing.toLowerCase();
      const entry = map.get(key) ?? { name: ing, foods: new Set<string>() };
      if (f.food_name) entry.foods.add(f.food_name);
      map.set(key, entry);
    }
  }
  return [...map.values()]
    .map((e) => ({ name: e.name, foods: [...e.foods] }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const ALLERGEN_TAG_MAP: Record<string, Allergen> = {
  milk: "Milk",
  eggs: "Eggs",
  egg: "Eggs",
  fish: "Fish",
  crustaceans: "Shellfish",
  molluscs: "Shellfish",
  shellfish: "Shellfish",
  nuts: "Tree nuts",
  "tree-nuts": "Tree nuts",
  peanuts: "Peanuts",
  gluten: "Wheat",
  wheat: "Wheat",
  soybeans: "Soy",
  soy: "Soy",
  sesame: "Sesame",
  "sesame-seeds": "Sesame",
};

/**
 * Maps Open Food Facts allergen tags ("en:milk", "fr:lait") onto the top 9
 * allergens the First Foods form tracks, so a scan can pre-tick the right
 * allergen instead of asking the parent to spot it in the ingredient list.
 */
export function allergensFromTags(tags: string[] | undefined): Allergen[] {
  const found = new Set<Allergen>();
  for (const tag of tags ?? []) {
    const bare = tag.includes(":") ? tag.slice(tag.indexOf(":") + 1) : tag;
    const hit = ALLERGEN_TAG_MAP[bare.toLowerCase()];
    if (hit) found.add(hit);
  }
  return TOP_ALLERGENS.filter((a) => found.has(a));
}
