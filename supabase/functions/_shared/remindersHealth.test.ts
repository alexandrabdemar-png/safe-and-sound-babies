import { describe, expect, it } from "vitest";
import { evaluateRemindersHealth, type HealthProduct, type RemindersHealthInput } from "./remindersHealth.ts";

const now = new Date("2026-12-13T13:10:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString().slice(0, 10);

function product(over: Partial<HealthProduct> = {}): HealthProduct {
  return {
    id: "p1", user_id: "u1", name: "Pacifier", child_id: null, product_type: "other", raw_product_type: "other",
    expiration_date: null, replace_at: null, predicted_replacement_date: inDays(200), added_at: daysAgo(10),
    is_pro_owner: true, has_guideline: true, guideline_interval_months: 2, marked_done: false, ...over,
  };
}
function input(over: Partial<RemindersHealthInput> = {}): RemindersHealthInput {
  return {
    now, products: [product()], lifecycleKeys: new Set(), recentAlerts: [], recallsOff: new Set(),
    replacementsOff: new Set(), usersWithDevice: new Set(), apnsConfigured: true, ...over,
  };
}
const status = (r: ReturnType<typeof evaluateRemindersHealth>, key: string) => r.checks.find((c) => c.key === key)?.status;

describe("evaluateRemindersHealth", () => {
  it("passes for a healthy product", () => {
    expect(evaluateRemindersHealth(input()).status).toBe("pass");
  });
  it("fails on a product with no guidelines after a day, warns before, ignores foods and older Free products", () => {
    expect(status(evaluateRemindersHealth(input({ products: [product({ has_guideline: false })] })), "guidelines_coverage")).toBe("fail");
    expect(status(evaluateRemindersHealth(input({ products: [product({ has_guideline: false, added_at: daysAgo(0.1) })] })), "guidelines_coverage")).toBe("warn");
    expect(status(evaluateRemindersHealth(input({ products: [product({ has_guideline: false, raw_product_type: "food" }), product({ id: "p2", has_guideline: false, is_pro_owner: false })] })), "guidelines_coverage")).toBe("pass");
  });
  it("holds Free families' new products to the same standard", () => {
    const free = product({ has_guideline: false, is_pro_owner: false, added_at: "2027-01-02T00:00:00Z" });
    const r = evaluateRemindersHealth(input({ now: new Date("2027-01-05T12:00:00Z"), products: [free] }));
    expect(status(r, "guidelines_coverage")).toBe("fail");
  });
  it("fails when an interval never became a date", () => {
    const r = evaluateRemindersHealth(input({ products: [product({ predicted_replacement_date: null })] }));
    expect(status(r, "replacement_dates")).toBe("fail");
  });
  it("fails when a product coming due has no reminder row, passes once it does", () => {
    const due = product({ predicted_replacement_date: inDays(5) });
    expect(status(evaluateRemindersHealth(input({ products: [due] })), "reminders_created")).toBe("fail");
    expect(status(evaluateRemindersHealth(input({ products: [due], lifecycleKeys: new Set(["p1:7"]) })), "reminders_created")).toBe("pass");
    expect(status(evaluateRemindersHealth(input({ products: [{ ...due, marked_done: true }] })), "reminders_created")).toBe("pass");
  });
  it("fails on undelivered alerts unless that alert type is off", () => {
    const stuck = { kind: "replacement" as const, user_id: "u1", created_at: daysAgo(1), notified_at: null, notification_channel: null };
    expect(status(evaluateRemindersHealth(input({ recentAlerts: [stuck] })), "alerts_delivered")).toBe("fail");
    expect(status(evaluateRemindersHealth(input({ recentAlerts: [stuck], replacementsOff: new Set(["u1"]) })), "alerts_delivered")).toBe("pass");
  });
  it("checks push is configured and actually used for iPhone users", () => {
    expect(status(evaluateRemindersHealth(input({ apnsConfigured: false })), "push_delivery")).toBe("fail");
    const sent = (ch: string) => ({ kind: "recall" as const, user_id: "u1", created_at: daysAgo(1), notified_at: daysAgo(1), notification_channel: ch });
    const devices = new Set(["u1"]);
    expect(status(evaluateRemindersHealth(input({ usersWithDevice: devices, recentAlerts: [sent("push+web_push")] })), "push_delivery")).toBe("pass");
    expect(status(evaluateRemindersHealth(input({ usersWithDevice: devices, recentAlerts: [sent("email"), sent("email")] })), "push_delivery")).toBe("fail");
  });
});
