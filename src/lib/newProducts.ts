// Rules for the automatic "newly launched products" search. Pure, so they
// can be tested without the network; the search itself is newProducts.server.ts.

export const NEW_PRODUCT_SOURCE = "new_product_finder";

/** Weekly search looks back further than a week, so a late write-up is still caught. */
export const LOOKBACK_DAYS = 35;

export const PRODUCT_AREAS = [
  {
    key: "travel",
    label: "car seats, strollers and carriers",
    prompt: "car seats, booster seats, strollers, wagons and baby carriers",
  },
  {
    key: "home",
    label: "sleep, seating and nursery gear",
    prompt:
      "cribs, bassinets, play yards, sleep sacks, baby monitors, high chairs, bouncers, swings, walkers, activity centers, baby gates and bath gear",
  },
  {
    key: "feeding",
    label: "feeding, formula, food and care",
    prompt:
      "bottles, pacifiers, teethers, infant formula, baby and toddler food and snacks, diapers, wipes, children's vitamins and toothbrushes",
  },
  {
    key: "toys",
    label: "baby and kids toys",
    prompt: "toys for babies, toddlers and children up to age 8",
  },
] as const;
export type ProductAreaKey = (typeof PRODUCT_AREAS)[number]["key"];

export type FoundProduct = {
  name: string;
  brand: string;
  category: string;
  launch_date: string;
  source_url: string;
};

export type NewDirectoryProduct = FoundProduct;

const GENERIC = new Set(
  ("the a an and with for by of in new baby infant toddler kids kid child children stroller car seat convertible compact " +
    "carrier crib bassinet high chair toy set bottle pacifier formula monitor swing bouncer travel system").split(" "),
);

function words(s: string): string[] {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f™®©]/g, "")
    .toLowerCase()
    .replace(/°/g, " ")
    .split(/[^a-z0-9+]+/)
    .filter(Boolean);
}

/**
 * True when two names of the same brand are the same product: every word that
 * is in only one of them is a generic one ("Ready2Jet 360" / "Ready2Jet 360°
 * Compact Stroller"). "Pipa" and "Pipa RX" stay two products.
 */
export function isSameProduct(
  a: { name: string; brand: string | null },
  b: { name: string; brand: string | null },
): boolean {
  const brandA = words(a.brand ?? "").join(" ");
  const brandB = words(b.brand ?? "").join(" ");
  if (!brandA || brandA !== brandB) return false;
  const brandWords = new Set(brandA.split(" "));
  const wa = new Set(words(a.name).filter((w) => !brandWords.has(w)));
  const wb = new Set(words(b.name).filter((w) => !brandWords.has(w)));
  const shared = [...wa].filter((w) => wb.has(w));
  if (!shared.length) return false;
  const only = [...[...wa].filter((w) => !wb.has(w)), ...[...wb].filter((w) => !wa.has(w))];
  // Two names that share nothing but generic words are not the same product.
  if (shared.every((w) => GENERIC.has(w)) && only.length) return false;
  return only.every((w) => GENERIC.has(w));
}

/** Same page, ignoring http/https, "www.", tracking parameters and a trailing slash. */
export function normalizeUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Keeps only products that can be trusted enough to list: a real name and
 * brand, a known category, a launch date inside the window, and a source page
 * the web search really returned (not one the AI made up).
 */
export function acceptProducts(
  found: FoundProduct[],
  opts: { pagesSeen: Set<string>; categories: Set<string>; from: string; to: string },
): NewDirectoryProduct[] {
  const out: NewDirectoryProduct[] = [];
  for (const p of found) {
    const brand = p.brand?.trim().slice(0, 100);
    let name = p.name?.trim().replace(/\s+/g, " ").slice(0, 200);
    if (!brand || !name || !opts.categories.has(p.category)) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.launch_date)) continue;
    if (p.launch_date < opts.from || p.launch_date > opts.to) continue;
    const page = normalizeUrl(p.source_url);
    if (!page || !opts.pagesSeen.has(page)) continue;
    // Search matches one text, so the brand belongs in the name as well.
    if (!words(name).join(" ").includes(words(brand).join(" "))) name = `${brand} ${name}`;
    const product = { ...p, name, brand };
    if (out.some((o) => isSameProduct(o, product))) continue;
    out.push(product);
  }
  return out;
}
