import { describe, expect, it } from "vitest";
import { canMarkReplaced, nextReplacementDate } from "./markReplaced";

const now = new Date("2026-12-22T17:00:00Z");
const overdue = {
  category: "Pacifier",
  recalled: false,
  replace_at: null,
  predicted_replacement_date: "2020-01-01",
};

describe("canMarkReplaced", () => {
  it("is offered on overdue gear only", () => {
    expect(canMarkReplaced(overdue)).toBe(true);
    expect(canMarkReplaced({ ...overdue, predicted_replacement_date: "2999-01-01" })).toBe(false);
    expect(canMarkReplaced({ ...overdue, predicted_replacement_date: null })).toBe(false);
  });

  it("is never offered on a recalled product", () => {
    expect(canMarkReplaced({ ...overdue, recalled: true })).toBe(false);
  });

  it("is never offered where the date is printed on the item", () => {
    for (const category of ["Car seat", "Formula", "Baby Food", "Breast Milk", "vitamins"]) {
      expect(canMarkReplaced({ ...overdue, category })).toBe(false);
    }
  });
});

describe("nextReplacementDate", () => {
  it("uses the saved replacement interval", () => {
    expect(
      nextReplacementDate({ start: "2026-01-01", due: "2026-02-01", intervalMonths: 2 }, now),
    ).toBe("2027-02-22");
  });

  it("falls back to the time the last one was given", () => {
    expect(
      nextReplacementDate({ start: "2026-10-01", due: "2026-10-31", intervalMonths: null }, now),
    ).toBe("2027-01-21");
  });

  it("gives no date rather than a wrong one", () => {
    expect(
      nextReplacementDate({ start: null, due: "2026-10-31", intervalMonths: null }, now),
    ).toBeNull();
    expect(
      nextReplacementDate({ start: "2026-11-01", due: "2026-10-31", intervalMonths: null }, now),
    ).toBeNull();
  });
});
