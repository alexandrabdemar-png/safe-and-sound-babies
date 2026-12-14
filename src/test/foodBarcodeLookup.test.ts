import { describe, expect, it } from "vitest";
import { barcodeVariants, pickFoodLookup, type SavedBarcode } from "@/lib/barcodeLookup";

const saved: SavedBarcode = {
  barcode: "015000123456",
  name: "Organic Puffs",
  brand: "Happy Baby",
  category: "snack",
  image_url: null,
};

describe("food scanner uses the saved barcode list", () => {
  it("looks a barcode up under both its 12- and 13-digit forms", () => {
    expect(barcodeVariants("0015000123456").sort()).toEqual(["0015000123456", "015000123456"]);
    expect(barcodeVariants("015000123456").sort()).toEqual(["0015000123456", "015000123456"]);
  });

  it("answers from the saved list when the public databases find nothing", () => {
    expect(pickFoodLookup(saved, null)).toEqual({
      source: "catalog",
      product_name: "Organic Puffs",
      brands: "Happy Baby",
      categories: "snack",
    });
  });

  it("keeps the food database's ingredient list when both know the barcode", () => {
    const result = pickFoodLookup(saved, {
      source: "openfoodfacts",
      product_name: "Puffs",
      ingredients_text: "rice flour, apple",
    });
    expect(result?.source).toBe("openfoodfacts");
    expect(result?.ingredients_text).toBe("rice flour, apple");
    expect(result?.brands).toBe("Happy Baby");
  });

  it("prefers the saved list over a general product database", () => {
    const result = pickFoodLookup(saved, { source: "upcitemdb", product_name: "Something else" });
    expect(result?.product_name).toBe("Organic Puffs");
  });

  it("ignores a saved entry with no name or brand", () => {
    expect(pickFoodLookup({ ...saved, name: null, brand: " " }, null)).toBeNull();
  });
});
