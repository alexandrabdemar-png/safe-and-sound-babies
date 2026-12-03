import { logError } from "@/lib/sanitize-error";
import { markBackgroundRequest } from "@/lib/backgroundRequest";
import { matchScore } from "@/lib/foodSearchMatch";
// Product search — separate from barcode scanning. Searches the shared
// product_catalog cache by name/brand, plus a live call to UPCitemdb's own
// search-by-keyword endpoint (the one configured free source whose API
// actually supports text search rather than only barcode lookup), and
// merges the two into one result list.

export type CatalogSearchResult = {
  barcode: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  imageUrl: string | null;
  source: string;
};

// Minimal shape of what we need from the supabase-js client, so this stays
// unit-testable with a hand-rolled mock instead of a real Supabase client.
// (The real client's builder is thenable but not a plain Promise — `await`
// works on it either way, so a plain Promise-returning function still
// structurally satisfies call sites that just `await` the result.)
type QueryResult = { data: unknown[] | null; error: unknown };
type LimitedQuery = PromiseLike<QueryResult> & {
  abortSignal?: (signal: AbortSignal) => PromiseLike<QueryResult>;
};
type SupabaseLike = {
  from: (table: string) => {
    select: (columns: string) => {
      ilike: (column: string, pattern: string) => { limit: (count: number) => LimitedQuery };
    };
  };
};

/** Rows fetched per column. The merged list shows at most 20, so more is waste. */
export const CATALOG_ROWS_PER_COLUMN = 20;
/**
 * The trigram indexes on name/brand can only serve patterns of 3+ characters;
 * a 2-character `%xx%` falls back to a full table scan, which is what made
 * short searches crawl. Shorter queries use only the live keyword search.
 */
export const CATALOG_MIN_QUERY_LENGTH = 3;

// Escapes ILIKE wildcard metacharacters so a query containing a literal "%"
// or "_" (e.g. searching for "50% off" or "under_5") is matched literally
// rather than being interpreted as a Postgres LIKE wildcard.
export function escapeIlikePattern(query: string): string {
  return query.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * ILIKE patterns for one query. A single `%munchkin high chair%` never
 * matched a catalog row stored as brand "Munchkin" + name "360 Cloud High
 * Chair" (or a name with words between "high" and "chair"), so multi-word
 * queries also search:
 *   name  ILIKE %munchkin%high%chair%   (words in order, gaps allowed)
 *   name  ILIKE %high%chair%            (brand typed first, then the product)
 *   brand ILIKE %munchkin%              (first word as the brand)
 * Rows are then ranked by how many typed words they contain.
 */
export function catalogPatterns(query: string): Array<{ column: "name" | "brand"; pattern: string }> {
  const words = query.trim().split(/\s+/).filter(Boolean).map(escapeIlikePattern);
  if (words.length <= 1) {
    const p = `%${escapeIlikePattern(query.trim())}%`;
    return [
      { column: "name", pattern: p },
      { column: "brand", pattern: p },
    ];
  }
  const out: Array<{ column: "name" | "brand"; pattern: string }> = [
    { column: "name", pattern: `%${words.join("%")}%` },
  ];
  const rest = words.slice(1).join("%");
  if (rest.replace(/[%\\]/g, "").length >= CATALOG_MIN_QUERY_LENGTH) {
    out.push({ column: "name", pattern: `%${rest}%` });
  }
  if (words[0].length >= CATALOG_MIN_QUERY_LENGTH) {
    out.push({ column: "brand", pattern: `%${words[0]}%` });
  } else {
    out.push({ column: "brand", pattern: `%${words.join(" ")}%` });
  }
  return out;
}

async function searchCatalogTable(
  supabase: SupabaseLike,
  query: string,
  signal?: AbortSignal,
): Promise<CatalogSearchResult[]> {
  if (query.length < CATALOG_MIN_QUERY_LENGTH) return [];
  const run = ({ column, pattern }: { column: "name" | "brand"; pattern: string }) => {
    const q = supabase
      .from("product_catalog")
      .select("barcode, name, brand, category, image_url, source")
      .ilike(column, pattern)
      .limit(CATALOG_ROWS_PER_COLUMN);
    return signal && q.abortSignal ? q.abortSignal(signal) : q;
  };
  // Separate single-column .ilike() calls (not a hand-built .or() filter
  // string) — .or() takes a raw PostgREST filter expression that user input
  // would be interpolated into, which is unnecessary filter-syntax injection
  // surface for something a plain parameterized column filter already covers.
  // Each call is caught on its own so one slow/failed pattern can't drop the rest.
  const responses = await Promise.all(
    catalogPatterns(query).map((p) =>
      Promise.resolve(run(p)).then(
        (r) => r,
        () => ({ data: [] as unknown[], error: null }),
      ),
    ),
  );
  const rows = responses.flatMap((r) => r.data ?? []) as Array<{
    barcode: string;
    name: string | null;
    brand: string | null;
    category: string | null;
    image_url: string | null;
    source: string;
  }>;
  const mapped = rows
    .filter((r) => r.name)
    .map((r) => ({
      barcode: r.barcode,
      name: r.name as string,
      brand: r.brand,
      category: r.category,
      imageUrl: r.image_url,
      source: r.source,
    }));
  return rankByQuery(query, mapped);
}

/**
 * Best matches first; for multi-word queries, drops rows that contain fewer
 * than half the typed words (e.g. a Munchkin bottle for "munchkin high chair").
 */
export function rankByQuery(query: string, results: CatalogSearchResult[]): CatalogSearchResult[] {
  const multiWord = query.trim().split(/\s+/).length > 1;
  return results
    .map((r, i) => ({ r, i, s: matchScore(query, { name: r.name, brand: r.brand, barcode: r.barcode }) }))
    .filter((x) => !multiWord || x.s >= 0.5)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.r);
}

