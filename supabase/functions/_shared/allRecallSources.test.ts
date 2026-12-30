import { describe, it, expect, vi } from "vitest";
import {
  fetchUsdaFsisRecalls,
  fetchNhtsaRecalls,
  fetchHealthCanadaRecalls,
  fetchEuSafetyGateRecalls,
  fetchAllExtraRecallSources,
} from "./allRecallSources";

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

describe("fetchUsdaFsisRecalls", () => {
  it("keeps a baby-relevant recall and normalizes its fields", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          field_title: "Company Recalls Baby Food Pouches",
          field_summary: "Possible botulism contamination",
          field_company: "Acme Foods",
          field_recall_number: "025-2024",
          field_recall_date: "2024-05-01",
        },
      ]),
    );
    const results = await fetchUsdaFsisRecalls(fetchImpl);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      source: "usda_fsis",
      source_id: "025-2024",
      brand: "Acme Foods",
    });
  });

  it("filters out a recall with no baby-relevant keywords", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          field_title: "Company Recalls Ground Beef",
          field_summary: "E. coli risk",
          field_company: "Acme Meats",
        },
      ]),
    );
    expect(await fetchUsdaFsisRecalls(fetchImpl)).toEqual([]);
  });

  it("fails closed (returns []) on network error", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("down"));
    await expect(fetchUsdaFsisRecalls(fetchImpl)).resolves.toEqual([]);
  });

  it("fails closed on non-ok response", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([], false));
    await expect(fetchUsdaFsisRecalls(fetchImpl)).resolves.toEqual([]);
  });
});

describe("fetchNhtsaRecalls", () => {
  it("keeps a car-seat recall even without a generic baby keyword, via the car-seat regex fallback", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          nhtsa_campaign_number: "24V123000",
          component: "CHILD RESTRAINT",
          manufacturer: "Chicco USA",
          defect_summary: "Buckle may fail to latch",
          report_received_date: "2024-03-01",
        },
      ]),
    );
    const results = await fetchNhtsaRecalls(fetchImpl);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      source: "nhtsa",
      category: "car_seat",
      brand: "Chicco USA",
    });
  });

  it("drops a row with no component and no usable title", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([{ manufacturer: "Some Co" }]));
    expect(await fetchNhtsaRecalls(fetchImpl)).toEqual([]);
  });

  it("fails closed on network error", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("down"));
    await expect(fetchNhtsaRecalls(fetchImpl)).resolves.toEqual([]);
  });
});

describe("fetchHealthCanadaRecalls", () => {
  it("keeps a recall flagged by category hint even without a keyword match in the title", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          Title_En: "XYZ Corp Product Recall",
          Category_En: "Children's Products",
          Summary_En: "Choking hazard",
        },
      ]),
    );
    const results = await fetchHealthCanadaRecalls(fetchImpl);
    expect(results).toHaveLength(1);
    expect(results[0].source).toBe("health_canada");
  });

  // Regression: the live open-data feed uses plain "NID"/"Title"/"URL"/"Issue"/
  // "What you should do" keys. Reading only the *_En variants made every
  // Canadian recall fall back to the generic landing page.
  it("uses the deep-linked URL and hazard/remedy from the real open-data field names", async () => {
    // Pin "now": the fixture's 2025-03-04 date aged out of the 365-day
    // lookback window on 2026-03-04 and the test silently started failing.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2025-06-01T00:00:00Z"));
    try {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          NID: "77366",
          Title: "Pufferz Puffer Yoyo type ball recalled due to strangulation hazard",
          URL: "https://recalls-rappels.canada.ca/en/alert-recall/pufferz-puffer-yoyo-type-ball-recalled-due-strangulation-hazard",
          Product: "Pufferz Puffer Yoyo type ball (toy)",
          Issue: "Strangulation hazard",
          "What you should do": "Stop using the product immediately.",
          Category: "Toys",
          "Last updated": "2025-03-04",
        },
      ]),
    );
    const results = await fetchHealthCanadaRecalls(fetchImpl);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      source_id: "77366",
      url: "https://recalls-rappels.canada.ca/en/alert-recall/pufferz-puffer-yoyo-type-ball-recalled-due-strangulation-hazard",
      hazard: "Strangulation hazard",
      remedy: "Stop using the product immediately.",
      recall_date: "2025-03-04",
    });
      expect(results[0].url).not.toBe("https://recalls-rappels.canada.ca/en");
    } finally {
      vi.useRealTimers();
    }
  });


  it("filters out an irrelevant recall", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse([
          { Title_En: "Car Battery Recall", Category_En: "Automotive", Summary_En: "Fire risk" },
        ]),
      );
    expect(await fetchHealthCanadaRecalls(fetchImpl)).toEqual([]);
  });

  it("handles a records-wrapped response shape", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        records: [{ Title_En: "Baby Crib Recall", Summary_En: "Slat spacing hazard" }],
      }),
    );
    expect(await fetchHealthCanadaRecalls(fetchImpl)).toHaveLength(1);
  });
});

