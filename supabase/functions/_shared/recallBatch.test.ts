import { describe, it, expect, vi } from "vitest";
import {
  matchCriticalRecall,
  matchProductAgainstCpsc,
  matchProductAgainstFda,
  pickWeeklyFeedRows,
  isCpscBabyRelevant,
  isFoodRecallTooOld,
  parseRecallDate,
  runRecallBatch,
  type BatchProduct,
} from "./recallBatch";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

function product(overrides: Partial<BatchProduct> = {}): BatchProduct {
  return {
    id: "prod-1",
    user_id: "user-1",
    name: "Widget",
    brand: null,
    category: null,
    model: null,
    ...overrides,
  };
}

describe("matchCriticalRecall", () => {
  it("matches on a keyword in the product name", () => {
    expect(matchCriticalRecall(product({ name: "Nara Organics Infant Formula" }))).toMatchObject({
      id: "nara-organics-infant-formula-2024",
    });
  });

  it("does not match an unrelated product", () => {
    expect(matchCriticalRecall(product({ name: "Similac Advance" }))).toBeNull();
  });
});

describe("matchProductAgainstCpsc (regression: Pipa RX false positive)", () => {
  it("does not match a base-model recall against a variant name missing its distinguishing token", () => {
    const recall = {
      RecallID: 1,
      Title: "Nuna Recalls Pipa Infant Car Seats",
      Products: [{ Name: "Nuna Pipa", Model: "PIPA-001", Type: "Infant Car Seat" }],
      Manufacturers: [{ Name: "Nuna" }],
      Description: "This recall does not include the Pipa RX.",
    };
    expect(matchProductAgainstCpsc(product({ name: "Pipa RX", brand: "Nuna" }), recall)).toBe(
      false,
    );
  });

  it("matches the genuine variant recall", () => {
    const recall = {
      RecallID: 2,
      Title: "Nuna Recalls Pipa RX Infant Car Seats",
      Products: [{ Name: "Nuna Pipa RX", Model: "PIPARX-001", Type: "Infant Car Seat" }],
      Manufacturers: [{ Name: "Nuna" }],
    };
    expect(matchProductAgainstCpsc(product({ name: "Pipa RX", brand: "Nuna" }), recall)).toBe(true);
  });
});

describe("matchProductAgainstCpsc includes the product's own model field", () => {
  // Same brand/name, different model — the recall's Products.Model is the
  // only thing that distinguishes them. Previously this matcher built its
  // product-side text from name+brand only (unlike matchProductAgainstExtra,
  // which already included model), so a saved product's own model number
  // never factored into the match at all.
  const recall = {
    RecallID: 3,
    Title: "Acme Recalls Widget Model X200 Due to Choking Hazard",
    Products: [{ Name: "Widget", Model: "X200", Type: "Toy" }],
    Manufacturers: [{ Name: "Acme" }],
  };

  it("matches when the product's model matches the recalled model", () => {
    expect(
      matchProductAgainstCpsc(product({ name: "Widget", brand: "Acme", model: "X200" }), recall),
    ).toBe(true);
  });

  it("regression: does not match a same-name-same-brand product with a different model — this used to be a false positive since model was never checked", () => {
    expect(
      matchProductAgainstCpsc(product({ name: "Widget", brand: "Acme", model: "Y300" }), recall),
    ).toBe(false);
  });

  it("still matches on name+brand alone when the product has no model recorded (unchanged behavior)", () => {
    expect(
      matchProductAgainstCpsc(product({ name: "Widget", brand: "Acme", model: null }), recall),
    ).toBe(true);
  });
});

describe("matchProductAgainstFda", () => {
  it("matches against product_description, not reason_for_recall", () => {
    expect(
      matchProductAgainstFda("Bobbie Gentle Formula", {
        product_description: "Bobbie Gentle Formula 12.7oz",
      }),
    ).toBe(true);
    expect(
      matchProductAgainstFda("Bobbie Gentle Formula", {
        reason_for_recall: "Bobbie Gentle Formula contamination",
      }),
    ).toBe(false);
  });
});

