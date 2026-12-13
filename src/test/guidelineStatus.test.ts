import { describe, expect, it } from "vitest";
import { guidelineCaption, isProRequiredSkip } from "@/lib/guidelineStatus";

describe("guidelines for Free accounts", () => {
  it("recognises the server's pro_required skip", () => {
    expect(isProRequiredSkip({ skipped: true, reason: "pro_required" })).toBe(true);
    expect(isProRequiredSkip({ guideline: {}, predicted_replacement_date: null })).toBe(false);
  });

  it("never shows Fetching to a Free account, even mid-request", () => {
    const c = guidelineCaption({ inFlight: true, isPro: false, subscriptionLoading: false, recallReady: true });
    expect(c.kind).toBe("upgrade");
    expect(c.text).toBe("Recall monitoring active · Upgrade to Pro for AI safety guidelines");
  });

  it("shows Fetching to Pro only while a request is in flight", () => {
    expect(guidelineCaption({ inFlight: true, isPro: true, subscriptionLoading: false, recallReady: true }).kind).toBe("fetching");
    expect(guidelineCaption({ inFlight: false, isPro: true, subscriptionLoading: false, recallReady: true })).toEqual({
      kind: "baseline",
      text: "Recall monitoring active",
    });
  });

  it("does not claim recall monitoring without a brand or barcode", () => {
    const c = guidelineCaption({ inFlight: false, isPro: false, subscriptionLoading: false, recallReady: false });
    expect(c.text).not.toContain("Recall monitoring active");
  });
});
