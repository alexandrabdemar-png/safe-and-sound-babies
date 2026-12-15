import { describe, expect, it } from "vitest";
import { canonicalBarcode, expandUpcE, normalizeBarcode } from "./normalizeBarcode";
import { normalizeBarcode as sharedNormalize } from "../../supabase/functions/_shared/normalizeBarcode";
import { validateBarcode } from "./barcodeValidation";
import { readCachedScan, writeCachedScan, SCAN_CACHE_LIMIT } from "./scanCache";

describe("normalizeBarcode", () => {
  it("matches the same product whatever the leading zeros", () => {
    for (const code of ["036000496970", "0036000496970", "00036000496970", "36000496970"]) {
      expect(normalizeBarcode(code)).toBe("36000496970");
    }
  });

  it("keeps digits only", () => {
    expect(normalizeBarcode(" 0-36000 49697-0 ")).toBe("36000496970");
  });

  it("expands a UPC-E code to the full UPC-A", () => {
    expect(expandUpcE("04252614")).toBe("042100005264");
    expect(canonicalBarcode("04252614")).toBe("042100005264");
    expect(normalizeBarcode("04252614")).toBe("42100005264");
    expect(normalizeBarcode("042100005264")).toBe("42100005264");
  });

  it("leaves an EAN-8 code alone", () => {
    expect(expandUpcE("96385074")).toBeNull();
    expect(normalizeBarcode("96385074")).toBe("96385074");
  });

  it("is identical in the app and the backend copy", () => {
    for (const code of ["036000496970", "04252614", "96385074", "0773554002027", "abc"]) {
      expect(sharedNormalize(code)).toBe(normalizeBarcode(code));
    }
  });
});

describe("validateBarcode with a missing leading zero", () => {
  it("accepts a UPC typed without its leading zero", () => {
    expect(validateBarcode("36000496970")).toMatchObject({ ok: true, barcode: "036000496970" });
  });

  it("still rejects a short code whose check digit is wrong", () => {
    expect(validateBarcode("36000496971").ok).toBe(false);
  });
});

describe("scan cache", () => {
  function fakeStorage() {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  }

  it("finds a saved scan under any leading-zero form", () => {
    const storage = fakeStorage();
    writeCachedScan("036000496970", { name: "Tissues" }, storage);
    expect(readCachedScan("0036000496970", storage)).toEqual({ name: "Tissues" });
    expect(readCachedScan("036000496971", storage)).toBeNull();
  });

  it("keeps only the last 50 scans", () => {
    const storage = fakeStorage();
    for (let i = 1; i <= SCAN_CACHE_LIMIT + 5; i++) writeCachedScan(String(1000 + i), i, storage);
    expect(readCachedScan("1001", storage)).toBeNull();
    expect(readCachedScan("1005", storage)).toBeNull();
    expect(readCachedScan("1006", storage)).toBe(6);
    expect(readCachedScan(String(1000 + SCAN_CACHE_LIMIT + 5), storage)).toBe(SCAN_CACHE_LIMIT + 5);
  });
});
