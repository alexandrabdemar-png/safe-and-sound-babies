import { describe, expect, it } from "vitest";
import { knownBrandIn, nearWord, possibleRecallMatch, searchTermsWithoutBrand } from "./possibleRecall";
import { productMatchesRecall as inScan } from "./recallMatch";
import { runRecallBatch } from "./recallBatch";
import { productMatchesRecall as onSave } from "../../../src/lib/recallCheck";

// Made-up notices in CPSC's title format; not claims about real recalls.
const WAVE = "NESTIG Recalls Wave Cribs Due to Entrapment Hazard Wave Crib Nestig Inc., of New York";
const NO_MODEL = "NESTIG Recalls Cribs Due to Entrapment Hazard Nestig Inc.";
const PIPA = "Nuna Recalls Pipa Infant Car Seats Nuna Baby Essentials";
const GRACO = "Newell Brands Recalls Graco Cribs Due to Fall Hazard";

const cases: Array<[string, { name: string; brand?: string; category?: string }, string, boolean]> = [
  ["just the brand", { name: "Nestig", category: "Crib" }, WAVE, true],
  ["brand and type", { name: "Nestig crib", category: "Crib" }, WAVE, true],
  ["extra words, no brand saved", { name: "Nestig wave crib white oak", category: "Crib" }, WAVE, true],
  ["looks only, no model", { name: "nestig convertible crib natural wood", category: "Crib" }, WAVE, true],
  ["misspelled brand", { name: "Nestigg crib", category: "Crib" }, WAVE, true],
  ["brand in the brand box, vague name", { name: "Our crib", brand: "Nestig", category: "Crib" }, WAVE, true],
  ["model named, notice names none", { name: "Nestig cloud crib", category: "Crib" }, NO_MODEL, true],
  ["parent company issued the recall", { name: "Graco crib espresso", category: "Crib" }, GRACO, true],
  ["different model of the same brand", { name: "Nestig cloud crib", category: "Crib" }, WAVE, false],
  ["different kind of product", { name: "Nestig dresser", category: "Miscellaneous" }, WAVE, false],
  ["crib mattress is not the crib", { name: "Nestig crib mattress", category: "Crib" }, NO_MODEL, false],
  ["another brand", { name: "Babyletto crib white", category: "Crib" }, WAVE, false],
  ["no brand anywhere", { name: "White convertible crib oak", category: "Crib" }, "Dreamy Recalls Moon Cribs", false],
  ["sibling model code (Pipa RX)", { name: "Nuna Pipa RX Infant Car Seat", brand: "Nuna", category: "Car seat" }, PIPA, false],
  ["vague car seat", { name: "Nuna car seat", category: "Car seat" }, PIPA, true],
  ["sizes are not model codes", { name: "Nestig 3-in-1 crib 0-24 months", category: "Crib" }, WAVE, true],
];

describe("vague entries still reach the parent", () => {
  it.each(cases)("%s", (_label, product, notice, expected) => {
    expect(inScan(product, notice)).toBe(expected);
    // The on-save check has always ignored two-letter codes, so it asks about
    // an RX for a Pipa recall. Over-asking there is fine; missing isn't.
    if (!/\bRX\b/.test(product.name)) expect(onSave(product, notice)).toBe(expected);
  });

  it("the regular scan matches a vaguely named product and not the others", async () => {
    const recall = {
      RecallID: 1, Title: "NESTIG Recalls Wave Cribs Due to Entrapment Hazard", RecallDate: "2026-12-20T00:00:00",
      Products: [{ Name: "Wave Cribs" }], Manufacturers: [], Importers: [{ Name: "Nestig Inc." }],
    };
    const fetchMock = (async (url: string) =>
      String(url).includes("saferproducts.gov")
        ? { ok: true, status: 200, json: async () => [recall], text: async () => "" }
        : { ok: false, status: 404, json: async () => ({}), text: async () => "" }) as unknown as typeof fetch;
    const base = { user_id: "u", brand: null, model: null, product_type: "other", barcode: null };
    const { matches } = await runRecallBatch(
      fetchMock,
      [
        { ...base, id: "vague", name: "Nestig crib white oak", category: "Crib" },
        { ...base, id: "other-model", name: "Nestig cloud crib", category: "Crib" },
        { ...base, id: "other-brand", name: "Babyletto crib", category: "Crib" },
      ],
      new Date("2026-12-29T12:00:00Z"),
    );
    expect(matches.filter((m) => m.source === "cpsc").map((m) => m.product_id)).toEqual(["vague"]);
  });

  it("searches CPSC for the brand even when longer words follow", () => {
    expect(searchTermsWithoutBrand("Nestig breathable convertible mattress")).toContain("nestig");
    expect(searchTermsWithoutBrand("Graco crib espresso")[0]).toBe("Graco");
  });

  it("recognises brands and single typos only", () => {
    expect(knownBrandIn("my graco pack n play")).toBe("Graco");
    expect(knownBrandIn("white crib")).toBeNull();
    expect(nearWord("nestigg", "nestig")).toBe(true);
    expect(nearWord("graco", "grace")).toBe(false);
  });

  it("stays cheap enough for the scan (300 products x 600 notices)", () => {
    const kinds = ["Crib", "Stroller", "Car seat", "High chair", "Baby bottle", "Toys"];
    const products = Array.from({ length: 300 }, (_, i) => ({ name: `Brand${i} item ${i}`, category: kinds[i % 6] }));
    const notices = Array.from({ length: 600 }, (_, i) => `Maker${i} Recalls Model${i} ${kinds[i % 6]}s Due to Fall Hazard`);
    const started = performance.now();
    for (const p of products) for (const n of notices) possibleRecallMatch(p, n);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
