import { describe, expect, it } from "vitest";
import { addLocalDays, localISODate } from "./localDate";

describe("localISODate", () => {
  it("uses the local calendar date, not UTC", () => {
    const d = new Date(2026, 11, 12, 21, 30); // 9:30pm local
    expect(localISODate(d)).toBe("2026-12-12");
  });
  it("adds days across month ends", () => {
    expect(addLocalDays("2026-12-30", 3)).toBe("2027-01-02");
  });
});
