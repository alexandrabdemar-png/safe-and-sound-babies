import { describe, it, expect } from "vitest";
import {
  mapCpscResults,
  mapCriticalRecalls,
  mapExtraResults,
  mergeRecallSources,
  classifyRecallFetchStatus,
  filterDismissedRecalls,
  sortRecallsAlphabetically,
  keepRecentRecalls,
  sortRecallsNewestFirst,
  isNewRecall,
  type RadarRecall,
} from "./recallRadarMerge";
import type { CpscRecall } from "./cpscSearch";
import type { ExtraRecallRow, RadarRecall } from "./recallRadarMerge";

function radarRecall(overrides: Partial<RadarRecall> = {}): RadarRecall {
  return {
    id: "cpsc-1",
    source: "cpsc",
    title: "Test recall",
    description: "",
    dateLabel: null,
    sortDate: 0,
    url: "",
    official: true,
    lotPattern: null,
    ...overrides,
  };
}

describe("filterDismissedRecalls", () => {
  it("returns everything unchanged when nothing is dismissed", () => {
    const recalls = [radarRecall({ id: "a" }), radarRecall({ id: "b" })];
    expect(filterDismissedRecalls(recalls, new Set())).toEqual(recalls);
  });

  it("removes a recall whose id is marked as done — the actual 'stays hidden' behavior", () => {
    const recalls = [radarRecall({ id: "cpsc-12345" }), radarRecall({ id: "critical-rocknplay" })];
    const out = filterDismissedRecalls(recalls, new Set(["cpsc-12345"]));
    expect(out.map((r) => r.id)).toEqual(["critical-rocknplay"]);
  });

  it("only removes the exact matching id — a similarly-named recall from a different source stays", () => {
    const recalls = [radarRecall({ id: "cpsc-1" }), radarRecall({ id: "fda-1" })];
    const out = filterDismissedRecalls(recalls, new Set(["cpsc-1"]));
    expect(out.map((r) => r.id)).toEqual(["fda-1"]);
  });

  it("removes all matching recalls when the whole list is dismissed", () => {
    const recalls = [radarRecall({ id: "a" }), radarRecall({ id: "b" })];
    expect(filterDismissedRecalls(recalls, new Set(["a", "b"]))).toEqual([]);
  });

  it("a dismissed id that no longer appears in the current fetch is simply a no-op, not an error", () => {
    const recalls = [radarRecall({ id: "a" })];
    expect(filterDismissedRecalls(recalls, new Set(["stale-id-from-last-month"]))).toEqual(recalls);
  });
});

describe("mapCpscResults", () => {
  it("maps a well-formed CPSC result", () => {
    const input: CpscRecall[] = [
      {
        RecallID: "12345",
        RecallHeading: "Test Crib Recalled",
        RecallDate: "2026-06-01",
        URL: "https://cpsc.gov/x",
        Products: [{ Name: "Crib", Description: "Fall hazard" }],
      },
    ];
    const out = mapCpscResults(input);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("cpsc-12345");
    expect(out[0].source).toBe("cpsc");
    expect(out[0].description).toBe("Fall hazard");
  });

  it("prefixes fda- ids with source fda instead of cpsc-", () => {
    const input: CpscRecall[] = [
      {
        RecallID: "fda-99",
        RecallHeading: "Formula recall",
        URL: "https://fda.gov/x",
      },
    ];
    const out = mapCpscResults(input);
    expect(out[0].id).toBe("fda-99");
    expect(out[0].source).toBe("fda");
  });

  it("does not throw on a malformed entry with a missing RecallID — drops it instead", () => {
    const input = [
      { RecallHeading: "No id here" } as unknown as CpscRecall,
      { RecallID: "555", RecallHeading: "Valid one", URL: "https://x" } as CpscRecall,
    ];
    expect(() => mapCpscResults(input)).not.toThrow();
    const out = mapCpscResults(input);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("cpsc-555");
  });

  it("does not throw when RecallHeading/URL/Products are missing", () => {
    const input: CpscRecall[] = [{ RecallID: "1" } as CpscRecall];
    expect(() => mapCpscResults(input)).not.toThrow();
    const out = mapCpscResults(input);
    expect(out[0].title).toBe("Recall notice");
    expect(out[0].url).toBe("");
  });
});

describe("mapCriticalRecalls", () => {
  it("always sorts to the top via Number.MAX_SAFE_INTEGER sortDate", () => {
    const out = mapCriticalRecalls();
    for (const r of out) {
      expect(r.sortDate).toBe(Number.MAX_SAFE_INTEGER);
      expect(r.source).toBe("critical");
    }
  });
});

