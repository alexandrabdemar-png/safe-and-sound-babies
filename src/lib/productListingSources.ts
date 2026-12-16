// Turns the answers of the outside product databases into one list for the
// product search box. Pure (no network) so it can be unit-tested; the server
// function in productListingSearch.functions.ts does the fetching.
import { matchScore } from "@/lib/foodSearchMatch";
import { normalizeBarcode } from "@/lib/normalizeBarcode";
import type { CatalogSearchResult } from "@/lib/searchProductCatalog";

type Json = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): Json[] =>
  Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === "object") : [];
const httpsUrl = (v: unknown): string | null => {
  const s = str(v);
  return s && s.startsWith("https://") ? s : null;
};

/** Open *Facts brands come as "Gerber, Nestlé", ["xx:Happybaby"] or missing. */
export function firstBrand(v: unknown): string | null {
  const raw = Array.isArray(v) ? v[0] : typeof v === "string" ? v.split(",")[0] : null;
  const s = str(raw);
  return s ? s.replace(/^[a-z]{2}:/i, "").trim() || null : null;
}

/** UPCitemdb keyword search: { items: [{ upc, ean, title, brand, category, images }] } */
export function parseUpcItemDb(json: unknown): CatalogSearchResult[] {
  return list((json as Json | null)?.["items"]).flatMap((item) => {
    const name = str(item["title"]);
    if (!name) return [];
    const images = Array.isArray(item["images"]) ? item["images"] : [];
    return [
      {
        barcode: str(item["upc"]) ?? str(item["ean"]),
        name,
        brand: str(item["brand"]),
        category: str(item["category"]),
        imageUrl: httpsUrl(images[0]),
        source: "upcitemdb",
      },
    ];
  });
}

/** Open Products / Beauty Facts search: { products: [{ code, product_name, brands, image_small_url }] } */
export function parseOpenFacts(json: unknown, source: string): CatalogSearchResult[] {
  return list((json as Json | null)?.["products"]).flatMap((p) => {
    const name = str(p["product_name"]);
    if (!name) return [];
    return [
      {
        barcode: str(p["code"]),
        name,
        brand: firstBrand(p["brands"]),
        category: null,
        imageUrl: httpsUrl(p["image_small_url"]),
        source,
      },
    ];
  });
}

/** Open Food Facts search service: { hits: [{ code, product_name, brands }] } */
export function parseOpenFoodFactsSearch(json: unknown): CatalogSearchResult[] {
  return list((json as Json | null)?.["hits"]).flatMap((p) => {
    const name = str(p["product_name"]);
    if (!name) return [];
    return [
      {
        barcode: str(p["code"]),
        name,
        brand: firstBrand(p["brands"]),
        category: null,
        imageUrl: httpsUrl(p["image_small_url"]),
        source: "openfoodfacts",
      },
    ];
  });
}

/** Barcode Lookup search: { products: [{ barcode_number, title, brand, category, images }] } */
export function parseBarcodeLookup(json: unknown): CatalogSearchResult[] {
  return list((json as Json | null)?.["products"]).flatMap((p) => {
    const name = str(p["title"]) ?? str(p["product_name"]);
    if (!name) return [];
    const images = Array.isArray(p["images"]) ? p["images"] : [];
    return [
      {
        barcode: str(p["barcode_number"]),
        name,
        brand: str(p["brand"]),
        category: str(p["category"]),
        imageUrl: httpsUrl(images[0]),
        source: "barcodelookup",
      },
    ];
  });
}

/**
 * One list from every source: only products that contain what was typed
 * (at least half the words of a longer search), best matches first, the same
 * barcode listed once. Earlier lists win ties, so pass the fullest source first.
 */
export function combineListings(
  query: string,
  lists: CatalogSearchResult[][],
  limit = 20,
): CatalogSearchResult[] {
  const multiWord = query.trim().split(/\s+/).length > 1;
  const seen = new Set<string>();
  return lists
    .flat()
    .map((r, i) => ({ r, i, s: matchScore(query, { name: r.name, brand: r.brand, barcode: r.barcode }) }))
    .filter((x) => (multiWord ? x.s >= 0.5 : x.s > 0))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.r)
    .filter((r) => {
      const code = r.barcode ? normalizeBarcode(r.barcode) : "";
      const key = code ? `b:${code}` : `n:${r.name.toLowerCase()}|${(r.brand ?? "").toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}
