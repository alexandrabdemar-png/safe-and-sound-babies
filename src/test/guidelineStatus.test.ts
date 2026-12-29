import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guidelineCaption } from "@/lib/guidelineStatus";
import { FREE_FEATURES, PRO_FEATURES, PRO_SUMMARY } from "@/lib/proFeatures";

describe("AI product guidelines are free", () => {
  it("shows Fetching only while a request is in flight, and never an upgrade line", () => {
    expect(guidelineCaption({ inFlight: true, recallReady: true }).kind).toBe("fetching");
    expect(guidelineCaption({ inFlight: false, recallReady: true })).toEqual({
      kind: "baseline",
      text: "Recall monitoring active",
    });
  });

  it("does not claim recall monitoring without a brand or barcode", () => {
    expect(guidelineCaption({ inFlight: false, recallReady: false }).text).not.toContain("Recall monitoring active");
  });

  it("the server lookup has no Pro check", () => {
    const source = readFileSync("src/lib/guidelines.functions.ts", "utf8");
    expect(source).not.toMatch(/hasProSubscription|pro_required/);
  });

  it("is listed under Free and nowhere under Pro", () => {
    expect(FREE_FEATURES.join(" ")).toMatch(/AI safety and replacement guidance/);
    expect(`${PRO_FEATURES.join(" ")} ${PRO_SUMMARY}`).not.toMatch(/AI|guidance/);
  });
});
