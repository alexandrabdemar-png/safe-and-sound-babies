import { describe, expect, it } from "vitest";
import { isFoodCategory, isLikelyNonFoodProduct } from "@/lib/recallCheck";

describe("FDA food-recall guard", () => {
  it("treats markers and crayons as toys, not food", () => {
    expect(isLikelyNonFoodProduct("Crayola washable markers")).toBe(true);
    expect(isLikelyNonFoodProduct("crayons")).toBe(true);
  });

  it("uses the picked category to decide whether FDA food data applies", () => {
    expect(isFoodCategory("toys")).toBe(false);
    expect(isFoodCategory("Arts & Crafts")).toBe(false);
    expect(isFoodCategory("other")).toBe(false);
    expect(isFoodCategory("baby_food")).toBe(true);
    expect(isFoodCategory("formula")).toBe(true);
    expect(isFoodCategory("Snacks")).toBe(true);
  });
});