describe("fetchEuSafetyGateRecalls", () => {
  const alert = (n: number) => ({
    alert_number: `SR/${n}/26`,
    alert_group: "Consumer",
    alert_date: "2026-12-25",
    product_name: "Baby rattle",
    alert_description: "Small parts may detach and cause choking.",
    rapex_url: `https://ec.europa.eu/safety-gate-alerts/screen/webReport/alertDetail/${n}`,
  });

  it("links each alert to its own official notice and says what the hazard is", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ results: [alert(10120098)] }));
    const [r] = await fetchEuSafetyGateRecalls(fetchImpl);
    expect(r.url).toBe(
      "https://ec.europa.eu/safety-gate-alerts/screen/webReport/alertDetail/10120098?lang=en",
    );
    expect(r.hazard).toBe("Small parts may detach and cause choking.");
    expect(r.official).toBe(true);
  });

  it("never links to an address outside the official site", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ results: [{ ...alert(1), rapex_url: "https://example.com/1" }] }),
    );
    const [r] = await fetchEuSafetyGateRecalls(fetchImpl);
    expect(r.url).toBe("https://ec.europa.eu/safety-gate-alerts/screen/search");
  });

  it("reads every page when a week has more than 100 alerts", async () => {
    const all = Array.from({ length: 180 }, (_, i) => alert(i + 1));
    const fetchImpl = vi.fn(async (url: string) => {
      const offset = Number(new URL(url).searchParams.get("offset"));
      return jsonResponse({ results: all.slice(offset, offset + 100) });
    });
    const results = await fetchEuSafetyGateRecalls(fetchImpl as unknown as typeof fetch);
    expect(new Set(results.map((r) => r.source_id)).size).toBe(180);
  });

  it("filters out an irrelevant alert", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        results: [
          {
            product_brand: "SomeBrand",
            product_type: "power drill",
            technical_defect: "overheating",
          },
        ],
      }),
    );
    expect(await fetchEuSafetyGateRecalls(fetchImpl)).toEqual([]);
  });
});

describe("fetchAllExtraRecallSources", () => {
  it("merges all four sources and one source's failure doesn't affect the others", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("fsis.usda.gov")) throw new Error("USDA down");
      if (url.includes("transportation.gov")) {
        return jsonResponse([
          { nhtsa_campaign_number: "1", component: "CHILD SEAT", manufacturer: "Acme" },
        ]);
      }
      if (url.includes("canada.ca")) return jsonResponse([{ Title_En: "Baby Item Recall" }]);
      if (url.includes("opendatasoft.com")) {
        return jsonResponse({ results: [{ product_brand: "X", product_type: "stroller" }] });
      }
      throw new Error(`unexpected url ${url}`);
    });
    const results = await fetchAllExtraRecallSources(fetchImpl as unknown as typeof fetch);
    const sources = results.map((r) => r.source).sort();
    expect(sources).toEqual(["eu_safety_gate", "health_canada", "nhtsa"]);
  });
});

import { healthCanadaRecallDate, healthCanadaTitle } from "./allRecallSources.ts";

describe("Health Canada re-touched notices", () => {
  it("drops the date of an old Transport Canada recall that was only updated", () => {
    expect(healthCanadaRecallDate("Transport Canada Recall - 2025372 - GOODBABY", "2026-12-08")).toBeNull();
    expect(healthCanadaRecallDate("Transport Canada Recall - 2024718 - DIONO", "2026-12-08")).toBeNull();
  });
  it("keeps the date of a same-year notice and of non-Transport-Canada notices", () => {
    expect(healthCanadaRecallDate("Transport Canada Recall - 2026354 - GOODBABY", "2026-12-08")).toBe("2026-12-08");
    expect(healthCanadaRecallDate("Some infant sleeper recalled", "2026-12-08")).toBe("2026-12-08");
  });
  it("gives Transport Canada notices a readable title", () => {
    expect(
      healthCanadaTitle("Transport Canada Recall - 2026354 - GOODBABY", "Child Car Seat recalled by GOODBABY"),
    ).toBe("Goodbaby child car seat recall (Transport Canada 2026354)");
    expect(healthCanadaTitle("Baby lounger recalled", null)).toBe("Baby lounger recalled");
  });
});
