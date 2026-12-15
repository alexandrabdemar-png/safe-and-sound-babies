// One definition of "the same barcode" for the whole app. Scanners, uploads
// and typed entries disagree about leading zeros (a 12-digit UPC-A is also a
// 13-digit EAN with a "0" in front) and about short UPC-E codes, so every
// comparison goes through normalizeBarcode.
//
// Copy of supabase/functions/_shared/normalizeBarcode.ts, mirrored by the SQL function
// public.normalize_barcode (which fills product_catalog.barcode_normalized);
// keep all three in step — src/lib/normalizeBarcode.test.ts checks the two
// TypeScript copies agree.

/** Standard UPC/EAN mod-10 check: weights 3,1 alternating from the right. */
export function barcodeCheckDigitOk(digits: string): boolean {
  if (!/^\d{2,}$/.test(digits)) return false;
  let sum = 0;
  let weight = 3;
  for (let i = digits.length - 2; i >= 0; i--) {
    sum += Number(digits.charAt(i)) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10 === Number(digits.charAt(digits.length - 1));
}

/**
 * Expands an 8-digit UPC-E code to its 12-digit UPC-A form, or returns null
 * when the 8 digits are not a UPC-E code (EAN-8 is also 8 digits long).
 */
export function expandUpcE(digits: string): string | null {
  if (!/^[01]\d{7}$/.test(digits)) return null;
  const ns = digits.charAt(0);
  const m = digits.slice(1, 7);
  const last = m.charAt(5);
  let body: string;
  if (last === "0" || last === "1" || last === "2") {
    body = `${m.slice(0, 2)}${last}0000${m.slice(2, 5)}`;
  } else if (last === "3") {
    body = `${m.slice(0, 3)}00000${m.slice(3, 5)}`;
  } else if (last === "4") {
    body = `${m.slice(0, 4)}00000${m.charAt(4)}`;
  } else {
    body = `${m.slice(0, 5)}0000${last}`;
  }
  const upcA = `${ns}${body}${digits.charAt(7)}`;
  if (!barcodeCheckDigitOk(upcA)) return null;
  // Valid as both: "0…" EAN-8 numbers are store-internal, so read as UPC-E.
  if (ns !== "0" && barcodeCheckDigitOk(digits)) return null;
  return upcA;
}

/** Digits only, with a UPC-E code expanded; leading zeros are kept. */
export function canonicalBarcode(code: string): string {
  const digits = (code ?? "").replace(/\D/g, "");
  return digits.length === 8 ? (expandUpcE(digits) ?? digits) : digits;
}

/**
 * The form barcodes are compared in: digits only, UPC-E expanded to UPC-A,
 * leading zeros removed. 036000496970, 0036000496970 and 00036000496970 all
 * give 36000496970.
 */
export function normalizeBarcode(code: string): string {
  return canonicalBarcode(code).replace(/^0+/, "");
}
