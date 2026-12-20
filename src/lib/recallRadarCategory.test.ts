import { describe, expect, it } from "vitest";
import { groupRecallsByCategory, recallCategory } from "./recallRadarCategory";
import type { RadarRecall } from "./recallRadarMerge";

function recall(overrides: Partial<RadarRecall>): RadarRecall {
  return {
    id: overrides.title ?? "x",
    source: "cpsc",
    title: "Recall notice",
    description: "",
    dateLabel: null,
    sortDate: 0,
    url: "",
    official: true,
    lotPattern: null,
    ...overrides,
  };
}

describe("recallCategory", () => {
  it("files food-agency notices under food", () => {
    expect(recallCategory(recall({ source: "fda", title: "Great Value Organic Blueberries" }))).toBe(
      "Food & formula",
    );
  });

  it("files toys, clothes, car seats and gear by what the notice says", () => {
    expect(recallCategory(recall({ title: "Baby Rattle and Teether Toy Set recalled" }))).toBe("Toys & games");
    expect(recallCategory(recall({ title: "NEXT STAR — Children's hoodie" }))).toBe("Clothing & shoes");
    expect(recallCategory(recall({ title: "Diono child car seat recall" }))).toBe("Car seats & strollers");
    expect(recallCategory(recall({ title: "Harppa Expands Recall of Convertible High Chairs" }))).toBe(
      "Baby gear & nursery",
    );
  });

  it("trusts the agency's category over the title", () => {
    expect(recallCategory(recall({ title: "Car Seats — Schwimmsitz", category: "Toys" }))).toBe("Toys & games");
  });

  it("treats a toy pram as a toy, not a stroller", () => {
    expect(recallCategory(recall({ title: "LOVELY BABY BARROW — Toy pram" }))).toBe("Toys & games");
  });

  it("falls back to Other", () => {
    expect(recallCategory(recall({ title: "HALO Power Banks" }))).toBe("Other");
  });
});

describe("groupRecallsByCategory", () => {
  it("lists categories A–Z with Other last, and recalls newest first inside each", () => {
    const groups = groupRecallsByCategory([
      recall({ title: "Power bank" }),
      recall({ title: "Alpha toy", sortDate: 1_000 }),
      recall({ title: "Apple puffs", source: "fda" }),
      recall({ title: "Zebra toy", sortDate: 2_000 }),
      recall({ title: "Kids jacket" }),
    ]);
    expect(groups.map((g) => g.category)).toEqual([
      "Clothing & shoes",
      "Food & formula",
      "Toys & games",
      "Other",
    ]);
    expect(groups[2]?.recalls.map((r) => r.title)).toEqual(["Zebra toy", "Alpha toy"]);
  });
});
