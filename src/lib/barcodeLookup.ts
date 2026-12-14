// Multi-source barcode lookup so the scanner works beyond food items.
// Order: Open Food Facts → Open Products Facts → Open Beauty Facts → UPCitemdb trial.
// All endpoints are free / no-key (UPCitemdb trial is rate-limited but public).

import { decodeIngredientText } from "@/lib/foodIngredients";

export type BarcodeLookupResult = {
  product_name?: string;
  generic_name?: string;
  brands?: string;
  categories?: string;
  categories_tags?: string[];
  image_front_small_url?: string;
  /** Free-text ingredient list as printed on the package (Open Facts only). */
  ingredients_text?: string;
  /** Allergen tags e.g. ["en:milk", "en:soybeans"] (Open Facts only). */
  allergens_tags?: string[];
  /** "catalog" is our own saved barcode list (uploads and parent submissions). */
  source: "openfoodfacts" | "openproductsfacts" | "openbeautyfacts" | "upcitemdb" | "catalog";
};

/** A row from our own saved barcode list. */
export type SavedBarcode = {
  barcode: string;
  name: string | null;
  brand: string | null;
  category: string | null;
  image_url: string | null;
};

async function fetchWithTimeout(url: string, timeoutMs = 4000): Promise<Response | null> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(id);
  }
}

async function tryOpenFacts(
  host: string,
  code: string,
  source: BarcodeLookupResult["source"],
): Promise<BarcodeLookupResult | null> {
  const res = await fetchWithTimeout(`https://${host}/api/v2/product/${encodeURIComponent(code)}.json`);
  if (!res || !res.ok) return null;
  try {
    const json = await res.json();
    if (json.status !== 1 || !json.product) return null;
    const p = json.product;
    if (!p.product_name && !p.generic_name && !p.brands) return null;
    return {
      product_name: p.product_name,
      generic_name: p.generic_name,
      brands: p.brands,
      categories: p.categories,
      categories_tags: p.categories_tags,
      image_front_small_url: p.image_front_small_url,
      ingredients_text: (() => {
        const raw = p.ingredients_text_en || p.ingredients_text;
        // Decode "&lt;2%" etc. so the saved text and the form field read cleanly.
        return raw ? decodeIngredientText(String(raw)) : undefined;
      })(),
      allergens_tags: Array.isArray(p.allergens_tags) ? p.allergens_tags : [],
      source,
    };
  } catch {
    return null;
  }
}

async function tryUpcItemDb(code: string): Promise<BarcodeLookupResult | null> {
  const res = await fetchWithTimeout(
    `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(code)}`,
  );
  if (!res || !res.ok) return null;
  try {
    const json = await res.json();
    const item = Array.isArray(json.items) ? json.items[0] : null;
    if (!item) return null;
    return {
      product_name: item.title,
      brands: item.brand,
      categories: item.category,
      categories_tags: item.category
        ? String(item.category).split(/[>,/]/).map((s: string) => s.trim().toLowerCase()).filter(Boolean)
        : [],
      image_front_small_url: Array.isArray(item.images) ? item.images[0] : undefined,
      source: "upcitemdb",
    };
  } catch {
    return null;
  }
}

// Race all sources in parallel; return the first non-null following our preferred priority.
export async function lookupBarcode(code: string): Promise<BarcodeLookupResult | null> {
  const clean = code.trim();
  if (!clean) return null;
  const tasks = [
    tryOpenFacts("world.openfoodfacts.org", clean, "openfoodfacts"),
    tryOpenFacts("world.openproductsfacts.org", clean, "openproductsfacts"),
    tryOpenFacts("world.openbeautyfacts.org", clean, "openbeautyfacts"),
    tryUpcItemDb(clean),
  ];
  const results = await Promise.all(tasks);
  // Priority order matches array order above.
  return results.find((r) => r != null) ?? null;
}

/**
 * The forms one barcode can be saved under: iOS reports a 12-digit UPC-A as
 * a 13-digit EAN with a leading "0", and uploads use either form.
 */
export function barcodeVariants(code: string): string[] {
  const clean = code.trim();
  if (!clean) return [];
  const variants = new Set([clean]);
  if (/^0\d{12}$/.test(clean)) variants.add(clean.slice(1));
  if (/^\d{12}$/.test(clean)) variants.add(`0${clean}`);
  return [...variants];
}

/**
 * Chooses what a food scan shows. Open Food Facts wins because only it
 * carries the printed ingredient list; our saved list fills in a missing name
 * or brand, and answers on its own when the food database has nothing. The
 * general product databases come last.
 */
export function pickFoodLookup(
  saved: SavedBarcode | null,
  found: BarcodeLookupResult | null,
): BarcodeLookupResult | null {
  const usable = saved && (saved.name?.trim() || saved.brand?.trim()) ? saved : null;
  if (found?.source === "openfoodfacts") {
    if (!usable) return found;
    const merged: BarcodeLookupResult = { ...found };
    if (!merged.product_name && !merged.generic_name && usable.name) merged.product_name = usable.name;
    if (!merged.brands && usable.brand) merged.brands = usable.brand;
    return merged;
  }
  if (!usable) return found;
  const result: BarcodeLookupResult = { source: "catalog" };
  if (usable.name) result.product_name = usable.name;
  if (usable.brand) result.brands = usable.brand;
  if (usable.category) result.categories = usable.category;
  if (usable.image_url) result.image_front_small_url = usable.image_url;
  return result;
}

/**
 * Food-scanner lookup: our saved barcode list and the public databases are
 * asked together. `readSaved` is passed in so this module stays free of the
 * signed-in database client (the public recall search imports it too); a
 * failed read of the saved list never blocks the public lookup.
 */
export async function lookupFoodBarcode(
  code: string,
  readSaved: (variants: string[]) => Promise<SavedBarcode | null>,
): Promise<BarcodeLookupResult | null> {
  const variants = barcodeVariants(code);
  if (variants.length === 0) return null;
  const [saved, found] = await Promise.all([
    readSaved(variants).catch(() => null),
    lookupBarcode(code),
  ]);
  return pickFoodLookup(saved, found);
}
