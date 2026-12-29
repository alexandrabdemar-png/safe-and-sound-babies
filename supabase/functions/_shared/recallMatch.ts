// Portable recall-matching logic for the check-recalls edge function.
// Framework-agnostic (only `fetch`), so it's unit-testable under Vitest and
// runnable as-is under Deno.
//
// This is a copy, not an import, of the matching approach already proven in
// src/lib/recallCheck.ts (same file the rest of the app's recall pipeline
// uses) — edge functions are a separate deploy target from the main app, so
// cross-directory imports into src/ aren't used here. Keeping the matching
// rule identical is what matters: fuzzy-match against structured identifier
// fields only (title, product name, model, manufacturer), never free-text
// description/hazard fields, because recall notices routinely name sibling
// products specifically to say they're NOT affected ("this recall does not
// include the Pipa, Pipa Lite, or Pipa RX") — naive substring matching
// against that text can't tell the difference from an actual match.

import { possibleRecallMatch, searchTermsWithoutBrand } from "./possibleRecall.ts";

const NOISE_WORDS = new Set([
  "baby",
  "babies",
  "organic",
  "organics",
  "natural",
  "formula",
  "bottle",
  "infant",
  "toddler",
  "child",
  "children",
  "safe",
  "safety",
  "the",
  "and",
  "for",
  "with",
  "a",
  "an",
  "of",
  "in",
  "on",
  "at",
  "new",
  "brand",
  "inc",
  "llc",
  "ltd",
  "co",
  "set",
  "pack",
  "size",
  "model",
  // Store-listing descriptors. Product names picked from search or a barcode
  // lookup are retail titles ("Munchkin 360 Cloud High Chair, Grey, 2 Count"),
  // and recall notices almost never repeat the color or pack size. Since every
  // remaining word must appear in the notice, keeping these made a real
  // recall slip past. Over-alerting beats a missed recall here.
  "black", "white", "grey", "gray", "pink", "blue", "green", "red", "yellow",
  "purple", "beige", "tan", "navy", "teal", "coral", "mint", "ivory", "cream",
  "charcoal", "silver", "gold", "brown", "orange", "multicolor", "color", "colour",
  "count", "ct", "pk", "pc", "pcs", "piece", "pieces", "oz", "ounce", "ounces",
  "ml", "lb", "lbs", "each", "assorted",
  // Common short stopwords — needed now that the minimum token length is 2
  // (see below) instead of 3, so short-but-meaningful tokens like model
  // suffixes ("RX", "LX") survive without also letting ordinary short
  // English words through as "meaningful" tokens.
  "to",
  "is",
  "it",
  "we",
  "us",
  "by",
  "or",
  "as",
  "be",
  "if",
  "so",
  "no",
  "up",
  "my",
  "he",
]);

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Very small plural normalizer — recall text is almost always plural
 * ("Pacifiers", "Car Seats", "Pouches") while a user's own product name is
 * usually singular ("Pacifier", "Pouch"). Not a real stemmer, just enough
 * that this common, legitimate wording difference doesn't count as a token
 * "not matching".
 *
 * Strips a trailing "s" and then a trailing "e" so both spellings collapse to
 * the same stem: bottles→bottle→bottl and bottle→bottl; pouches→pouche→pouch
 * and pouch→pouch. (An earlier "-es" one-step strip mapped bottles→bottl but
 * left bottle→bottle, so a recalled "Bottles" never matched a "Bottle".)
 */
function stem(word: string): string {
  let w = word;
  if (w.length > 3 && w.endsWith("s")) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}


// The scan compares every product with every notice, so the same notice is
// split into words once per product. Splitting it afresh each time used about
// 2 s of CPU for 100 products and got scans killed by the worker's limit.
const TEXT_TOKEN_CACHE_MAX = 2_000;
const textTokenCache = new Map<string, Set<string>>();
function recallTextTokens(text: string): Set<string> {
  let tokens = textTokenCache.get(text);
  if (!tokens) {
    if (textTokenCache.size >= TEXT_TOKEN_CACHE_MAX) textTokenCache.clear();
    tokens = new Set(tokenize(text).map(stem));
    textTokenCache.set(text, tokens);
  }
  return tokens;
}

