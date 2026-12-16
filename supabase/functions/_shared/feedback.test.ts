import { describe, it, expect, vi } from "vitest";
import {
  buildFeedbackEmail,
  isValidFeedbackType,
  MAX_SCREENSHOTS,
  parseScreenshots,
  resolveFeedbackCategory,
  sanitizeContext,
  sendFeedbackEmail,
} from "./feedback";

const PNG_1PX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("resolveFeedbackCategory", () => {
  it("accepts the current categories", () => {
    for (const c of ["bug", "safety_data", "idea", "other"]) {
      expect(resolveFeedbackCategory({ category: c })).toBe(c);
    }
  });

  it("maps legacy `type` strings from installed older builds — including the one that used to be rejected", () => {
    expect(resolveFeedbackCategory({ type: "Something isn't working" })).toBe("bug");
    expect(resolveFeedbackCategory({ type: "Bug report" })).toBe("bug");
    expect(resolveFeedbackCategory({ type: "Feature request" })).toBe("idea");
    expect(resolveFeedbackCategory({ type: "General feedback" })).toBe("other");
    expect(isValidFeedbackType("Something isn't working")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(resolveFeedbackCategory({ category: "Bug" })).toBeNull();
    expect(resolveFeedbackCategory({ type: "bug report" })).toBeNull();
    expect(resolveFeedbackCategory({ category: 3 })).toBeNull();
    expect(resolveFeedbackCategory({})).toBeNull();
    expect(isValidFeedbackType(undefined)).toBe(false);
  });
});

describe("sanitizeContext", () => {
  it("keeps only known fields, flattens newlines, and caps length", () => {
    const out = sanitizeContext({
      platform: "iPhone app (iOS 18.1)",
      screen: "Home\n(/home)",
      userAgent: "x".repeat(1000),
      secret: "drop me",
      online: true,
    });
    expect(out.platform).toBe("iPhone app (iOS 18.1)");
    expect(out.screen).toBe("Home (/home)");
    expect(out.userAgent).toHaveLength(400);
    expect(out.online).toBe("true");
    expect(out).not.toHaveProperty("secret");
  });

  it("returns {} for junk", () => {
    expect(sanitizeContext(null)).toEqual({});
    expect(sanitizeContext("str")).toEqual({});
    expect(sanitizeContext([1, 2])).toEqual({});
  });
});

describe("parseScreenshots", () => {
  it("turns data URLs into Resend attachments", () => {
    const r = parseScreenshots([{ dataUrl: PNG_1PX }, PNG_1PX]);
    expect("attachments" in r && r.attachments.map((a) => a.filename)).toEqual([
      "screenshot-1.png",
      "screenshot-2.png",
    ]);
    expect("attachments" in r && r.attachments[0].content.startsWith("iVBOR")).toBe(true);
  });

  it("treats missing as none", () => {
    expect(parseScreenshots(undefined)).toEqual({ attachments: [] });
  });

  it("rejects too many, non-images, and oversized images", () => {
    expect(parseScreenshots(Array(MAX_SCREENSHOTS + 1).fill(PNG_1PX))).toHaveProperty("error");
    expect(parseScreenshots(["data:text/html;base64,PGgxPg=="])).toHaveProperty("error");
    expect(parseScreenshots(["data:image/svg+xml;base64,PHN2Zz4="])).toHaveProperty("error");
    expect(
      parseScreenshots([`data:image/jpeg;base64,${"A".repeat(3 * 1024 * 1024)}`]),
    ).toHaveProperty("error");
    expect(parseScreenshots("nope")).toHaveProperty("error");
  });
});

describe("buildFeedbackEmail", () => {
  const base = {
    category: "bug" as const,
    message: "The recall alert badge shows the wrong count.\nMore detail here.",
    appVersion: "1.4.2",
    userEmail: "parent@example.com",
    okToContact: true,
    context: { platform: "iPhone app (iOS 18.1)", screen: "Home (/home)" },
    screenshotCount: 2,
  };

  it("puts the category and the first line of the message in the subject for inbox triage", () => {
    const { subject } = buildFeedbackEmail(base);
    expect(subject).toBe("[Peace of Mine] Problem: The recall alert badge shows the wrong count.");
  });

  it("truncates long subjects", () => {
    const { subject } = buildFeedbackEmail({ ...base, message: "a".repeat(200) });
    expect(subject.length).toBeLessThan(90);
    expect(subject.endsWith("…")).toBe(true);
  });

  it("includes sender, reply permission, version, message, device details and screenshot count", () => {
    const { text } = buildFeedbackEmail(base);
    expect(text).toContain("Category: Something isn't working");
    expect(text).toContain("From: parent@example.com");
    expect(text).toContain("OK to reply: Yes");
    expect(text).toContain("App version: 1.4.2");
    expect(text).toContain("More detail here.");
    expect(text).toContain("Platform: iPhone app (iOS 18.1)");
    expect(text).toContain("Where they were: Home (/home)");
    expect(text).toContain("2 screenshots attached.");
  });

  it("does not claim screenshots are attached to a plain-text owner notification", () => {
    const { text } = buildFeedbackEmail(base, { screenshotsAttached: false });
    expect(text).toContain("2 screenshots submitted with the feedback");
    expect(text).toContain("screenshots are not included in this plain-text notification");
    expect(text).not.toContain("2 screenshots attached.");
  });

  it("notes when the parent opted out of contact or device details", () => {
    const { text } = buildFeedbackEmail({
      ...base,
      okToContact: false,
      context: {},
      screenshotCount: 0,
      userEmail: null,
      appVersion: null,
    });
    expect(text).toContain("OK to reply: No");
    expect(text).toContain("From: unknown / not signed in");
    expect(text).toContain("App version: unknown");
    expect(text).toContain("chose not to include device details");
    expect(text).not.toContain("screenshot");
  });
});

describe("sendFeedbackEmail", () => {
  it("sends reply_to and attachments to Resend", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const r = await sendFeedbackEmail(fetchImpl as unknown as typeof fetch, "key", {
      from: "noreply@x.app",
      to: "support@x.app",
      replyTo: "parent@example.com",
      subject: "s",
      text: "t",
      attachments: [{ filename: "screenshot-1.png", content: "abc" }],
    });
    expect(r.ok).toBe(true);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.reply_to).toBe("parent@example.com");
    expect(body.attachments).toEqual([{ filename: "screenshot-1.png", content: "abc" }]);
  });

  it("omits reply_to when not allowed, and fails soft without a key or on HTTP errors", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response("{}", { status: 422 }));
    const opts = { from: "a", to: "b", replyTo: null, subject: "s", text: "t", attachments: [] };
    const r = await sendFeedbackEmail(fetchImpl as unknown as typeof fetch, "key", opts);
    expect(r).toEqual({ ok: false, reason: "http_422" });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).not.toHaveProperty("reply_to");
    expect(await sendFeedbackEmail(fetchImpl as unknown as typeof fetch, undefined, opts)).toEqual({
      ok: false,
      reason: "email_not_configured",
    });
  });
});
