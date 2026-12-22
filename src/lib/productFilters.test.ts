import { describe, expect, it } from "vitest";
import {
  activeProductFilters,
  filterProducts,
  parseProductFilters,
  productFilterOptions,
  productYear,
  sortByUrgency,
  type FilterableProduct,
} from "./productFilters";

const now = new Date(2026, 11, 22, 12);
const make = (over: Partial<FilterableProduct> & { id: string }) => ({
  name: over.id,
  brand: null,
  category: null,
  added_at: "2026-06-15T12:00:00Z",
  purchased_at: null,
  replace_at: null,
  predicted_replacement_date: null,
  recalled: false,
  ...over,
});
const products = [
  make({ id: "crib", category: "Crib", purchased_at: "2024-05-10T12:00:00Z" }),
  make({
    id: "bottle",
    name: "Anti-Colic",
    brand: "Sample Co",
    category: "bottle",
    predicted_replacement_date: "2027-01-05",
  }),
  make({ id: "seat", category: "Car seat", predicted_replacement_date: "2026-11-01" }),
  make({ id: "mystery", category: "Something else", replace_at: "2030-01-01" }),
];
const ids = (filters: Parameters<typeof filterProducts>[1]) =>
  filterProducts(products, filters, now).map((p) => p.id);

describe("product filters", () => {
  it("shows everything with no filters", () => {
    expect(ids({})).toEqual(["crib", "bottle", "seat", "mystery"]);
  });

  it("matches a category saved as a label or a key, and unknown ones as other", () => {
    expect(ids({ category: "crib" })).toEqual(["crib"]);
    expect(ids({ category: "bottle" })).toEqual(["bottle"]);
    expect(ids({ category: "other" })).toEqual(["mystery"]);
  });

  it("uses the purchase year, else the year added", () => {
    expect(productYear(products[0])).toBe("2024");
    expect(ids({ when: "2024" })).toEqual(["crib"]);
    expect(ids({ when: "2026" })).toEqual(["bottle", "seat", "mystery"]);
  });

  it("filters by replacement timeframe, counting overdue items as due like Alerts does", () => {
    expect(ids({ when: "overdue" })).toEqual(["seat"]);
    expect(ids({ when: "30" })).toEqual(["bottle", "seat"]);
  });

  it("combines category and date", () => {
    expect(ids({ category: "bottle", when: "30" })).toEqual(["bottle"]);
    expect(ids({ category: "crib", when: "30" })).toEqual([]);
  });

  it("searches name, brand and category, in any order and case", () => {
    expect(ids({ q: "sample" })).toEqual(["bottle"]);
    expect(ids({ q: "BOTTLE  colic" })).toEqual(["bottle"]);
    expect(ids({ q: "bottle crib" })).toEqual([]);
    expect(ids({ q: "colic", category: "crib" })).toEqual([]);
    expect(activeProductFilters(products, { q: "   " })).toEqual({});
  });

  it("puts recalled first, then the longest overdue, and keeps the rest in order", () => {
    const list = [
      ...products,
      make({ id: "older", replace_at: "2026-01-01" }),
      make({ id: "recalled", recalled: true }),
    ];
    expect(sortByUrgency(list, now).map((p) => p.id)).toEqual([
      "recalled",
      "older",
      "seat",
      "crib",
      "bottle",
      "mystery",
    ]);
  });

  it("offers only categories and years that are in use", () => {
    const { categories, years } = productFilterOptions(products);
    expect(categories.map((c) => c.value)).toEqual(["bottle", "car_seat", "crib", "other"]);
    expect(years).toEqual(["2026", "2024"]);
  });

  it("ignores a choice that no longer applies", () => {
    expect(activeProductFilters(products, { category: "stroller", when: "2019" })).toEqual({});
    expect(activeProductFilters(products, { category: "crib", when: "1year" })).toEqual({
      category: "crib",
      when: "1year",
    });
  });

  it("reads filters from the address", () => {
    expect(parseProductFilters({ category: "crib", when: 2026 })).toEqual({
      category: "crib",
      when: "2026",
    });
    expect(parseProductFilters({ category: 4, when: "" })).toEqual({});
  });
});
