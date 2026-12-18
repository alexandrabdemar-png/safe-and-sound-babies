import { describe, expect, it } from "vitest";
import { toyIllustration } from "./toyIllustrations";

describe("toyIllustration", () => {
  it.each([
    ["Baby rattle", "rattle"],
    ["Teddy bear", "teddy"],
    ["Stacking rings", "rings"],
    ["SHEIN magnetic sensory balls", "ball"],
    ["Wooden toy car", "car"],
    ["Rubber bath duck", "duck"],
    ["Wooden shape sorter", "sorter"],
    ["Baby board book", "book"],
    ["Big Head Racing Car", "racingcar"],
    ["LEGO DUPLO Building Blocks", "blocks"],
    ["Mega Bloks Big Building Bag", "blocks"],
    ["Magna-Tiles Clear Colors 32-Piece Set", "magnetiles"],
    ["Stacking cups", "cups"],
    ["Wooden xylophone with mallet", "xylophone"],
    ["Elephant peg puzzle", "puzzle"],
    ["Cloth rag doll", "doll"],
    ["Wooden toy train", "train"],
    ["Toy drum with drumsticks", "drum"],
    ["Diamond kite", "kite"],
    ["Bathtub sailboat", "boat"],
    ["Mushie Stacking Boats", "boat"],
    ["Wooden rocking horse", "rockinghorse"],
  ])("shows the %s illustration", (name, key) => {
    expect(toyIllustration(name)).toContain(`toy-${key}.png`);
  });

  it("keeps the category illustration for an unknown toy", () => {
    expect(toyIllustration("Activity gym", "/blocks.png")).toBe("/blocks.png");
    expect(toyIllustration("Footballer figure", "/blocks.png")).toBe("/blocks.png");
    expect(toyIllustration("Activity gym")).toBeUndefined();
  });
});
