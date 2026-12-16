import { searchProductListings } from "@/lib/productListingSearch.functions";
import type { CatalogSearchResult } from "@/lib/searchProductCatalog";

/** The outside-database half of product search, for `searchProductCatalog`. */
export function liveProductSearch(query: string, signal: AbortSignal): Promise<CatalogSearchResult[]> {
  return searchProductListings({ data: { query }, signal });
}