export function fuzzyMatchProduct(productName: string, recallText: string): boolean {
  // Word-boundary set, not a raw string — checking token membership here
  // (rather than `text.includes(token)`) is what stops a short token from
  // matching as a *substring* of an unrelated word. Regression: a product
  // named "Beech-Nut" tokenizes to ["beech", "nut"], and a completely
  // unrelated recall for "Grizzlies Granola... Beechwood Trail Mix...
  // Undeclared Peanuts" contains "beech" (inside "Beechwood") and "nut"
  // (inside "Peanuts") as pure substrings, with neither word actually
  // present — substring matching flagged that recall against Beech-Nut
  // baby food, a false positive with no real connection between the
  // products. Matching on whole tokens instead closes this off.
  const textTokens = recallTextTokens(recallText);

  const tokens = [
    ...new Set(
      tokenize(productName)
        // Minimum length 2 (not 3) so short distinguishing suffixes like a
        // trim-level code ("RX", "LX") aren't silently dropped — dropping
        // exactly this kind of token is what let a sibling-product false
        // positive slip through in an earlier version of this matcher (see
        // the Pipa RX regression test above).
        .filter((w) => w.length >= 2 && !NOISE_WORDS.has(w))
        .map(stem),
    ),
  ];

  if (tokens.length === 0) return recallText.toLowerCase().includes(productName.toLowerCase().trim());
  if (tokens.length === 1) return textTokens.has(tokens[0]);

  // Every meaningful token must appear (modulo the plural normalization
  // above) — not just a majority. A prior "75% of tokens for longer names"
  // rule let a product name whose non-brand words happen to be common food/
  // descriptor terms (e.g. a flavor like "Blueberry Apple") pass against a
  // completely unrelated recall that just happens to mention the same
  // generic words in its own ingredient list, with the actual distinguishing
  // token (the brand) never appearing at all — reported bug: "Beech Nut
  // Blueberry Apple" false-matched an unrelated "Grizzlies" trail mix recall
  // on "blueberry"/"apple" alone. Requiring every token closes that off
  // while the plural normalization above still lets real wording
  // differences (recall text says "Pacifiers", product says "Pacifier")
  // through. This also still catches the "Pipa" vs "Pipa RX" sibling-
  // product case — "rx" never appears at all, plural or not.
  return tokens.every((t) => textTokens.has(t));
}

function meaningfulTokens(s: string): string[] {
  return [
    ...new Set(
      tokenize(s)
        .filter((w) => w.length >= 2 && !NOISE_WORDS.has(w))
        .map(stem),
    ),
  ];
}

export type RecallProductIdentity = {
  name: string;
  brand?: string | null;
  model?: string | null;
  /** Lets a bare "Nestig" saved under Crib be compared with crib recalls. */
  category?: string | null;
};

/**
 * Match a saved product against a recall notice's identity text.
 *
 * First the strict rule (every word present). If that fails and the product
 * has a brand, a brand-anchored rule applies: the notice must name the brand,
 * every model code (the model field, and any word with a digit or of two
 * letters such as "RX") must appear, and at least three of the remaining
 * descriptive words, and 60% of them, must appear.
 *
 * Why: parents name products their own way. "SHEIN Silicone Magnetic Sensory
 * Ball / Baby Teether" never matched CPSC's "SHEIN ... Recalls Magnetic Balls
 * (Magnetic Sensory Fidget Ball Sets)" because "silicone" and "teether" are
 * not in the notice. The brand and code requirements keep the earlier
 * guarantees: an unrelated brand never matches on shared generic words, and
 * "Pipa RX" still does not match a "Pipa" recall.
 *
 * Last, possibleRecallMatch catches vague entries (same company and kind of
 * product), so a parent is asked to check their model instead of missing it.
 */
export function productMatchesRecall(p: RecallProductIdentity, recallText: string): boolean {
  return namedInRecall(p, recallText) || possibleRecallMatch(p, recallText);
}