describe("mapExtraResults", () => {
  it("maps a well-formed row, preferring hazard over description", () => {
    const out = mapExtraResults([
      {
        id: "abc",
        source: "nhtsa",
        title: "Car seat issue",
        description: "generic description",
        hazard: "specific hazard text",
        url: "https://nhtsa.gov/x",
        recall_date: "2026-05-01",
        official: true,
        lot_pattern: null,
      },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("nhtsa-abc");
    expect(out[0].description).toBe("specific hazard text");
    expect(out[0].lotPattern).toBeNull();
  });

  it("carries lot_pattern through when the source data has it", () => {
    const out = mapExtraResults([
      {
        id: "abc",
        source: "nhtsa",
        title: "Car seat issue",
        description: "generic description",
        hazard: null,
        url: "https://nhtsa.gov/x",
        recall_date: "2026-05-01",
        official: true,
        lot_pattern: "Lot codes AB1000-AB2000",
      },
    ]);
    expect(out[0].lotPattern).toBe("Lot codes AB1000-AB2000");
  });

  it("does not throw on a row missing id/source — drops it instead", () => {
    const rows = [
      { title: "broken row" } as unknown as ExtraRecallRow,
      {
        id: "1",
        source: "eu_safety_gate",
        title: "ok",
        description: null,
        hazard: null,
        url: null,
        recall_date: null,
        official: false,
        lot_pattern: null,
      },
    ];
    expect(() => mapExtraResults(rows)).not.toThrow();
    const out = mapExtraResults(rows);
    expect(out).toHaveLength(1);
    expect(out[0].official).toBe(false);
  });
});

describe("mergeRecallSources", () => {
  it("dedupes by lowercased/trimmed title across groups", () => {
    const a = mapCpscResults([{ RecallID: "1", RecallHeading: "Same Title", URL: "https://a" }]);
    const b = mapCpscResults([{ RecallID: "2", RecallHeading: "same title  ", URL: "https://b" }]);
    const out = mergeRecallSources(a, b);
    expect(out).toHaveLength(1);
  });

  it("sorts newest-first by sortDate", () => {
    const older = mapCpscResults([
      { RecallID: "1", RecallHeading: "Older", RecallDate: "2026-01-01", URL: "https://a" },
    ]);
    const newer = mapCpscResults([
      { RecallID: "2", RecallHeading: "Newer", RecallDate: "2026-06-01", URL: "https://b" },
    ]);
    const out = mergeRecallSources(older, newer);
    expect(out.map((r) => r.title)).toEqual(["Newer", "Older"]);
  });

  it("critical recalls always sort first regardless of insertion order", () => {
    const normal = mapCpscResults([
      {
        RecallID: "1",
        RecallHeading: "Regular recall",
        RecallDate: "2026-06-01",
        URL: "https://a",
      },
    ]);
    const critical = mapCriticalRecalls();
    const out = mergeRecallSources(normal, critical);
    expect(out[0].source).toBe("critical");
  });

  it("one empty/failed source group does not affect merging the others", () => {
    const critical = mapCriticalRecalls();
    const empty: ReturnType<typeof mapExtraResults> = [];
    const out = mergeRecallSources(critical, [], empty);
    expect(out.length).toBe(critical.length);
  });
});

// ── Regression: the degraded-data banner on /recall-radar reads "USDA
// FSIS, NHTSA, Health Canada & EU Safety Gate didn't respond" — but those
// four sources are never fetched live from this page (see the code
// comment in recall-radar.tsx); they're read from our own `recalls` table,
// pre-synced daily. A failure there means our own database read failed,
// not that those agencies personally "didn't respond". These tests pin
// down the actual decision logic (blocking error vs. degraded banner vs.
// nothing) so it's verified, not just reasoned about.
describe("classifyRecallFetchStatus", () => {
  it("reports nothing when both sources succeed", () => {
    const result = classifyRecallFetchStatus(false, false, 5);
    expect(result).toEqual({ error: null, degradedSources: [] });
  });

  it("shows a degraded banner (not a blocking error) when only the extra-sources read fails but CPSC still found recalls", () => {
    const result = classifyRecallFetchStatus(false, true, 3);
    expect(result.error).toBeNull();
    expect(result.degradedSources).toEqual(["USDA FSIS, NHTSA, Health Canada & EU Safety Gate"]);
  });

  it("shows a degraded banner when only CPSC/FDA fails but the extra sources still found recalls", () => {
    const result = classifyRecallFetchStatus(true, false, 2);
    expect(result.error).toBeNull();
    expect(result.degradedSources).toEqual(["CPSC & FDA"]);
  });

  it("lists both failed sources when both fail but critical recalls still produced results", () => {
    const result = classifyRecallFetchStatus(true, true, 1);
    expect(result.error).toBeNull();
    expect(result.degradedSources).toEqual([
      "CPSC & FDA",
      "USDA FSIS, NHTSA, Health Canada & EU Safety Gate",
    ]);
  });

  it("regression: shows a blocking error instead of an empty degraded list when everything fails and nothing loaded", () => {
    const result = classifyRecallFetchStatus(true, true, 0);
    expect(result.error).toBe(
      "Couldn't reach the recall databases right now. Try again in a moment or visit cpsc.gov/Recalls directly.",
    );
    expect(result.degradedSources).toEqual([]);
  });

  it("shows a blocking error when the one and only source fails and nothing loaded", () => {
    const result = classifyRecallFetchStatus(false, true, 0);
    expect(result.error).not.toBeNull();
    expect(result.degradedSources).toEqual([]);
  });

  it("never reports a failure for a source that actually succeeded", () => {
    const result = classifyRecallFetchStatus(false, true, 4);
    expect(result.degradedSources).not.toContain("CPSC & FDA");
  });
});

describe("a saved recall and the same recall from the live feed", () => {
  const saved: ExtraRecallRow = {
    id: "uuid-1",
    source: "cpsc",
    source_id: "11078",
    title: "Acme Recalls Infant Swings (updated wording)",
    description: null,
    hazard: null,
    url: null,
    recall_date: "2026-11-30",
    official: true,
    lot_pattern: null,
  };

  it("are listed once", () => {
    const live = [radarRecall({ id: "cpsc-11078", title: "Acme Recalls Infant Swings" })];
    expect(mergeRecallSources(live, mapExtraResults([saved]))).toHaveLength(1);
  });

  it("stay reviewed whichever copy is shown, including marks made under the old id", () => {
    const [row] = mapExtraResults([saved]);
    expect(filterDismissedRecalls([row!], new Set(["cpsc-11078"]))).toEqual([]);
    expect(filterDismissedRecalls([row!], new Set(["cpsc-uuid-1"]))).toEqual([]);
    expect(filterDismissedRecalls([row!], new Set(["cpsc-other"]))).toHaveLength(1);
  });
});

describe("sortRecallsAlphabetically", () => {
  const r = (title: string, source = "cpsc") =>
    ({ id: title, source, title, description: "", dateLabel: null, sortDate: 0, url: "", official: true, lotPattern: null }) as RadarRecall;

  it("orders by title A–Z, case-insensitive, ignoring leading quotes", () => {
    const out = sortRecallsAlphabetically([r("zebra crib"), r("“Apple” Pouches"), r("bottle Warmer"), r("Baby Gate")]);
    expect(out.map((x) => x.title)).toEqual(["“Apple” Pouches", "Baby Gate", "bottle Warmer", "zebra crib"]);
  });

  it("keeps curated critical alerts pinned first", () => {
    const out = sortRecallsAlphabetically([r("Apple"), r("Zzz sleeper", "critical")]);
    expect(out.map((x) => x.title)).toEqual(["Zzz sleeper", "Apple"]);
  });

  it("does not mutate the input", () => {
    const input = [r("b"), r("a")];
    sortRecallsAlphabetically(input);
    expect(input.map((x) => x.title)).toEqual(["b", "a"]);
  });
});

describe("30-day window", () => {
  const NOW = new Date("2026-12-20T12:00:00Z");
  const DAY = 86_400_000;
  const r = (id: string, sortDate: number, extra: Partial<RadarRecall> = {}) =>
    ({ id, source: "cpsc", title: id, description: "", dateLabel: null, sortDate, url: "", official: true, lotPattern: null, ...extra }) as RadarRecall;

  it("drops recalls older than 30 days and undated ones", () => {
    const out = keepRecentRecalls(
      [r("fresh", NOW.getTime() - 3 * DAY), r("2020", new Date("2020-06-01").getTime()), r("undated", 0)],
      NOW,
    );
    expect(out.map((x) => x.id)).toEqual(["fresh"]);
  });

  it("judges curated critical alerts by their real date, not their pinned sortDate", () => {
    const out = keepRecentRecalls(
      [
        r("old-critical", Number.MAX_SAFE_INTEGER, { source: "critical", dateLabel: "Jun 13, 2026" }),
        r("new-critical", Number.MAX_SAFE_INTEGER, { source: "critical", dateLabel: "Dec 10, 2026" }),
      ],
      NOW,
    );
    expect(out.map((x) => x.id)).toEqual(["new-critical"]);
  });

  it("sorts newest first with critical alerts pinned", () => {
    const out = sortRecallsNewestFirst([
      r("older", NOW.getTime() - 9 * DAY),
      r("newer", NOW.getTime() - DAY),
      r("crit", Number.MAX_SAFE_INTEGER, { source: "critical", dateLabel: "Dec 1, 2026" }),
    ]);
    expect(out.map((x) => x.id)).toEqual(["crit", "newer", "older"]);
  });

  it("tags only the last 7 days as new", () => {
    expect(isNewRecall(r("a", NOW.getTime() - 2 * DAY), NOW)).toBe(true);
    expect(isNewRecall(r("b", NOW.getTime() - 12 * DAY), NOW)).toBe(false);
  });
});

describe("EU Safety Gate rows", () => {
  it("show the defect instead of the bare alert group, and keep the alert number", () => {
    const [out] = mapExtraResults([
      {
        id: "x1",
        source: "eu_safety_gate",
        source_id: "A12/01234/26",
        title: "BlueMello — Baby Swaddle Blanket",
        description: "Loose fibres can be inhaled.",
        hazard: "Consumer",
        url: "https://ec.europa.eu/safety-gate-alerts/screen/webReport",
        recall_date: "2026-12-17",
        official: false,
        lot_pattern: null,
      },
    ]);
    expect(out.description).toBe("Loose fibres can be inhaled.");
    expect(out.referenceNumber).toBe("A12/01234/26");
  });
});
