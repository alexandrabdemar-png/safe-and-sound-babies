import { describe, it, expect } from "vitest";
import {
  MILESTONE_MIN_MONTHS,
  MILESTONE_TOPICS,
  isOutgrown,
  PRODUCT_TOPICS,
  relevantTips,
  selectPersonalizedTip,
} from "./personalizedTip";
import { SAFETY_TIPS, selectDailyTip } from "./safetyTips";
import type { MilestoneKey } from "./milestoneKeys";

const none = new Set<MilestoneKey>();
const JAN = 1;

describe("selectPersonalizedTip", () => {
  it("uses the general tip when nothing the family saved matches", () => {
    for (let day = 0; day < 30; day++) {
      const got = selectPersonalizedTip({
        products: [{ category: "diaper" }, { category: null }],
        milestones: none,
        dayIndex: day,
        month: JAN,
      });
      expect(got.reason).toBeNull();
      expect(got.tip.id).toBe(selectDailyTip(null, day, undefined, undefined, undefined, JAN).id);
    }
  });

  it("shows car seat guidance to a family with a car seat, with a sourced tip", () => {
    const got = selectPersonalizedTip({
      products: [{ category: "car_seat" }],
      milestones: none,
      dayIndex: 0,
      month: JAN,
    });
    expect(got.reason).toBe("Chosen because you added a car seat.");
    expect(got.tip.text).toMatch(/car seat|harness|chest clip|facing|LATCH|back seat/i);
    expect(got.tip.source).toBeDefined();
  });

  it("matches the saved label as well as the category key", () => {
    const got = selectPersonalizedTip({
      products: [{ category: "Car seat" }],
      milestones: none,
      dayIndex: 0,
      month: JAN,
    });
    expect(got.reason).toBe("Chosen because you added a car seat.");
  });

  it("uses logged milestones too", () => {
    const got = selectPersonalizedTip({
      products: [],
      milestones: new Set<MilestoneKey>(["crawling"]),
      dayIndex: 0,
      month: JAN,
    });
    expect(got.reason).toBe("Chosen because you logged crawling.");
  });

  it("does not repeat a matching tip until every matching tip has been shown", () => {
    const products = [{ category: "car_seat" }, { category: "toys" }];
    const total = relevantTips(
      SAFETY_TIPS.filter((t) => !t.months || t.months.includes(JAN)),
      products,
      none,
    ).length;
    expect(total).toBeGreaterThan(5);
    const shown: string[] = [];
    for (let day = 0; day < total * 2; day += 2) {
      shown.push(selectPersonalizedTip({ products, milestones: none, dayIndex: day, month: JAN }).tip.id);
    }
    expect(new Set(shown).size).toBe(total);
  });

  it("keeps general tips in the mix and never repeats a matching tip there", () => {
    const products = [{ category: "car_seat" }];
    const own = new Set(
      relevantTips(SAFETY_TIPS, products, none).map((r) => r.tip.id),
    );
    for (let day = 1; day < 60; day += 2) {
      const got = selectPersonalizedTip({ products, milestones: none, dayIndex: day, month: JAN });
      expect(got.reason).toBeNull();
      expect(own.has(got.tip.id)).toBe(false);
    }
  });

  it("puts the most recently added product first", () => {
    const got = selectPersonalizedTip({
      products: [
        { category: "car_seat", created_at: "2026-01-01T00:00:00Z" },
        { category: "stroller", created_at: "2026-06-01T00:00:00Z" },
      ],
      milestones: none,
      dayIndex: 0,
      month: JAN,
    });
    expect(got.reason).toBe("Chosen because you added a stroller.");
  });

  it("never claims a product is safe, checked or recall-free", () => {
    const all = relevantTips(
      SAFETY_TIPS,
      PRODUCT_TOPICS.map((t, i) => ({ category: t.because.replace(/^added (an? )?/, ""), created_at: String(i) })),
      new Set(Object.keys(MILESTONE_TOPICS) as MilestoneKey[]),
    );
    for (const { tip, reason } of all) {
      expect(`${tip.text} ${reason}`).not.toMatch(/recall-free|no recalls|is safe to use|recall-checked|guarantee/i);
    }
  });
});

describe("topics", () => {
  const sourced = SAFETY_TIPS.filter((t) => t.source);
  it.each(PRODUCT_TOPICS.map((t) => [t.because, t] as const))(
    "'%s' has sourced guidance",
    (_name, topic) => {
      expect(sourced.some((t) => topic.tips.test(t.text))).toBe(true);
    },
  );
  it.each(Object.entries(MILESTONE_TOPICS))("'%s' has sourced guidance", (_key, topic) => {
    expect(sourced.some((t) => topic.tips.test(t.text))).toBe(true);
  });
});

describe("outgrown tips", () => {
  const SWADDLE = /stop swaddling/i;
  const walking = new Set<MilestoneKey>(["first_steps"]);

  it("never shows the swaddling tip once first steps are logged", () => {
    for (let day = 0; day < 400; day++) {
      for (const month of [1, 6, 12]) {
        const got = selectPersonalizedTip({ products: [], milestones: walking, dayIndex: day, month });
        expect(got.tip.text).not.toMatch(SWADDLE);
        expect(got.tip.maxMonths).toBeGreaterThanOrEqual(MILESTONE_MIN_MONTHS.first_steps);
      }
    }
  });

  it("drops swaddling once rolling is logged, even from the rolling list or a sleep sack", () => {
    const rolling = new Set<MilestoneKey>(["rolling"]);
    for (let day = 0; day < 400; day++) {
      const got = selectPersonalizedTip({
        products: [{ category: "sleep_sack" }],
        milestones: rolling,
        dayIndex: day,
        month: JAN,
      });
      expect(got.tip.text).not.toMatch(SWADDLE);
    }
  });

  it("keeps newborn tips for families who haven't logged milestones", () => {
    const swaddle = SAFETY_TIPS.find((t) => SWADDLE.test(t.text))!;
    expect(isOutgrown(swaddle, none)).toBe(false);
  });
});
