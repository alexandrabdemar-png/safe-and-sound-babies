import { describe, expect, it } from "vitest";
import { toyIllustration } from "./toyIllustrations";
import { productIllustration } from "./foodIllustrations";

describe("toy illustrations", () => {
  it.each([
    ["Baby rattle", "rattle"], ["Teddy bear", "teddy"],
    ["Stacking rings", "rings"], ["SHEIN magnetic sensory balls", "ball"],
    ["Wooden toy car", "car"], ["Rubber bath duck", "duck"],
    ["Wooden shape sorter", "sorter"], ["Baby board book", "book"],
  ])("shows matching artwork for %s", (name, icon) => {
    expect(toyIllustration(name)).toContain(`/toy-${icon}.png`);
  });
  it("keeps the category illustration for an unknown toy", () => {
    expect(toyIllustration("Activity gym", "/blocks.png")).toBe("/blocks.png");
    expect(toyIllustration("Footballer figure", "/blocks.png")).toBe("/blocks.png");
  });
  it("applies only to toys and bath products, not unrelated gear", () => {
    expect(productIllustration("Baby rattle", "toys", "/blocks.png")).toContain("/toy-rattle.png");
    expect(productIllustration("Rubber duck", "bath", "/bath.png")).toContain("/toy-duck.png");
    expect(productIllustration("Teddy bear car seat", "car_seat", "/seat.png")).toBe("/seat.png");
  });
});
