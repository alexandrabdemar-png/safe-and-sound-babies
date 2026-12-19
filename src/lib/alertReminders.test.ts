import { replacementReminderBlocked } from "../../supabase/functions/_shared/reminderDismissals";
import { describe, expect, it } from "vitest";
import { sixMonthReminder, withinReviewWindow } from "./alertReminders";
import { computeBlockedRuleIds } from "./insightDismissals";

describe("alert reminder controls", () => {
  it("defers for six calendar months, clamping month ends", () => {
    expect(sixMonthReminder(new Date("2026-08-31T12:00:00Z"))).toBe("2027-02-28T12:00:00.000Z");
  });
  it("hides a deferred reminder until six months have passed", () => {
    const rows = [{ rule_id: "replace:toy", action: "snoozed", until: "2027-06-19T12:00:00.000Z" }];
    expect(computeBlockedRuleIds(rows, "2027-06-19T11:59:59.000Z").has("replace:toy")).toBe(true);
    expect(computeBlockedRuleIds(rows, "2027-06-19T12:00:00.000Z").has("replace:toy")).toBe(false);
  });
  it("Done keeps the reminder removed", () => {
    expect(computeBlockedRuleIds([{ rule_id: "replace:toy", action: "done", until: null }], "2035-01-01").has("replace:toy")).toBe(true);
  });
  it("filters years-away dates while keeping overdue items and the cutoff", () => {
    const now = new Date(2026, 11, 19, 12);
    expect(withinReviewWindow("2030-12-19", "6months", now)).toBe(false);
    expect(withinReviewWindow("2026-12-01", "6months", now)).toBe(true);
    expect(withinReviewWindow("2027-06-19", "6months", now)).toBe(true);
    expect(withinReviewWindow("2027-06-20", "6months", now)).toBe(false);
    expect(withinReviewWindow("2030-12-19", "all", now)).toBe(true);
  });
  it("supports a 30-day and a one-year horizon", () => {
    const now = new Date(2026, 11, 19, 12);
    expect(withinReviewWindow("2027-01-18", "30", now)).toBe(true);
    expect(withinReviewWindow("2027-01-19", "30", now)).toBe(false);
    expect(withinReviewWindow("2027-12-19", "1year", now)).toBe(true);
    expect(withinReviewWindow("2027-12-20", "1year", now)).toBe(false);
  });
});

describe("replacement delivery honors reminder responses", () => {
  const product = { id: "car", user_id: "family", child_id: "child" };
  const base = { user_id: "family", child_id: "child", rule_id: "replace:car", action: "snoozed", until: "2027-06-19T12:00:00.000Z" };
  it("suppresses delivery during deferral, then allows it again", () => {
    expect(replacementReminderBlocked(product, [base], "2027-06-18T12:00:00.000Z")).toBe(true);
    expect(replacementReminderBlocked(product, [base], base.until)).toBe(false);
  });
  it("suppresses Done but not another family's choice or a recall rule", () => {
    expect(replacementReminderBlocked(product, [{ ...base, action: "done", until: null }], "2030-01-01")).toBe(true);
    expect(replacementReminderBlocked(product, [{ ...base, user_id: "other" }], "2026-12-19")).toBe(false);
    expect(replacementReminderBlocked(product, [{ ...base, child_id: "other" }], "2026-12-19")).toBe(true);
    expect(replacementReminderBlocked({ ...product, child_id: null }, [base], "2026-12-19")).toBe(true);
    expect(replacementReminderBlocked(product, [{ ...base, rule_id: "recall:car" }], "2026-12-19")).toBe(false);
  });
});
