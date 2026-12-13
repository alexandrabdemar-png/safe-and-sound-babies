import { describe, expect, it } from "vitest";
import { KNOWN_BARCODE, runScannerHealth } from "./scannerHealth.ts";
import { buildCheckAlert } from "./checkAlert.ts";
import { easternHour } from "./easternTime.ts";

const nutella = {
  status: 1,
  product: { product_name: "Nutella", brands: "Ferrero", categories: "Spreads" },
};

function fakeFetch(handler: (url: string) => { status: number; body: unknown }) {
  return (async (input: RequestInfo | URL) => {
    const { status, body } = handler(String(input));
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
}

describe("runScannerHealth", () => {
  it("passes when the test barcode resolves and every database answers", async () => {
    const f = fakeFetch((url) =>
      url.includes("openfoodfacts") && url.includes(KNOWN_BARCODE)
        ? { status: 200, body: nutella }
        : { status: 404, body: { status: 0 } },
    );
    const r = await runScannerHealth(f, { goUpcApiKey: "k", barcodeLookupApiKey: "k" });
    expect(r.status).toBe("pass");
  });

  it("fails when the test barcode can't be found anywhere", async () => {
    const f = fakeFetch(() => ({ status: 404, body: { status: 0 } }));
    const r = await runScannerHealth(f, { goUpcApiKey: "k", barcodeLookupApiKey: "k" });
    expect(r.checks.find((c) => c.key === "scanner_end_to_end")?.status).toBe("fail");
    expect(r.status).toBe("fail");
  });

  it("warns (not fails) when one database is down or a paid key is missing", async () => {
    const f = fakeFetch((url) =>
      url.includes("upcitemdb")
        ? { status: 429, body: {} }
        : url.includes("openfoodfacts")
          ? { status: 200, body: nutella }
          : { status: 404, body: { status: 0 } },
    );
    const r = await runScannerHealth(f, { goUpcApiKey: "k" });
    expect(r.status).toBe("warn");
    expect(r.checks.find((c) => c.key === "scanner_sources")?.detail).toMatch(/UPCitemdb/);
  });
});

describe("buildCheckAlert / easternHour", () => {
  it("summarizes failing checks", () => {
    const { subject, text } = buildCheckAlert("Barcode scanner", "fail", [
      { key: "a", label: "A test barcode finds the right product", status: "fail", detail: "nothing" },
    ]);
    expect(subject).toMatch(/FAILED/);
    expect(text).toMatch(/✗ A test barcode/);
  });
  it("tracks daylight saving", () => {
    expect(easternHour(new Date("2026-12-13T13:00:00Z"))).toBe(8); // EST
    expect(easternHour(new Date("2026-07-13T12:00:00Z"))).toBe(8); // EDT
  });
});
