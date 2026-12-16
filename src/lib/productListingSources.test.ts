import { describe, it, expect } from "vitest";
import {
  combineListings,
  firstBrand,
  parseOpenFacts,
  parseOpenFoodFactsSearch,
  parseUpcItemDb,
} from "./productListingSources";

const hit = (barcode: string | null, name: string, brand: string | null, source = "upcitemdb") => ({
  barcode,
  name,
  brand,
  category: null,
  imageUrl: null,
  source,
});

describe("outside product database answers", () => {
  it("reads a UPCitemdb listing that only carries an EAN", () => {
    const [r] = parseUpcItemDb({
      items: [{ ean: "4063846467082", title: "Cybex Callisto G 360 Rotating All in One", brand: "Cybex", images: ["http://x/a.jpg"] }],
    });
    expect(r).toMatchObject({ barcode: "4063846467082", brand: "Cybex", imageUrl: null });
  });

  it("cleans Open Facts brands and skips unnamed products", () => {
    expect(firstBrand(["xx:Happybaby"])).toBe("Happybaby");
    expect(firstBrand("Aquaphor, Eucerin")).toBe("Aquaphor");
    expect(parseOpenFacts({ products: [{ code: "1" }, { code: "2", product_name: "Baby Wash", brands: "Aquaphor" }] }, "openbeautyfacts")).toEqual([
      { barcode: "2", name: "Baby Wash", brand: "Aquaphor", category: null, imageUrl: null, source: "openbeautyfacts" },
    ]);
    expect(parseOpenFoodFactsSearch({ hits: [{ code: "9", product_name: "Puffs", brands: ["xx:Happybaby"] }] })[0]?.brand).toBe("Happybaby");
  });

  it("survives a source that is down or answers with something unexpected", () => {
    expect(parseUpcItemDb(null)).toEqual([]);
    expect(parseOpenFacts({ products: "nope" }, "x")).toEqual([]);
  });
});

describe("combineListings", () => {
  it("lists the same barcode once even when sources disagree on leading zeros", () => {
    const out = combineListings("aquaphor", [
      [hit("072140021092", "Aquaphor Baby Wash", "Aquaphor")],
      [hit("0072140021092", "Aquaphor Baby Wash & Shampoo", "Aquaphor", "openbeautyfacts")],
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.source).toBe("upcitemdb");
  });

  it("drops listings that do not contain what was typed and puts full matches first", () => {
    const out = combineListings("cybex callisto 360", [
      [hit("1", "Graco Extend2Fit", "Graco"), hit("2", "Cybex Sirona S", "Cybex")],
      [hit("3", "Cybex Callisto G 360 Rotating", "Cybex")],
    ]);
    expect(out.map((r) => r.barcode)).toEqual(["3"]);
    expect(combineListings("graco", [[hit("1", "Graco Extend2Fit", "Graco"), hit("2", "Cybex Sirona S", "Cybex")]]).map((r) => r.barcode)).toEqual(["1"]);
  });
});