describe("runRecallBatch", () => {
  function mockFetch(handlers: Record<string, unknown>) {
    return vi.fn(async (url: string) => {
      for (const [needle, body] of Object.entries(handlers)) {
        if (url.includes(needle)) return jsonResponse(body);
      }
      return jsonResponse([]);
    }) as unknown as typeof fetch;
  }

  it("critical recall match produces one catalog row and one match entry, no network needed", async () => {
    const fetchImpl = mockFetch({
      "saferproducts.gov": [],
      "fsis.usda.gov": [],
      "transportation.gov": [],
      "canada.ca": [],
      "opendatasoft.com": { results: [] },
      "api.fda.gov": { results: [] },
    });
    const result = await runRecallBatch(fetchImpl, [
      product({ id: "p1", name: "Nara Infant Formula" }),
    ]);
    expect(result.matches).toEqual([
      {
        user_id: "user-1",
        product_id: "p1",
        source: "critical",
        source_id: "nara-organics-infant-formula-2024",
      },
    ]);
    expect(result.catalogRows).toHaveLength(1);
  });

  it("dedupes catalog rows when multiple products match the same recall, but records a match per product", async () => {
    const fetchImpl = mockFetch({
      "saferproducts.gov": [
        {
          RecallID: 99,
          Title: "Acme Recalls Widget",
          Products: [{ Name: "Widget" }],
          Manufacturers: [{ Name: "Acme" }],
        },
      ],
      "fsis.usda.gov": [],
      "transportation.gov": [],
      "canada.ca": [],
      "opendatasoft.com": { results: [] },
      "api.fda.gov": { results: [] },
    });
    const products = [
      product({ id: "p1", user_id: "u1", name: "Widget", brand: "Acme" }),
      product({ id: "p2", user_id: "u2", name: "Widget", brand: "Acme" }),
    ];
    const result = await runRecallBatch(fetchImpl, products);
    expect(result.catalogRows).toHaveLength(1);
    expect(result.matches).toHaveLength(2);
    expect(result.matches.map((m) => m.product_id).sort()).toEqual(["p1", "p2"]);
  });

  it("FDA hit links to every product sharing that name, from a single fetch per unique name", async () => {
    const fetchImpl = mockFetch({
      "saferproducts.gov": [],
      "fsis.usda.gov": [],
      "transportation.gov": [],
      "canada.ca": [],
      "opendatasoft.com": { results: [] },
      "api.fda.gov": {
        results: [{ recall_number: "F-1", product_description: "Bobbie Gentle Formula" }],
      },
    });
    const products = [
      product({ id: "p1", user_id: "u1", name: "Bobbie Gentle Formula" }),
      product({ id: "p2", user_id: "u2", name: "Bobbie Gentle Formula" }),
      product({ id: "p3", user_id: "u3", name: "Unrelated Item" }),
    ];
    const fetchSpy = fetchImpl as unknown as ReturnType<typeof vi.fn>;
    const result = await runRecallBatch(fetchImpl, products);
    const fdaMatches = result.matches.filter((m) => m.source === "fda");
    expect(fdaMatches.map((m) => m.product_id).sort()).toEqual(["p1", "p2"]);
    // Exactly one FDA fetch per unique product name (2 unique names here),
    // not one per product.
    const fdaCalls = fetchSpy.mock.calls.filter((c) => !String(c[0]).includes("report_date") && String(c[0]).includes("api.fda.gov"));
    expect(fdaCalls).toHaveLength(2);
  });

  it("a source failing entirely doesn't prevent matches from the others", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("saferproducts.gov")) throw new Error("CPSC down");
      if (url.includes("api.fda.gov")) return jsonResponse({ results: [] });
      return jsonResponse([]);
    }) as unknown as typeof fetch;
    const result = await runRecallBatch(fetchImpl, [product({ name: "Nara Infant Formula" })]);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].source).toBe("critical");
  });

  // ── Regression: reported bug — a Beech-Nut baby food product got flagged
  // with a recall alert for an entirely unrelated Grizzlies granola product.
  // Root cause (fixed in recallMatch.ts's fuzzyMatchProduct): substring
  // matching let "beech" and "nut" match as fragments of "Beechwood" and
  // "Peanuts" in the granola recall's title, with neither word actually
  // present. This test seeds exactly that scenario at the full
  // runRecallBatch level (add a Beech-Nut product, seed the Grizzlies
  // recall via the mocked CPSC feed) and asserts no match is produced. ──
  it("regression: a Beech-Nut product does NOT get matched to an unrelated Grizzlies granola recall", async () => {
    const fetchImpl = mockFetch({
      "saferproducts.gov": [
        {
          RecallID: 555,
          Title: "Grizzlies Granola Recalls Beechwood Trail Mix Bars Due to Undeclared Peanuts",
          Products: [{ Name: "Grizzlies Beechwood Trail Mix Bar", Type: "Granola" }],
          Manufacturers: [{ Name: "Grizzlies Snack Co" }],
          Hazards: [{ Name: "Allergen — undeclared peanuts" }],
        },
      ],
      "fsis.usda.gov": [],
      "transportation.gov": [],
      "canada.ca": [],
      "opendatasoft.com": { results: [] },
      "api.fda.gov": { results: [] },
    });
    const result = await runRecallBatch(fetchImpl, [
      product({ id: "beech-nut-1", user_id: "u1", name: "Beech-Nut", category: "baby_food" }),
    ]);
    expect(result.matches).toEqual([]);
    expect(result.catalogRows).toHaveLength(0);
  });

  it("a genuine Beech-Nut recall (brand actually named in the recall) still matches — true positive", async () => {
    const fetchImpl = mockFetch({
      "saferproducts.gov": [
        {
          RecallID: 556,
          Title: "Beech-Nut Nutrition Recalls Naturals Oatmeal Baby Food Pouches",
          Products: [{ Name: "Beech-Nut Naturals Oatmeal Pouch", Type: "Baby Food" }],
          Manufacturers: [{ Name: "Beech-Nut Nutrition Company" }],
          Hazards: [{ Name: "Possible elevated arsenic levels" }],
        },
      ],
      "fsis.usda.gov": [],
      "transportation.gov": [],
      "canada.ca": [],
      "opendatasoft.com": { results: [] },
      "api.fda.gov": { results: [] },
    });
    const result = await runRecallBatch(fetchImpl, [
      product({ id: "beech-nut-1", user_id: "u1", name: "Beech-Nut", category: "baby_food" }),
    ]);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]).toMatchObject({
      product_id: "beech-nut-1",
      source: "cpsc",
      source_id: "556",
    });
  });
});

