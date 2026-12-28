import { describe, expect, it } from "vitest";
import { foodIllustration, productIllustration } from "./foodIllustrations";
import pouch from "@/assets/refined-food-pouch.png.asset.json";
import puffs from "@/assets/refined-food-puffs.png.asset.json";
import banana from "@/assets/refined-food-banana.png.asset.json";
import jarAsset from "@/assets/refined-hd-babyfood.png.asset.json";


const jar = jarAsset.url;

describe("food illustrations", () => {
  it("uses packaging before the fruit flavor", () => {
    expect(foodIllustration("Banana apple pouch")).toBe(pouch.url);
    expect(foodIllustration("Strawberry yogurt melts")).toBe(puffs.url);
  });
  it("matches whole food names, not words inside another word", () => {
    expect(foodIllustration("Banana")).toBe(banana.url);
    expect(foodIllustration("Eggplant")).toBe(jar);
  });
  it("preserves the default for unknown foods", () => {
    expect(foodIllustration("Homemade dinner")).toBe(jar);
  });
  it.each([
    ["Apple puree pouch", "pouch"], ["Organic veggie puffs", "puffs"],
    ["Mini waffles", "crackers"], ["Infant oatmeal", "cereal"],
    ["Plain yogurt", "yogurt"], ["Banana", "banana"],
    ["Apple", "apple"], ["Blueberries", "berries"],
    ["Avocado", "avocado"], ["Carrots", "carrot"],
    ["Scrambled eggs", "egg"], ["Rotini pasta", "pasta"],
  ])("gives %s its matching illustration", (name, icon) => {
    expect(foodIllustration(name)).toContain(`/refined-food-${icon}.png`);
  });
  it("leaves gear and formula illustrations unchanged", () => {
    expect(productIllustration("Apple teether", "teether", "/teether.png")).toBe("/teether.png");
    expect(productIllustration("Infant formula", "formula", "/formula.png")).toBe("/formula.png");
    expect(productIllustration("Banana pouch", "baby_food", jar)).toBe(pouch.url);
  });
});