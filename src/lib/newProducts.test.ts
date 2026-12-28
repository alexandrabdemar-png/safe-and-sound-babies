import { describe, expect, it } from "vitest";
import { acceptProducts, isSameProduct, normalizeUrl, type FoundProduct } from "./newProducts";

const page = "https://www.brand.com/news/ready2jet?utm=x";
const opts = {
  pagesSeen: new Set([normalizeUrl(page)!]),
  categories: new Set(["stroller", "toys"]),
  from: "2026-11-28",
  to: "2026-12-28",
};
const found = (p: Partial<FoundProduct> = {}): FoundProduct => ({
  name: "Ready2Jet 360° Compact Stroller",
  brand: "Graco",
  category: "stroller",
  launch_date: "2026-12-08",
  source_url: page,
  ...p,
});

describe("newly launched products", () => {
  it("adds a product with a real source and puts the brand in its name", () => {
    expect(acceptProducts([found()], opts).map((p) => p.name)).toEqual(["Graco Ready2Jet 360° Compact Stroller"]);
  });
  it("rejects a source page the search never returned", () => {
    expect(acceptProducts([found({ source_url: "https://made-up.com/x" })], opts)).toEqual([]);
  });
  it("rejects launches outside the window and unclear dates", () => {
    expect(acceptProducts([found({ launch_date: "2026-10-01" }), found({ launch_date: "December" })], opts)).toEqual([]);
  });
  it("lists the same product once, but keeps a sibling model", () => {
    const g = (name: string) => ({ name, brand: "Nuna" });
    expect(isSameProduct(g("Nuna Pipa"), g("Pipa Infant Car Seat"))).toBe(true);
    expect(isSameProduct(g("Pipa"), g("Pipa RX"))).toBe(false);
    expect(isSameProduct(g("Pipa"), { name: "Pipa", brand: "Graco" })).toBe(false);
  });
});
