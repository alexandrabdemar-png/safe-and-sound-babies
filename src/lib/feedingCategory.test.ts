import { describe, expect, it } from "vitest";
import { feedingGearKind } from "./feedingCategory";
import { correctFeedingGear, guessListingCategory, listingsToSearchResults } from "./searchProducts.functions";
import { guessCategoryFromText } from "./productCategories";

const result = (name: string, category: string, days: number) => ({
  name, brand: "", category, model: "", safe_use_duration_days: days, safe_use_notes: "x", age_range: "", cpsc_product_type: "x",
});

describe("feeding gear is never milk or formula", () => {
  it("regression: a glass bottle filed under breast milk by a listing gets a bottle's window, not 4 days", () => {
    const [r] = listingsToSearchResults([{ name: "Dr browns glass bottle", brand: null, category: "Breast milk" }]);
    expect(r).toMatchObject({ category: "bottle", safe_use_duration_days: 180 });
  });

  it("regression: the same mistake from the AI is corrected", () => {
    expect(correctFeedingGear(result("Dr. Brown's Options+ Glass Bottle 8 oz", "breast_milk", 4))).toMatchObject({
      category: "bottle", safe_use_duration_days: 180,
    });
    expect(correctFeedingGear(result("Lansinoh Breast Milk Storage Bags", "breast_milk", 4))).toMatchObject({
      category: "", safe_use_duration_days: 0,
    });
  });

  it("keeps the AI's answer when it is already right", () => {
    const ok = result("Philips Avent Natural Bottle", "bottle", 120);
    expect(correctFeedingGear(ok)).toBe(ok);
    const milk = result("Similac Ready to Feed Infant Formula, 2 fl oz bottles", "formula", 30);
    expect(correctFeedingGear(milk)).toBe(milk);
  });

  it.each([
    ["Breast milk storage bottle", "bottle"],
    ["Comotomo breast milk bottle", "bottle"],
    ["Dr. Brown's formula mixing pitcher", "not_food"],
    ["Medela breast milk storage bags", "not_food"],
    ["Bottle warmer", "not_food"],
    ["Breast milk", null],
    ["Enfamil NeuroPro Infant Formula", null],
    ["Similac Advance ready to feed bottles", null],
  ])("%s → %s", (name, kind) => {
    expect(feedingGearKind(name)).toBe(kind);
  });

  it("the product name beats the listing's category", () => {
    expect(guessListingCategory("Graco SnugRide car seat", "breast milk")).toBe("car_seat");
    expect(guessListingCategory("Item 123", "Baby Bottles")).toBe("bottle");
    expect(guessListingCategory("Breast milk", null)).toBe("breast_milk");
  });

  it("the manual Add form agrees", () => {
    expect(guessCategoryFromText("Comotomo breast milk bottle")).toBe("bottle");
    expect(guessCategoryFromText("Medela breast milk storage bags")).toBe("");
    expect(guessCategoryFromText("bottle warmer")).toBe("bottle");
    expect(guessCategoryFromText("infant formula")).toBe("formula");
    expect(guessCategoryFromText("breast milk")).toBe("breast_milk");
  });
});
