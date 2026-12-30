import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FREE_FEATURES, PRO_FEATURES, PRO_SUMMARY } from "@/lib/proFeatures";

describe("milestone safety guidance is free", () => {
  it("neither the milestone screen nor its save function checks for Pro", () => {
    for (const file of ["src/routes/_authenticated/moments_.new.tsx", "src/lib/moments.functions.ts"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/useProGate|useSubscription|isPro|hasProSubscription|\/pricing/);
    }
  });

  it("shows every step, not a shortened list", () => {
    const source = readFileSync("src/routes/_authenticated/moments_.new.tsx", "utf8");
    expect(source).toContain("safetyTip.tips.map(");
    expect(source).not.toContain("tips.slice(");
  });

  it("is listed under Free and nowhere under Pro", () => {
    expect(FREE_FEATURES.join(" ")).toMatch(/full safety checklist/);
    expect(`${PRO_FEATURES.join(" ")} ${PRO_SUMMARY}`).not.toMatch(/milestone|safety/i);
  });
});
