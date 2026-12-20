import { describe, it, expect } from "vitest";
import { fdaRecordUrl, fdaAffectedCodes, TRACTOR_WHEELS_NOTICE, canCompareRecallLot, recallCodeFields } from "./fdaRecallDetails";
import { fdaRecallToCatalogRow } from "./recallBatch";

describe("FDA recall identification", () => {
  it("links the photographed sampler recall to its announcement and preserves best-by dates", () => {
    const record = { event_id: "100264", recall_number: "H-0257-2027", code_info: "Best by: 10/30/2026 to 8/26/2027" };
    expect(fdaRecallToCatalogRow(record)).toMatchObject({ url: TRACTOR_WHEELS_NOTICE, lot_pattern: record.code_info });
  });
  it("links other enforcement recalls to their exact FDA record, not an empty general list", () => {
    const url = new URL(fdaRecordUrl({ recall_number: "H-0123-2027" }));
    expect(url.hostname).toBe("api.fda.gov");
    expect(url.searchParams.get("search")).toBe('recall_number:"H-0123-2027"');
  });
  it("preserves additional codes and does not invent missing batches", () => {
    expect(fdaAffectedCodes({ code_info: "Lot A1", more_code_info: "Best by 01/2027" })).toBe("Lot A1; Best by 01/2027");
    expect(fdaAffectedCodes({})).toBeNull();
  });
  it("never compares date ranges or all-lot notices as exact lot codes", () => {
    expect(canCompareRecallLot("Best by: 10/30/2026 to 8/26/2027")).toBe(false);
    expect(canCompareRecallLot("2026-10-30 to 2027-08-26")).toBe(false);
    expect(canCompareRecallLot("All lots")).toBe(false);
    expect(canCompareRecallLot("Lot codes: AB123, CD456")).toBe(true);
  });
  it("preserves codes on inline saves without clearing them for older callers", () => {
    expect(recallCodeFields("Best by: 10/30/2026 to 8/26/2027")).toEqual({ lot_pattern: "Best by: 10/30/2026 to 8/26/2027" });
    expect(recallCodeFields(null)).toEqual({});
    expect(recallCodeFields()).toEqual({});
  });
});