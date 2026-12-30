import { describe, expect, it } from "vitest";
import { productMatchesRecall } from "./recallMatch.ts";

describe("notices that open with the product instead of the company", () => {
  const tiles = { name: "Magnetic building tiles", brand: "PicassoTiles", category: "Toys" };

  it("does not flag another company's magnetic toys", () => {
    for (const title of [
      "Magnetic Chess Games Recalled Due to Risk of Serious Injury or Death from Magnet Ingestion; Violate Mandatory Standard for Toys; Sold on Amazon by Yiruikeji2024",
      "Magnetic Fidget Sliders Recalled Due to Risk of Serious Injury or Death from Magnet Ingestion; Violate Mandatory Standard for Toys: Sold on Amazon by BUSOHA",
    ]) {
      expect(productMatchesRecall(tiles, title)).toBe(false);
      expect(productMatchesRecall({ ...tiles, brand: null }, title)).toBe(false);
    }
  });

  it("still flags the saved brand when the notice names it", () => {
    expect(productMatchesRecall(tiles, "PicassoTiles Magnetic Toys Recalled Due to Magnet Ingestion Hazard")).toBe(true);
    expect(
      productMatchesRecall({ name: "Graco crib oak", brand: null, category: "Crib" }, "Graco Cribs Recalled Due to Entrapment Hazard"),
    ).toBe(true);
  });
});
