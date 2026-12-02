import { describe, it, expect } from "vitest";
import {
  buildFeedbackContext,
  describePlatform,
  describeScreen,
  FEEDBACK_CATEGORIES,
} from "./feedback";
import { FEEDBACK_CATEGORIES as SERVER_CATEGORIES } from "../../supabase/functions/_shared/feedback";

const IPHONE_APP_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 PeaceOfMineApp";
const IPHONE_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

describe("feedback categories", () => {
  it("match what the edge function accepts", () => {
    expect(FEEDBACK_CATEGORIES.map((c) => c.id)).toEqual([...SERVER_CATEGORIES]);
  });
});

describe("describePlatform", () => {
  it("names the iPhone app with its iOS version", () => {
    expect(describePlatform(IPHONE_APP_UA, true)).toBe("iPhone app (iOS 18.1)");
  });
  it("tells mobile Safari apart from the app", () => {
    expect(describePlatform(IPHONE_SAFARI_UA, false)).toBe("iPhone web (iOS 17.5)");
  });
  it("recognises the iPad app's desktop-style user agent", () => {
    expect(
      describePlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
        true,
      ),
    ).toBe("iPad app");
  });
  it("falls back to web browser", () => {
    expect(describePlatform("Mozilla/5.0 (Windows NT 10.0) Chrome/131", false)).toBe("Web browser");
  });
});

describe("buildFeedbackContext", () => {
  it("collects the details shown in the sheet", () => {
    const ctx = buildFeedbackContext(
      {
        userAgent: IPHONE_APP_UA,
        language: "en-US",
        onLine: true,
        screenWidth: 393,
        screenHeight: 852,
        devicePixelRatio: 3,
        timeZone: "America/New_York",
        isNative: true,
      },
      { screen: "Home (/home)", plan: "Pro" },
    );
    expect(ctx).toEqual({
      platform: "iPhone app (iOS 18.1)",
      screen: "Home (/home)",
      userAgent: IPHONE_APP_UA,
      display: "393×852 @3x",
      language: "en-US",
      timeZone: "America/New_York",
      online: "yes",
      plan: "Pro",
    });
  });
});

describe("describeScreen", () => {
  it("gives friendly names with the path", () => {
    expect(describeScreen("/recall-radar")).toBe("Recall Radar (/recall-radar)");
    expect(describeScreen("/profile/support")).toBe("Profile (/profile/support)");
    expect(describeScreen("/")).toBe("Home (/)");
  });
});