function namedInRecall(p: RecallProductIdentity, recallText: string): boolean {
  const full = [p.name, p.brand ?? "", p.model ?? ""].filter(Boolean).join(" ");
  if (fuzzyMatchProduct(full, recallText)) return true;

  const brandTokens = meaningfulTokens(p.brand ?? "");
  if (brandTokens.length === 0) return false;
  const textTokens = recallTextTokens(recallText);
  if (!brandTokens.every((t) => textTokens.has(t))) return false;

  const modelTokens = new Set(meaningfulTokens(p.model ?? ""));
  const rest = meaningfulTokens(`${p.name} ${p.model ?? ""}`).filter((t) => !brandTokens.includes(t));
  const isCode = (t: string) => modelTokens.has(t) || /\d/.test(t) || t.length <= 2;
  if (!rest.filter(isCode).every((t) => textTokens.has(t))) return false;

  const words = rest.filter((t) => !isCode(t));
  const hits = words.filter((t) => textTokens.has(t)).length;
  return hits >= 3 && hits / words.length >= 0.6;
}

/**
 * CPSC search URLs for a product. CPSC ignores an unknown `Keyword` parameter
 * and answers with its whole 28 MB recall history, which timed out, so every
 * check came back empty. `RecallTitle` and `ProductName` are real filters:
 * search them for the brand, or for the likely brand and the two longest words
 * of the name when there is no brand.
 */
export function cpscSearchUrls(name: string, brand?: string | null): string[] {
  const b = (brand ?? "").trim();
  let terms: string[];
  if (b) terms = [b];
  else {
    const words = searchTermsWithoutBrand(name);
    terms = words.length ? words : [name.trim()];
  }
  const base = "https://www.saferproducts.gov/RestWebServices/Recall?format=json";
  return terms.flatMap((t) => [
    `${base}&RecallTitle=${encodeURIComponent(t)}`,
    `${base}&ProductName=${encodeURIComponent(t)}`,
  ]);
}

export type RecallHit = {
  source: "cpsc" | "nhtsa";
  id: string;
  title: string;
  reason: string;
  url: string;
  recallDate: string | null;
};

async function fetchJson(fetchImpl: typeof fetch, url: string): Promise<unknown | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return null;
      return await res.json();
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    return null;
  }
}

type CpscRecallRaw = {
  RecallID?: number | string;
  RecallNumber?: string;
  Title?: string;
  RecallHeading?: string;
  URL?: string;
  RecallDate?: string;
  Products?: Array<{ Name?: string; Model?: string; Type?: string }>;
  Manufacturers?: Array<{ Name?: string }>;
  Importers?: Array<{ Name?: string }>;
  Distributors?: Array<{ Name?: string }>;
  Hazards?: Array<{ Name?: string }>;
};

/** The fields of a CPSC notice that name the recalled product and its company. */
export function cpscIdentityText(r: CpscRecallRaw): string {
  return [
    r.Title ?? r.RecallHeading ?? "",
    ...(r.Products ?? []).flatMap((p) => [p.Name ?? "", p.Model ?? "", p.Type ?? ""]),
    ...(r.Manufacturers ?? []).map((m) => m.Name ?? ""),
    ...(r.Importers ?? []).map((m) => m.Name ?? ""),
    ...(r.Distributors ?? []).map((m) => m.Name ?? ""),
  ].join(" ");
}

export async function checkCpscRecalls(
  productName: string,
  fetchImpl: typeof fetch,
  brand: string | null = null,
  category: string | null = null,
): Promise<RecallHit[]> {
  const pages = await Promise.all(
    cpscSearchUrls(productName, brand).map((url) => fetchJson(fetchImpl, url)),
  );
  const seen = new Set<string>();
  const data: CpscRecallRaw[] = [];
  for (const page of pages) {
    if (!Array.isArray(page)) continue;
    for (const r of page as CpscRecallRaw[]) {
      const key = String(r.RecallID ?? r.RecallNumber ?? r.Title ?? "");
      if (seen.has(key)) continue;
      seen.add(key);
      data.push(r);
    }
  }

  return data
    .filter((r) => productMatchesRecall({ name: productName, brand, category }, cpscIdentityText(r)))
    .slice(0, 5)
    .map((r) => ({
      source: "cpsc" as const,
      id: String(r.RecallID ?? r.RecallNumber ?? Math.random()),
      title: r.Title ?? r.RecallHeading ?? "CPSC Recall",
      reason:
        r.Hazards?.map((h) => h.Name)
          .filter(Boolean)
          .join("; ") || "See the official recall notice for hazard details.",
      url: r.URL ?? "https://www.saferproducts.gov",
      recallDate: r.RecallDate ?? null,
    }));
}

