import { describe, it, expect, vi } from "vitest";
import {
  searchProductCatalog,
  mergeSearchResults,
  escapeIlikePattern,
  CATALOG_ROWS_PER_COLUMN,
  catalogPatterns,
} from "./searchProductCatalog";
import { isBackgroundRequest } from "./backgroundRequest";

function makeSupabaseMock(rowsByColumn: Record<string, unknown[]>) {
  const calls: Array<{ column: string; pattern: string }> = [];
  const limits: number[] = [];
  const signals: AbortSignal[] = [];
  const supabase = {
    from: () => ({
      select: () => ({
        ilike: (column: string, pattern: string) => ({
          limit: (n: number) => {
            calls.push({ column, pattern });
            limits.push(n);
            const result = Promise.resolve({ data: rowsByColumn[column] ?? [], error: null });
            return Object.assign(result, {
              abortSignal: (signal: AbortSignal) => {
                signals.push(signal);
                return result;
              },
            });
          },
        }),
      }),
    }),
  };
  return { supabase, calls, limits, signals };
}

type Item = { upc: string; title: string; brand?: string; category?: string; images?: string[] };
// Stands in for the outside-database search: the listings it would return.
function live(body: { items: Item[] }) {
  return body.items.map((i) => ({
    barcode: i.upc,
    name: i.title,
    brand: i.brand ?? null,
    category: i.category ?? null,
    imageUrl: null,
    source: "upcitemdb",
  }));
}

describe("escapeIlikePattern", () => {
  it("escapes % and _ so they're matched literally, not as wildcards", () => {
    expect(escapeIlikePattern("50% off")).toBe("50\\% off");
    expect(escapeIlikePattern("under_5")).toBe("under\\_5");
  });

  it("escapes a literal backslash too, so the escaping itself can't be escaped away", () => {
    expect(escapeIlikePattern("a\\b")).toBe("a\\\\b");
  });

  it("leaves ordinary text untouched", () => {
    expect(escapeIlikePattern("Nuna Pipa")).toBe("Nuna Pipa");
  });
});

describe("mergeSearchResults", () => {
  const catalogHit = {
    barcode: "111",
    name: "Nuna Pipa",
    brand: "Nuna",
    category: "car_seat",
    imageUrl: null,
    source: "openfoodfacts",
  };
  const liveDuplicate = {
    barcode: "111",
    name: "Nuna Pipa (live)",
    brand: "Nuna",
    category: null,
    imageUrl: null,
    source: "upcitemdb",
  };
  const liveUnique = {
    barcode: "222",
    name: "Chicco KeyFit",
    brand: "Chicco",
    category: "car_seat",
    imageUrl: null,
    source: "upcitemdb",
  };

  it("catalog entry wins over a live duplicate with the same barcode", () => {
    const merged = mergeSearchResults([catalogHit], [liveDuplicate, liveUnique]);
    expect(merged).toHaveLength(2);
    expect(merged.find((r) => r.barcode === "111")?.name).toBe("Nuna Pipa");
  });

  it("dedupes barcode-less results by name+brand (case-insensitive)", () => {
    const a = {
      barcode: null,
      name: "Widget",
      brand: "Acme",
      category: null,
      imageUrl: null,
      source: "upcitemdb",
    };
    const b = {
      barcode: null,
      name: "WIDGET",
      brand: "acme",
      category: null,
      imageUrl: null,
      source: "upcitemdb",
    };
    expect(mergeSearchResults([a], [b])).toHaveLength(1);
  });

  it("caps the merged list at 20", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      barcode: String(i),
      name: `Product ${i}`,
      brand: null,
      category: null,
      imageUrl: null,
      source: "upcitemdb",
    }));
    expect(mergeSearchResults([], many)).toHaveLength(20);
  });
});