describe("this week's recalls are saved for every family's Recall Radar", () => {
  const now = new Date("2026-12-02T13:00:00Z");
  const cpsc = [
    { RecallID: 1, Title: "Acme Recalls Infant Swings Due to Fall Hazard", RecallDate: "2026-11-30T00:00:00" },
    { RecallID: 2, Title: "Acme Recalls Baby Loungers", RecallDate: "2026-11-20T00:00:00" },
    { RecallID: 3, Title: "Acme Recalls Adult Portable Bed Rails", RecallDate: "2026-12-01T00:00:00" },
  ];

  it("keeps baby-related recalls from the past 7 days, owned by anyone or not", () => {
    const rows = pickWeeklyFeedRows(cpsc, [], now);
    expect(rows.map((r) => r.source_id)).toEqual(["1"]);
    expect(rows[0]?.recall_date).toBe("2026-11-30");
  });

  it("a scan with no matching products still saves the week's recalls", async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      jsonResponse(
        url.includes("saferproducts.gov")
          ? cpsc
          : url.includes("report_date")
            ? {
                results: [
                  { recall_number: "F-1", product_description: "Infant formula powder", report_date: "20261201" },
                  { recall_number: "F-2", product_description: "Frozen pizza", report_date: "20261201" },
                ],
              }
            : url.includes("api.fda.gov") || url.includes("opendatasoft.com")
              ? { results: [] }
              : [],
      ),
    ) as unknown as typeof fetch;
    const result = await runRecallBatch(fetchImpl, [], now);
    expect(result.matches).toEqual([]);
    expect(result.catalogRows.map((r) => `${r.source}:${r.source_id}`).sort()).toEqual(["cpsc:1", "fda:F-1"]);
    expect(result.catalogRows.find((r) => r.source === "fda")?.recall_date).toBe("2026-12-01");
  });
});

// Regression: a product picked from search is saved under its store-listing
// title, which carries a color/pack suffix that recall notices never repeat.
// The every-30-minutes job must still match it.
describe("products saved from search are still matched by the recall job", () => {
  const recall = {
    RecallID: 99999,
    Title: "Munchkin Recalls 360 Cloud High Chairs Due to Fall Hazard",
    Products: [{ Name: "Munchkin 360 Cloud High Chair", Type: "High Chairs" }],
    Manufacturers: [{ Name: "Munchkin Inc." }],
  };
  const product = (name: string): BatchProduct => ({
    id: "p1",
    user_id: "u1",
    name,
    brand: "Munchkin",
    category: "high_chair",
    model: null,
  });

  it("matches the clean product name", () => {
    expect(matchProductAgainstCpsc(product("360 Cloud High Chair"), recall)).toBe(true);
  });

  it("matches a retail listing title with color and pack size", () => {
    expect(matchProductAgainstCpsc(product("Munchkin 360 Cloud High Chair, Grey"), recall)).toBe(true);
    expect(matchProductAgainstCpsc(product("Munchkin 360 Cloud High Chair - White, 1 Count"), recall)).toBe(true);
  });

  it("still does not match a different Munchkin product", () => {
    expect(matchProductAgainstCpsc(product("Munchkin LATCH Bottle, Blue"), recall)).toBe(false);
  });
});

