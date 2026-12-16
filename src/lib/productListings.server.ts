// Asks the outside product databases for products by name. Server-only:
// those databases refuse requests sent straight from a browser or the
// iPhone app. Every source is asked at once; one that is slow, down or out
// of its daily allowance is simply left out.
import {
  combineListings,
  parseBarcodeLookup,
  parseOpenFacts,
  parseOpenFoodFactsSearch,
  parseUpcItemDb,
} from "@/lib/productListingSources";
import type { CatalogSearchResult } from "@/lib/searchProductCatalog";

const SOURCE_TIMEOUT_MS = 5000;

async function getJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "PeaceOfMine/1.0", Accept: "application/json" },
    });
    if (!res.ok) {
      // 429 = that source's shared daily allowance is used up, not "no such product".
      console.error(`[productListingSearch] ${new URL(url).hostname} answered HTTP ${res.status}`);
      return null;
    }
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const openFactsUrl = (host: string, q: string) =>
  `https://${host}/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=10&fields=code,product_name,brands,image_small_url`;

export async function fetchProductListings(query: string): Promise<CatalogSearchResult[]> {
  const typed = query.trim();
  if (typed.length < 3) return [];
  const q = encodeURIComponent(typed);
  const paidKey = process.env["BARCODE_LOOKUP_API_KEY"];
  const [paid, upc, products, beauty, food] = await Promise.all([
    paidKey
      ? getJson(
          `https://api.barcodelookup.com/v3/products?search=${q}&formatted=y&key=${encodeURIComponent(paidKey)}`,
        )
      : Promise.resolve(null),
    getJson(`https://api.upcitemdb.com/prod/trial/search?s=${q}`),
    getJson(openFactsUrl("world.openproductsfacts.org", q)),
    getJson(openFactsUrl("world.openbeautyfacts.org", q)),
    getJson(
      `https://search.openfoodfacts.org/search?q=${q}&page_size=10&fields=code,product_name,brands,image_small_url`,
    ),
  ]);
  return combineListings(typed, [
    parseBarcodeLookup(paid),
    parseUpcItemDb(upc),
    parseOpenFacts(products, "openproductsfacts"),
    parseOpenFacts(beauty, "openbeautyfacts"),
    parseOpenFoodFactsSearch(food),
  ]);
}