type NhtsaRecallRaw = {
  nhtsa_campaign_number?: string;
  campaign_number?: string;
  component?: string;
  manufacturer?: string;
  consequence_summary?: string;
  report_received_date?: string;
};

// Category names that trigger the NHTSA check, in addition to always
// checking when the text itself mentions a car seat / child restraint.
const CAR_SEAT_HINT = /car ?seat|child restraint|booster seat/i;

/**
 * NHTSA's child-restraint recall data (unlike CPSC's) doesn't include a
 * reliable structured model-name field — `component` is a generic string
 * like "CHILD SEAT", not "KeyFit 30". Requiring a full product-name match
 * against that generic text (the same rule CPSC uses) would mean this
 * almost never matches anything, silently defeating the point of checking
 * NHTSA at all. So this matches at brand/manufacturer level instead — a
 * hit means "this manufacturer has an active NHTSA child-seat recall",
 * not "this exact model is confirmed affected". The caller should present
 * that distinction to the parent (see the `reason` text below) rather than
 * implying model-level precision the underlying data doesn't support.
 */
export async function checkNhtsaRecalls(
  productName: string,
  brand: string | null,
  fetchImpl: typeof fetch,
): Promise<RecallHit[]> {
  if (!brand) return [];
  const url =
    "https://data.transportation.gov/resource/aqh3-3rri.json" +
    `?$q=${encodeURIComponent(brand)}&$limit=10&$order=report_received_date%20DESC`;
  const data = (await fetchJson(fetchImpl, url)) as NhtsaRecallRaw[] | null;
  if (!Array.isArray(data)) return [];

  const brandLower = brand.toLowerCase();
  return data
    .filter((r) => (r.manufacturer ?? "").toLowerCase().includes(brandLower))
    .slice(0, 5)
    .map((r) => {
      const campaign = r.nhtsa_campaign_number ?? r.campaign_number ?? null;
      return {
        source: "nhtsa" as const,
        id: campaign ?? `${r.manufacturer ?? "nhtsa"}-${r.component ?? Math.random()}`,
        title: r.component ? `${r.manufacturer ?? "Recall"} — ${r.component}` : "NHTSA Recall",
        reason:
          `${r.manufacturer ?? "This manufacturer"} has an active NHTSA recall for "${productName}"-type products. ` +
          "Confirm your exact model/date range against the official notice — NHTSA's feed doesn't specify individual model names.",
        url: campaign
          ? `https://www.nhtsa.gov/recalls?nhtsaId=${encodeURIComponent(campaign)}`
          : "https://www.nhtsa.gov/recalls",
        recallDate: r.report_received_date ?? null,
      };
    });
}

export type CheckRecallsResult = {
  recalled: boolean;
  recalls: RecallHit[];
};

export async function checkRecalls(
  productName: string,
  brand: string | null,
  category: string | null,
  fetchImpl: typeof fetch,
): Promise<CheckRecallsResult> {
  const shouldCheckNhtsa =
    category === "car_seat" ||
    CAR_SEAT_HINT.test(`${productName} ${brand ?? ""} ${category ?? ""}`);

  const [cpscHits, nhtsaHits] = await Promise.all([
    checkCpscRecalls(productName, fetchImpl, brand, category),
    shouldCheckNhtsa ? checkNhtsaRecalls(productName, brand, fetchImpl) : Promise.resolve([]),
  ]);

  const recalls = [...cpscHits, ...nhtsaHits];
  return { recalled: recalls.length > 0, recalls };
}