// ── Regression: a "Waffles" Food Log entry was flagged with a Nature's Path
// waffle recall from October 2023 whose lots had long expired.
describe("food recalls older than a year are not matched", () => {
  const now = new Date("2026-12-15T12:00:00Z");

  it("parses openFDA and ISO dates, and treats unknown dates as unknown", () => {
    expect(parseRecallDate("20231019")?.toISOString().slice(0, 10)).toBe("2023-10-19");
    expect(parseRecallDate("2026-11-30")?.toISOString().slice(0, 10)).toBe("2026-11-30");
    expect(parseRecallDate("")).toBeNull();
    expect(parseRecallDate("not a date")).toBeNull();
  });

  it("only recalls more than 365 days old count as too old", () => {
    expect(isFoodRecallTooOld("20231019", now)).toBe(true);
    expect(isFoodRecallTooOld("2025-12-01", now)).toBe(true);
    expect(isFoodRecallTooOld("2026-01-15", now)).toBe(false);
    expect(isFoodRecallTooOld(null, now)).toBe(false);
  });

  function fdaFetch(results: unknown[]) {
    return vi.fn(async (url: string) => {
      if (url.includes("api.fda.gov")) return jsonResponse({ results });
      if (url.includes("opendatasoft.com")) return jsonResponse({ results: [] });
      return jsonResponse([]);
    }) as unknown as typeof fetch;
  }

  const waffles = product({
    id: "waffles",
    name: "Pumpkin Spice Waffles",
    brand: "Nature's Path",
    product_type: "food",
    barcode: "058449590774",
  });

  it("skips a 2023 FDA food recall even when brand, name and UPC all match", async () => {
    const result = await runRecallBatch(
      fdaFetch([
        {
          recall_number: "F-0001-2024",
          product_description:
            "NATURE'S PATH ORGANIC PUMPKIN SPICE WAFFLES, 7 OZ., UPC 0 5844959077 4",
          reason_for_recall: "undeclared peanut",
          recall_initiation_date: "20231019",
        },
      ]),
      [waffles],
      now,
    );
    expect(result.matches.filter((m) => m.product_id === "waffles")).toEqual([]);
  });

  it("still matches the same food recall when it is recent", async () => {
    const result = await runRecallBatch(
      fdaFetch([
        {
          recall_number: "F-0002-2027",
          product_description:
            "NATURE'S PATH ORGANIC PUMPKIN SPICE WAFFLES, 7 OZ., UPC 0 5844959077 4",
          reason_for_recall: "undeclared peanut",
          recall_initiation_date: "20261201",
        },
      ]),
      [waffles],
      now,
    );
    expect(result.matches).toContainEqual(
      expect.objectContaining({ product_id: "waffles", source: "fda", source_id: "F-0002-2027" }),
    );
  });

  it("gear keeps matching old recalls — cribs and car seats stay in use for years", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("saferproducts.gov"))
        return jsonResponse([
          {
            RecallID: 7,
            Title: "Acme Recalls Dreamer Cribs",
            RecallDate: "2019-03-01T00:00:00",
            Products: [{ Name: "Dreamer Crib" }],
            Manufacturers: [{ Name: "Acme" }],
          },
        ]);
      if (url.includes("opendatasoft.com")) return jsonResponse({ results: [] });
      if (url.includes("api.fda.gov")) return jsonResponse({ results: [] });
      return jsonResponse([]);
    }) as unknown as typeof fetch;
    const result = await runRecallBatch(
      fetchImpl,
      [product({ id: "crib", name: "Dreamer Crib", brand: "Acme" })],
      now,
    );
    expect(result.matches).toContainEqual(
      expect.objectContaining({ product_id: "crib", source: "cpsc" }),
    );
  });
});

describe("weekly feed keywords", () => {
  it("counts a recalled children's board book as baby-related", () => {
    expect(
      isCpscBabyRelevant({ RecallID: 11088, Title: "Make Believe Ideas Recalls ‘I Spy a Fly!’ Board Books" }),
    ).toBe(true);
  });
});
