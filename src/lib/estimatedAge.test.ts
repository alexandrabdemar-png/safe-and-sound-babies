import { describe, expect, it } from "vitest";
import {
  describeAgeWindow,
  estimateAgeWindow,
  estimateFromMilestones,
  estimateFromProducts,
} from "@/lib/estimatedAge";
import { selectPersonalizedTip } from "@/lib/personalizedTip";
import { dailyTipPool } from "@/lib/safetyTips";
import { tipAction } from "@/lib/tipActions";

const NOW = new Date("2026-12-20T12:00:00Z");
const monthsAgo = (m: number) => new Date(NOW.getTime() - m * 30.44 * 86400000).toISOString();

describe("estimateFromMilestones", () => {
  it("uses the milestone's typical window, shifted by time since it was logged", () => {
    const w = estimateFromMilestones([{ key: "crawling", loggedAt: monthsAgo(3) }], NOW);
    expect(w).toEqual({ min: 9, max: 14, basis: "milestones" });
  });

  it("narrows to where several milestones agree", () => {
    const w = estimateFromMilestones(
      [
        { key: "sitting", loggedAt: NOW.toISOString() },
        { key: "first_food", loggedAt: NOW.toISOString() },
      ],
      NOW,
    );
    expect(w).toEqual({ min: 5, max: 8, basis: "milestones" });
  });

  it("trusts the most advanced milestone when they disagree", () => {
    const w = estimateFromMilestones(
      [
        { key: "rolling", loggedAt: NOW.toISOString() },
        { key: "first_steps", loggedAt: NOW.toISOString() },
      ],
      NOW,
    );
    expect(w).toEqual({ min: 9, max: 18, basis: "milestones" });
  });
});

describe("estimateFromProducts", () => {
  it("ignores gear that fits from birth with no upper limit", () => {
    expect(estimateFromProducts([{ category: "car_seat" }, { category: "Crib" }], NOW)).toBeNull();
  });

  it("reads an age range from age-specific gear", () => {
    const w = estimateFromProducts(
      [{ category: "high_chair", created_at: NOW.toISOString() }],
      NOW,
    );
    expect(w).toEqual({ min: 3, max: 24, basis: "products" });
  });

  it("ages the guess by how long ago the product was bought", () => {
    const w = estimateFromProducts([{ category: "bassinet", purchased_at: monthsAgo(6) }], NOW);
    expect(w).toEqual({ min: 3, max: 12, basis: "products" });
  });
});

describe("estimateAgeWindow", () => {
  it("prefers milestones over products", () => {
    const w = estimateAgeWindow({
      milestones: [{ key: "first_steps", loggedAt: NOW.toISOString() }],
      products: [{ category: "bassinet", created_at: NOW.toISOString() }],
      now: NOW,
    });
    expect(w?.basis).toBe("milestones");
  });

  it("falls back to products when no milestones are logged", () => {
    const w = estimateAgeWindow({
      milestones: [],
      products: [{ category: "walker", created_at: NOW.toISOString() }],
      now: NOW,
    });
    expect(w).toEqual({ min: 5, max: 24, basis: "products" });
  });

  it("returns null with nothing to go on", () => {
    expect(estimateAgeWindow({ milestones: [], products: [], now: NOW })).toBeNull();
  });
});

describe("describeAgeWindow", () => {
  it("reads naturally", () => {
    expect(describeAgeWindow({ min: 6, max: 12, basis: "products" })).toBe("about 6–12 months");
    expect(describeAgeWindow({ min: 24, max: 36, basis: "products" })).toBe("about 2–3 years");
    expect(describeAgeWindow({ min: 10, max: 36, basis: "products" })).toBe("about 10–36 months");
  });
});

describe("age-aware tip pool", () => {
  it("keeps only tips whose age range overlaps the guess", () => {
    const pool = dailyTipPool({ min: 9, max: 14 }, null, null, null, 6);
    expect(pool.length).toBeGreaterThan(0);
    for (const t of pool) {
      expect(t.minMonths <= 14 && t.maxMonths >= 9).toBe(true);
    }
  });

  it("explains an age-based pick on general-rotation days", () => {
    const pick = selectPersonalizedTip({
      products: [],
      milestones: new Set(),
      dayIndex: 1,
      month: 6,
      ageWindow: { min: 9, max: 14, basis: "milestones" },
    });
    if (pick.tip.maxMonths - pick.tip.minMonths <= 48) {
      expect(pick.reason).toBe(
        "Picked for little ones about 9–14 months, going by the milestones you've logged.",
      );
    } else {
      expect(pick.reason).toBeNull();
    }
  });
});

describe("tipAction", () => {
  it("sends recall tips to Recall Radar", () => {
    expect(tipAction({ id: "recall-x", text: "Did you know? …" }, [])?.to).toBe("/recall-radar");
  });

  it("opens the family's own product when the tip is about it", () => {
    const action = tipAction(
      { id: "t", text: "Check the car seat harness is snug at the collarbone." },
      [{ id: "p1", category: "Car seat" }],
    );
    expect(action).toEqual({
      label: "Check my car seat",
      to: "/products/$id",
      params: { id: "p1" },
    });
  });

  it("offers the scanner for gear they haven't added", () => {
    const action = tipAction({ id: "t", text: "Check the car seat harness is snug." }, []);
    expect(action?.to).toBe("/products/scan");
  });

  it("points babyproofing tips at the checklist", () => {
    const action = tipAction({ id: "t", text: "Add outlet covers in every room." }, []);
    expect(action?.to).toBe("/checklists");
  });
});
