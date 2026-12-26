import { describe, expect, it } from "vitest";
import { shouldNotifyRecall } from "./recallApplicability";

describe("product-specific recall confirmations", () => {
  it("does not notify again for a confirmed non-applicable notice", () => {
    expect(shouldNotifyRecall(true)).toBe(false);
  });
  it("still notifies for another or restored notice", () => {
    expect(shouldNotifyRecall(false)).toBe(true);
    expect(shouldNotifyRecall(undefined)).toBe(true);
  });
});