describe("searchProductCatalog orchestration", () => {
  it("returns [] for a too-short query without hitting the network or DB", async () => {
    const { supabase, calls } = makeSupabaseMock({});
    const liveSearch = vi.fn();
    const result = await searchProductCatalog("a", { supabase, liveSearch });
    expect(result).toEqual([]);
    expect(calls).toHaveLength(0);
    expect(liveSearch).not.toHaveBeenCalled();
  });

  it("queries both name and brand columns with the same escaped pattern for a one-word query", async () => {
    const { supabase, calls } = makeSupabaseMock({});
    const liveSearch = vi.fn().mockResolvedValue(live({ items: [] }));
    await searchProductCatalog("50%off", { supabase, liveSearch });
    expect(calls).toEqual([
      { column: "name", pattern: "%50\\%off%" },
      { column: "brand", pattern: "%50\\%off%" },
    ]);
  });

  it("merges catalog and live results", async () => {
    const { supabase } = makeSupabaseMock({
      name: [
        {
          barcode: "111",
          name: "Nuna Pipa",
          brand: "Nuna",
          category: "car_seat",
          image_url: null,
          source: "openfoodfacts",
        },
      ],
      brand: [],
    });
    const liveSearch = vi.fn().mockResolvedValue(
      live({
        items: [
          {
            upc: "222",
            title: "Chicco KeyFit",
            brand: "Chicco",
            category: "Car Seats",
            images: [],
          },
        ],
      }),
    );
    const result = await searchProductCatalog("nuna", { supabase, liveSearch });
    expect(result.map((r) => r.barcode).sort()).toEqual(["111", "222"]);
  });

  it("a failing catalog query doesn't prevent live results from returning", async () => {
    const supabase = {
      from: () => ({
        select: () => ({
          ilike: () => ({
            limit: () => Promise.reject(new Error("db down")),
          }),
        }),
      }),
    };
    const liveSearch = vi
      .fn()
      .mockResolvedValue(
        live({ items: [{ upc: "333", title: "Still Works", images: [] }] }),
      );
    const result = await searchProductCatalog("still works", { supabase, liveSearch });
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Still Works");
  });

  it("a failing live search doesn't prevent catalog results from returning", async () => {
    const { supabase } = makeSupabaseMock({
      name: [
        {
          barcode: "444",
          name: "Cached Item",
          brand: null,
          category: null,
          image_url: null,
          source: "manual",
        },
      ],
      brand: [],
    });
    const liveSearch = vi.fn().mockRejectedValue(new Error("network down"));
    const result = await searchProductCatalog("cached item", { supabase, liveSearch });
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Cached Item");
  });

  it("adversarial: a query designed to look like extra filter syntax is treated as a plain literal string", async () => {
    const { supabase, calls } = makeSupabaseMock({});
    const liveSearch = vi.fn().mockResolvedValue(live({ items: [] }));
    const hostile = 'x"),category.eq.formula,or(name.ilike."%';
    await searchProductCatalog(hostile, { supabase, liveSearch });
    // Passed through as a single bound .ilike() value on one column at a
    // time (never concatenated into a raw filter-expression string), so
    // there's no OR-clause/column-injection surface here to exploit —
    // confirm the mock received it as an opaque pattern, not parsed apart.
    expect(calls[0].pattern).toContain(hostile.replace(/%/g, "\\%"));
  });

  // Regression: unbounded `%query%` scans made name search slow enough that
  // the page-level timeout replaced the "Add a product" screen.
  it("caps rows fetched from the catalog per column", async () => {
    const { supabase, limits } = makeSupabaseMock({});
    const liveSearch = vi.fn().mockResolvedValue(live({ items: [] }));
    await searchProductCatalog("nuna pipa", { supabase, liveSearch });
    expect(limits.length).toBeGreaterThan(0);
    expect(limits.every((n) => n === CATALOG_ROWS_PER_COLUMN)).toBe(true);
  });

  it("skips the catalog table for 2-character queries the trigram index can't serve", async () => {
    const { supabase, calls } = makeSupabaseMock({});
    const liveSearch = vi.fn().mockResolvedValue(live({ items: [] }));
    await searchProductCatalog("ab", { supabase, liveSearch });
    expect(calls).toHaveLength(0);
    // ...and too little typed to spend the outside databases' allowance on.
    expect(liveSearch).not.toHaveBeenCalled();
  });

  it("tags every request as a background request so a slow search never replaces the page", async () => {
    const { supabase, signals } = makeSupabaseMock({});
    const liveSearch = vi.fn().mockResolvedValue(live({ items: [] }));
    await searchProductCatalog("nuna", { supabase, liveSearch });
    expect(signals).toHaveLength(2);
    expect(signals.every(isBackgroundRequest)).toBe(true);
    const liveSignal = liveSearch.mock.calls[0][1] as AbortSignal;
    expect(isBackgroundRequest(liveSignal)).toBe(true);
  });

  it("aborting the caller's signal cancels the in-flight search", async () => {
    const { supabase, signals } = makeSupabaseMock({});
    let liveSignal: AbortSignal | undefined;
    const liveSearch = vi.fn((_query: string, signal: AbortSignal) => {
      liveSignal = signal;
      return new Promise<never>((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    });
    const controller = new AbortController();
    const pending = searchProductCatalog("nuna", {
      supabase,
      liveSearch,
      signal: controller.signal,
    });
    await new Promise((r) => setTimeout(r, 0));
    controller.abort();
    await expect(pending).resolves.toEqual([]);
    expect(liveSignal?.aborted).toBe(true);
    expect(signals.every((s) => s.aborted)).toBe(true);
  });
});

// Regression: typing "munchkin high chair" showed nothing, because the whole
// phrase was matched against name OR brand, and catalog rows store the brand
// ("Munchkin") separately from the name ("360 Cloud High Chair").
describe("multi-word product search (munchkin high chair)", () => {
  const munchkinChair = {
    barcode: "735282000001",
    name: "360 Cloud High Chair",
    brand: "Munchkin",
    category: "high_chair",
    image_url: null,
    source: "upcitemdb",
  };
  const munchkinBottle = { ...munchkinChair, barcode: "735282000002", name: "LATCH Bottle" };

  it("builds patterns that let brand and name words match separately", () => {
    expect(catalogPatterns("munchkin high chair")).toEqual([
      { column: "name", pattern: "%munchkin%high%chair%" },
      { column: "name", pattern: "%high%chair%" },
      { column: "brand", pattern: "%munchkin%" },
    ]);
  });

  it("finds a Munchkin high chair stored as brand + name, and ranks out unrelated Munchkin products", async () => {
    const supabase = {
      from: () => ({
        select: () => ({
          ilike: (column: string, pattern: string) => ({
            limit: () => {
              let data: unknown[] = [];
              if (column === "name" && pattern === "%high%chair%") data = [munchkinChair];
              if (column === "brand" && pattern === "%munchkin%") data = [munchkinBottle, munchkinChair];
              return Promise.resolve({ data, error: null });
            },
          }),
        }),
      }),
    };
    const liveSearch = vi.fn().mockResolvedValue(live({ items: [] }));
    const result = await searchProductCatalog("munchkin high chair", { supabase, liveSearch });
    expect(result.map((r) => r.name)).toEqual(["360 Cloud High Chair"]);
    expect(result[0].brand).toBe("Munchkin");
  });

  it("puts live results that match every typed word first", async () => {
    const { supabase } = makeSupabaseMock({});
    const liveSearch = vi.fn().mockResolvedValue(
      live({
        items: [
          { upc: "1", title: "Munchkin Bath Toy", brand: "Munchkin", images: [] },
          { upc: "2", title: "Munchkin 360 Cloud High Chair, Grey", brand: "Munchkin", images: [] },
        ],
      }),
    );
    const result = await searchProductCatalog("munchkin high chair", { supabase, liveSearch });
    expect(result[0].barcode).toBe("2");
  });
});

describe("name-only product directory", () => {
  it("searches the combined search view, so directory products are found too", async () => {
    const tables: string[] = [];
    const { supabase: base } = makeSupabaseMock({
      name: [
        {
          barcode: null,
          name: "Jool Baby Nova Nature Baby Swing",
          brand: "Jool Baby",
          category: "swing",
          image_url: null,
          source: "directory_seed",
        },
      ],
    });
    const supabase = {
      from: (table: string) => {
        tables.push(table);
        return base.from();
      },
    };
    const liveSearch = vi.fn().mockResolvedValue([]);
    const result = await searchProductCatalog("jool nova swing", { supabase, liveSearch });
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.every((t) => t === "product_search_index")).toBe(true);
    expect(result[0]).toMatchObject({ name: "Jool Baby Nova Nature Baby Swing", barcode: null });
  });
});
