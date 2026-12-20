import { describe, expect, it } from "vitest";
import { MAX_TEXT_SCALE, textScaleFor } from "./dynamicType";

describe("textScaleFor", () => {
  it("keeps the default iPhone text size at 1×", () => {
    expect(textScaleFor(17)).toBe(1);
  });
  it("grows with a larger text setting", () => {
    expect(textScaleFor(21)).toBeCloseTo(21 / 17);
  });
  it("caps the largest accessibility sizes so layouts keep room", () => {
    expect(textScaleFor(53)).toBe(MAX_TEXT_SCALE);
  });
  it("never shrinks text below the default", () => {
    expect(textScaleFor(14)).toBe(1);
  });
  it("stays at 1× when the size cannot be measured", () => {
    expect(textScaleFor(null)).toBe(1);
    expect(textScaleFor(Number.NaN)).toBe(1);
  });
});
