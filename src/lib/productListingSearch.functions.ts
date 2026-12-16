import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fetchProductListings } from "@/lib/productListings.server";
import type { CatalogSearchResult } from "@/lib/searchProductCatalog";

/** Product search by name across the outside product databases (see productListings.server.ts). */
export const searchProductListings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { query: string }) => ({
    query: String(d?.query ?? "")
      .trim()
      .slice(0, 120),
  }))
  .handler(async ({ data }): Promise<CatalogSearchResult[]> => fetchProductListings(data.query));
