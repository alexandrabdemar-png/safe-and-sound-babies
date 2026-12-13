import { describe, expect, it } from "vitest";
import { evaluateRecallAudit, type AuditInput } from "./recallAudit.ts";

const now = new Date("2026-12-13T13:00:00Z"); // 8am ET
const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

function base(over: Partial<AuditInput> = {}): AuditInput {
  return {
    now,
    expected: [
      { source: "cpsc", source_id: "1", title: "Crib recall", recall_date: "2026-12-12" },
      { source: "fda", source_id: "F-9", title: "Infant formula recall", recall_date: "2026-12-13" },
    ],
    savedKeys: new Set(["cpsc:1", "fda:F-9"]),
    matches: [],
    alertsOffUserIds: new Set(),
    lastGoodScanAt: minsAgo(20),
    unreachableSources: [],
    ...over,
  };
}

describe("evaluateRecallAudit", () => {
  it("passes when every recall is saved and every match notified", () => {
    const r = evaluateRecallAudit(
      base({ matches: [{ user_id: "u1", created_at: minsAgo(300), notified_at: minsAgo(290) }] }),
    );
    expect(r.status).toBe("pass");
    expect(r.counts).toMatchObject({ published: 2, saved: 2, matches: 1, notified: 1 });
  });

  it("fails when a published recall was never saved", () => {
    const r = evaluateRecallAudit(base({ savedKeys: new Set(["cpsc:1"]), lastGoodScanAt: minsAgo(90) }));
    expect(r.status).toBe("fail");
    expect(r.missing.map((m) => m.source_id)).toEqual(["F-9"]);
  });

  it("only warns about a missing recall right after a fresh scan (may land next scan)", () => {
    const r = evaluateRecallAudit(base({ savedKeys: new Set(["cpsc:1"]), lastGoodScanAt: minsAgo(10) }));
    expect(r.checks.find((c) => c.key === "recalls_saved")?.status).toBe("warn");
  });

  it("fails when a matched family wasn't notified after the grace period", () => {
    const r = evaluateRecallAudit(
      base({ matches: [{ user_id: "u1", created_at: minsAgo(120), notified_at: null }] }),
    );
    expect(r.status).toBe("fail");
    expect(r.counts.unnotified).toBe(1);
  });

  it("doesn't count users who turned alerts off, or brand-new matches", () => {
    const r = evaluateRecallAudit(
      base({
        matches: [
          { user_id: "off", created_at: minsAgo(500), notified_at: null },
          { user_id: "u2", created_at: minsAgo(10), notified_at: null },
        ],
        alertsOffUserIds: new Set(["off"]),
      }),
    );
    expect(r.status).toBe("pass");
    expect(r.counts.alertsOff).toBe(1);
  });

  it("fails when the scan has stalled, warns when a source is unreachable", () => {
    expect(evaluateRecallAudit(base({ lastGoodScanAt: minsAgo(200) })).status).toBe("fail");
    expect(evaluateRecallAudit(base({ unreachableSources: ["NHTSA"] })).status).toBe("warn");
  });

  it("counts a recall listed twice by a source once", () => {
    const e = base().expected;
    const r = evaluateRecallAudit(base({ expected: [...e, e[0]] }));
    expect(r.counts.published).toBe(2);
  });
});
