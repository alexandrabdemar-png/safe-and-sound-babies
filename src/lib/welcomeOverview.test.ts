import { describe, expect, it } from "vitest";
import { shouldShowWelcomeOverview } from "./welcomeOverview";

describe("first Home feature overview", () => {
  it("shows for a new user only after Home is ready", () => {
    expect(shouldShowWelcomeOverview(true, { intro_seen_at: null }, false)).toBe(true);
    expect(shouldShowWelcomeOverview(false, { intro_seen_at: null }, false)).toBe(false);
  });
  it("does not repeat for someone who has already seen it", () => {
    expect(shouldShowWelcomeOverview(true, { intro_seen_at: "2026-12-16T00:00:00Z" }, false)).toBe(false);
    expect(shouldShowWelcomeOverview(true, { intro_seen_at: null }, true)).toBe(false);
  });
  it("never blocks Home when the profile is unavailable", () => {
    expect(shouldShowWelcomeOverview(true, undefined, false)).toBe(false);
    expect(shouldShowWelcomeOverview(true, null, false)).toBe(false);
  });
});