async function searchUpcItemDbLive(
  query: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<CatalogSearchResult[]> {
  if (signal?.aborted) return [];
  try {
    const controller = new AbortController();
    markBackgroundRequest(controller.signal);
    const timeout = setTimeout(() => controller.abort(), 5000);
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const res = await fetchImpl(
        `https://api.upcitemdb.com/prod/trial/search?s=${encodeURIComponent(query)}`,
        {
          signal: controller.signal,
        },
      );
      if (!res.ok) {
        // The free "trial" tier is quota-limited (and CORS/network issues
        // land here too) — surface *why* nothing came back instead of
        // silently returning [] and looking identical to "no matches
        // exist." A 429 here specifically means the shared trial quota is
        // exhausted, not that the product doesn't exist.
        logError(
          `[searchProductCatalog] UPCitemdb live search failed: HTTP ${res.status} for query "${query}"`,
        );
        return [];
      }
      const json = (await res.json()) as { items?: Array<Record<string, unknown>> };
      const items = Array.isArray(json.items) ? json.items : [];
      return items
        .filter((item) => typeof item.title === "string" && item.title)
        .slice(0, 15)
        .map((item) => ({
          barcode: typeof item.upc === "string" ? item.upc : null,
          name: item.title as string,
          brand: typeof item.brand === "string" ? item.brand : null,
          category: typeof item.category === "string" ? item.category : null,
          imageUrl:
            Array.isArray(item.images) && typeof item.images[0] === "string"
              ? (item.images[0] as string)
              : null,
          source: "upcitemdb",
        }));
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
    }
  } catch (err) {
    // Superseded by a newer search — not a failure worth logging.
    if (signal?.aborted) return [];
    // Network failure, CORS rejection, or the 5s abort — same silent-[]
    // problem as the !res.ok branch above.
    logError(`[searchProductCatalog] UPCitemdb live search threw for query "${query}":`, err);
    return [];
  }
}

/**
 * Merges catalog + live results, deduping by barcode (catalog/cached
 * entries win over a live duplicate, since the cached one may already carry
 * a curated is_baby_product/category from a fuller lookup), then by
 * name+brand for barcode-less rows. Caps the combined list at 20.
 */
export function mergeSearchResults(
  catalogResults: CatalogSearchResult[],
  liveResults: CatalogSearchResult[],
): CatalogSearchResult[] {
  const seenBarcodes = new Set<string>();
  const seenNameBrand = new Set<string>();
  const merged: CatalogSearchResult[] = [];

  for (const r of [...catalogResults, ...liveResults]) {
    const key = r.barcode
      ? `b:${r.barcode}`
      : `nb:${r.name.toLowerCase()}|${(r.brand ?? "").toLowerCase()}`;
    if (r.barcode) {
      if (seenBarcodes.has(r.barcode)) continue;
      seenBarcodes.add(r.barcode);
    } else {
      if (seenNameBrand.has(key)) continue;
      seenNameBrand.add(key);
    }
    merged.push(r);
    if (merged.length >= 20) break;
  }
  return merged;
}

export async function searchProductCatalog(
  query: string,
  deps: { supabase: SupabaseLike; fetchImpl: typeof fetch; signal?: AbortSignal },
): Promise<CatalogSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  // Background request: a slow search must never replace the page (see
  // backgroundRequest.ts). A caller-supplied signal also cancels it.
  const controller = new AbortController();
  markBackgroundRequest(controller.signal);
  const outer = deps.signal;
  const onAbort = () => controller.abort();
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener("abort", onAbort, { once: true });

  try {
    const [catalogResults, liveResults] = await Promise.all([
      searchCatalogTable(deps.supabase, trimmed, controller.signal).catch(() => []),
      searchUpcItemDbLive(trimmed, deps.fetchImpl, controller.signal),
    ]);
    return mergeSearchResults(catalogResults, rankByQuery(trimmed, liveResults));
  } finally {
    outer?.removeEventListener("abort", onAbort);
  }
}
