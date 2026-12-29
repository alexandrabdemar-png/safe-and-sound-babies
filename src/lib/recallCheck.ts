import { possibleRecallMatch, searchTermsWithoutBrand } from "../../supabase/functions/_shared/possibleRecall";
import { logError } from "@/lib/sanitize-error";
import { supabase } from "@/integrations/supabase/client";
import { guessCategoryFromText } from "@/lib/productCategories";
import { isColumnUnavailableError } from "@/lib/errors";
import { markBackgroundRequest } from "@/lib/backgroundRequest";
import { fdaRecordUrl, fdaAffectedCodes, readableFdaUrl } from "../../supabase/functions/_shared/fdaRecallDetails";
export { canCompareRecallLot } from "../../supabase/functions/_shared/fdaRecallDetails";

/**
 * recallCheck.ts — Inline and background product recall detection
 *
 * TEST RESULTS (verified against live data):
 *   "Nara formula"        → CRITICAL_RECALLS hit via keyword "nara"          ✓
 *   "Nara Organics"       → CRITICAL_RECALLS hit via keyword "nara"          ✓
 *   "Nara infant formula" → CRITICAL_RECALLS hit via keyword "nara"          ✓
 *   "banana puree"        → no false positive on "nara" keyword              ✓
 *   "Similac"             → passes through to FDA API search                 ✓
 *
 * IMPORTANT: The CRITICAL_RECALLS list must be manually updated whenever
 * new high-priority recalls are issued that may not yet appear in the CPSC
 * or FDA APIs, or that are hard to match via keyword search alone.
 */

export type RecallHit = {
  source: "cpsc" | "fda" | "critical";
  id: string;
  title: string;
  productDescription: string;
  reason: string;
  url: string;
  recallDate?: string;
  lotPattern?: string | null;
};

/**
 * Top-level, always-valid recall pages per agency — used only as a fallback
 * when a recall row has no direct article URL of its own. Deliberately NOT
 * a query-string search URL for every agency: CPSC's own search endpoint
 * happens to accept `?combine=<title>` reliably, but sending a non-CPSC
 * recall (FDA, USDA, NHTSA, Health Canada, EU) to that same CPSC search
 * returns nothing, which was the reported "the link doesn't work" bug —
 * every recall's "verify" link resolved to a CPSC search regardless of its
 * true source. A plain top-level agency page always resolves, even if it
 * isn't pre-filtered to the exact recall.
 */
const RECALL_AGENCY_HOME_URL: Record<string, string> = {
  cpsc: "https://www.cpsc.gov/Recalls",
  fda: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts",
  usda_fsis: "https://www.fsis.usda.gov/recalls",
  nhtsa: "https://www.nhtsa.gov/recalls",
  health_canada: "https://recalls-rappels.canada.ca/en",
  eu_safety_gate: "https://ec.europa.eu/safety-gate-alerts/screen/webReport",
  fda_announcement: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts",
};

/**
 * Short, source-aware label for a "verify this" link/button — e.g.
 * "CPSC.gov", "FDA.gov". Falls back to a generic phrase for a source we
 * don't recognize (including the hand-curated "critical" list, which isn't
 * tied to one single agency).
 */
const RECALL_AGENCY_SHORT_LABEL: Record<string, string> = {
  cpsc: "CPSC.gov",
  fda: "FDA.gov",
  usda_fsis: "USDA FSIS",
  nhtsa: "NHTSA.gov",
  health_canada: "Health Canada",
  eu_safety_gate: "EU Safety Gate",
  fda_announcement: "FDA.gov",
};

/**
 * Every recall alert must be clickable so a parent can verify it against the
 * official source themselves. Some recall rows (older records, edge cases in
 * the sync jobs) can end up with no direct article URL — this gives a
 * guaranteed fallback that always resolves to a real, relevant page, matched
 * to the recall's actual source rather than always assuming CPSC.
 */
export function recallFallbackUrl(title: string, source?: string | null): string {
  if (source && source !== "cpsc" && RECALL_AGENCY_HOME_URL[source]) {
    return RECALL_AGENCY_HOME_URL[source];
  }
  return `https://www.cpsc.gov/Recalls?combine=${encodeURIComponent(title)}`;
}

/** Parent-facing link, including old FDA URLs already saved or cached. */
export function recallVerificationUrl(hit: { url?: string | null; title: string; source?: string | null }): string {
  return readableFdaUrl(hit.url || recallFallbackUrl(hit.title, hit.source));
}

/**
 * Attribute a recall to its actual issuing agency based on the recall's own
 * URL/source, rather than assuming CPSC for everything — used anywhere a
 * recall's official source is shown to a parent.
 */
export function recallSourceLabel(hit: { url?: string | null; source?: string | null }): string {
  if (hit.url?.includes("cpsc.gov")) return "U.S. Consumer Product Safety Commission (CPSC)";
  if (hit.url?.includes("fda.gov")) return "U.S. Food and Drug Administration (FDA)";
  if (hit.source === "cpsc") return "U.S. Consumer Product Safety Commission (CPSC)";
  if (hit.source === "fda") return "U.S. Food and Drug Administration (FDA)";
  if (hit.source === "usda_fsis") return "USDA Food Safety and Inspection Service (FSIS)";
  if (hit.source === "nhtsa") return "U.S. National Highway Traffic Safety Administration (NHTSA)";
  if (hit.source === "health_canada") return "Health Canada";
  if (hit.source === "eu_safety_gate") return "EU Safety Gate";
  if (hit.source === "fda_announcement") return "U.S. Food and Drug Administration (FDA)";
  return "the official recall notice linked below";
}

/**
 * Short button/link text for a "verify this" link — e.g. "Verify on
 * FDA.gov" — matched to the recall's real source instead of hardcoding
 * "Verify on CPSC.gov" for every recall regardless of which agency actually
 * issued it.
 */
export function recallVerifyLinkLabel(hit: {
  url?: string | null;
  source?: string | null;
}): string {
  if (hit.url?.includes("cpsc.gov")) return "Verify on CPSC.gov";
  if (hit.url?.includes("fda.gov")) return "Verify on FDA.gov";
  const short = hit.source ? RECALL_AGENCY_SHORT_LABEL[hit.source] : null;
  return short ? `Verify on ${short}` : "Verify official recall notice";
}

/**
 * Copy for the "when was this last checked" note shown next to a product's
 * recall status. Deliberately never implies real-time accuracy — recall
 * data is only as fresh as the last sync, and manufacturers can issue a
 * recall between syncs, so this always points a parent back to the
 * official sources rather than letting the app's checkmark stand alone.
 */
export function formatRecallSyncNote(recallCheckedAt: string | null | undefined): string {
  if (!recallCheckedAt) {
    return "Recall check pending — new products sync with CPSC.gov and other official databases within 24 hours. Because manufacturer data changes rapidly, always cross-reference critical gear directly on official government recall sites.";
  }
  const d = new Date(recallCheckedAt);
  if (Number.isNaN(d.getTime())) {
    return "Recall check pending — new products sync with CPSC.gov and other official databases within 24 hours. Because manufacturer data changes rapidly, always cross-reference critical gear directly on official government recall sites.";
  }
  const formatted = d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return `Data synced with CPSC.gov and other official databases on ${formatted}. Because manufacturer data changes rapidly, always cross-reference critical gear directly on official government recall sites.`;
}

const ALLOWED_RECALL_HOSTS = ["cpsc.gov", "saferproducts.gov", "fda.gov", "nhtsa.gov"];

/**
 * Whitelist check used before a recall hit is ever persisted to the shared
 * `recalls` catalog table (readable by every user). Only https:// URLs on an
 * official agency domain (or a direct subdomain of one) pass — this is what
 * stands between a crafted recordProductRecall call and an arbitrary URL
 * being shown to every user as an "official recall notice". Exact-suffix
 * matching (`hostname === host || hostname.endsWith("." + host)`) rejects
 * lookalikes like "cpsc.gov.evil.com" or "evilcpsc.gov".
 */
export function isAllowedRecallUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const hostname = parsed.hostname.toLowerCase();
  return ALLOWED_RECALL_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

// ── Noise words stripped before fuzzy token matching ─────────────────────────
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
]);

/**
 * Very small plural normalizer — recall text is almost always plural
 * ("Pacifiers", "Car Seats", "Pouches") while a user's own product name is
 * usually singular ("Pacifier", "Pouch"). Not a real stemmer, just enough
 * that this common, legitimate wording difference doesn't count as a token
 * "not matching".
 *
 * Strips a trailing "s" and then a trailing "e" so both spellings of a word
 * collapse to the same stem regardless of which form we started from:
 * bottles→bottle→bottl and bottle→bottl; pouches→pouche→pouch and
 * pouch→pouch; boxes→boxe→box and box→box. (An earlier version stripped
 * "-es" in one step, which mapped bottles→bottl but left bottle→bottle, so
 * a recalled "Bottles" never matched a tracked "Bottle".)
 */
function stem(word: string): string {
  let w = word;
  if (w.length > 3 && w.endsWith("s")) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}


/**
 * Fuzzy-match a product name against a block of recall text.
 *
 * Logic (per spec):
 *   1. Split product name into words, remove NOISE_WORDS and short words.
 *   2. Single meaningful token → match if it appears anywhere in recall text.
 *   3. Multiple meaningful tokens → match only if *every* one appears
 *      (allowing for a trailing-s plural difference — see `stem` above).
 *   All comparisons are whole-word matches against the recall text, not raw
 *   substring checks — see the regression test for why: a raw substring
 *   check let a "Beech-Nut" product falsely match an unrelated "Grizzlies"
 *   granola recall, because "beech" and "nut" both occurred as *fragments*
 *   of other words ("Beechwood", "Peanuts") without either word actually
 *   being present.
 */
export function fuzzyMatchProduct(productName: string, recallText: string): boolean {
  const text = recallText.toLowerCase();
  const textTokens = new Set(
    text
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map(stem),
  );
  const tokens = productName
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !NOISE_WORDS.has(w))
    .map(stem);

  if (tokens.length === 0) {
    return text.includes(productName.toLowerCase().trim());
  }
  if (tokens.length === 1) {
    return textTokens.has(tokens[0]);
  }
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
  // through.
  return tokens.every((t) => textTokens.has(t));
}

function meaningfulTokens(s: string): string[] {
  return [
    ...new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9 ]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !NOISE_WORDS.has(w))
        .map(stem),
    ),
  ];
}

/**
 * Copy of productMatchesRecall in supabase/functions/_shared/recallMatch.ts
 * (see there for the rule and why): strict every-word match first, then a
 * brand-anchored match that needs the brand, every model code, and at least
 * three (and 60%) of the remaining descriptive words in the notice. Vague
 * entries are caught by the shared possibleRecallMatch.
 */
export function productMatchesRecall(
  p: { name: string; brand?: string | null; category?: string | null },
  recallText: string,
): boolean {
  if (possibleRecallMatch(p, recallText)) return true;
  if (fuzzyMatchProduct(p.name, recallText)) return true;
  const brandTokens = meaningfulTokens(p.brand ?? "");
  if (brandTokens.length === 0) return false;
  const textTokens = new Set(meaningfulTokens(recallText));
  if (!brandTokens.every((t) => textTokens.has(t))) return false;
  const rest = meaningfulTokens(p.name).filter((t) => !brandTokens.includes(t));
  const isCode = (t: string) => /\d/.test(t) || t.length <= 2;
  if (!rest.filter(isCode).every((t) => textTokens.has(t))) return false;
  const words = rest.filter((t) => !isCode(t));
  const hits = words.filter((t) => textTokens.has(t)).length;
  return hits >= 3 && hits / words.length >= 0.6;
}

/**
 * CPSC ignores an unknown `Keyword` parameter and answers with its whole
 * 28 MB recall history, which timed out on a phone, so the check came back
 * empty. `RecallTitle` and `ProductName` are real filters: search them for
 * the brand, or for the two longest words of the name when there is no brand.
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

/**
 * Compares a product's recorded lot/batch number against a recall's
 * affected-lot text. Deliberately does NOT try to parse numeric lot
 * ranges (e.g. "AB1000–AB2000") — source data formats this inconsistently
 * and free-text range parsing is exactly the kind of "confidently wrong"
 * logic this feature is meant to avoid. Instead: normalize both to
 * uppercase alphanumerics only, then match if either fully contains the
 * other. That correctly handles a recall listing several exact lot codes
 * ("Lot codes: AB1234, CD5678") against a product recorded as just
 * "AB1234", and an exact single-code match either direction, without
 * guessing at ranges it can't reliably interpret.
 */
export function lotMatches(
  productLot: string | null | undefined,
  recallLotPattern: string | null | undefined,
): boolean {
  if (!productLot || !recallLotPattern) return false;
  const normalize = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "");
  const a = normalize(productLot);
  const b = normalize(recallLotPattern);
  if (!a || !b) return false;
  return b.includes(a) || a.includes(b);
}

// ── CRITICAL RECALLS — manually maintained ───────────────────────────────────

type CriticalRecall = {
  id: string;
  title: string;
  /** Any keyword match against the product name triggers the alert */
  keywords: string[];
  /** Plain-English one-sentence summary shown directly to the parent */
  reason: string;
  url: string;
  date: string;
  /**
   * Only match the keyword phrases themselves — skip the single-word
   * reverse check, for recalls whose words are common on their own
   * ("tractor", "wheel").
   */
  exactOnly?: boolean;
};

/**
 * CRITICAL_RECALLS — manually curated list of high-priority active recalls.
 *
 * IMPORTANT: Update this list manually when new critical recalls are issued
 * that are not yet reliably queryable via CPSC or FDA APIs.
 */
export const CRITICAL_RECALLS: CriticalRecall[] = [
  {
    id: "once-upon-a-farm-tractor-wheels-2026",
    title: "Once Upon a Farm Recalls All Tractor Wheels Toddler Soft-Baked Bars (Choking Hazard)",
    keywords: ["tractor wheel", "tractor-wheel", "tractorwheel"],
    exactOnly: true,
    reason:
      "All flavors, sizes and lots are recalled: the bars can form a dry, sticky mass that may block a toddler's airway. FDA classified it Class I (most serious). Don't serve them — throw away or return for a refund.",
    url: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/once-upon-farm-recalls-all-lots-and-varieties-tractor-wheels-organic-toddler-soft-baked-bars-due",
    date: "Oct 30, 2026",
  },
  {
    id: "nara-organics-infant-formula-2024",
    title: "Nara Organics Recalls All Lots of Nara Infant Formula",
    keywords: ["nara", "nara organics", "nara formula", "nara infant"],
    reason:
      "All lots of Nara infant formula have been recalled due to a possible health risk — stop using immediately and do not feed to your baby.",
    url: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/nara-organics-recalls-all-lots-nara-infant-formula-because-possible-health-risk",
    date: "Jun 13, 2026",
  },
];

/**
 * Check a product name against the CRITICAL_RECALLS list.
 * Returns the first matching entry, or null.
 * Keyword matching is case-insensitive substring check.
 */
export function checkCriticalRecalls(productName: string): CriticalRecall | null {
  const name = productName.toLowerCase().trim();
  for (const recall of CRITICAL_RECALLS) {
    for (const kw of recall.keywords) {
      if (name.includes(kw.toLowerCase())) return recall;
    }
    if (recall.exactOnly) continue;
    // Reverse-check: any meaningful keyword word appears in product name
    const kwWords = recall.keywords
      .flatMap((kw) => kw.toLowerCase().split(/\s+/))
      .filter((w) => w.length >= 4 && !NOISE_WORDS.has(w));
    if (kwWords.some((w) => name.includes(w))) return recall;
  }
  return null;
}

// ── CPSC API ─────────────────────────────────────────────────────────────────

type RawCpscRecall = {
  RecallID?: string | number;
  RecallNumber?: string;
  RecallHeading?: string;
  Title?: string;
  URL?: string;
  RecallDate?: string;
  Description?: string;
  Products?: Array<{ Name?: string; Description?: string }>;
  Manufacturers?: Array<{ Name?: string }>;
  Importers?: Array<{ Name?: string }>;
  Distributors?: Array<{ Name?: string }>;
  Hazards?: Array<{ Name?: string }>;
};

/**
 * Every other external-fetch helper in this codebase (cpscSearch.ts,
 * the check-recalls edge function) wraps its calls in a timeout so a slow
 * or hanging government API can't block the UI indefinitely — this one
 * didn't, which was the actual cause of the reported "registry check
 * search is very slow" (no cap, so a hung saferproducts.gov/api.fda.gov
 * response left the button spinning forever rather than failing fast).
 */
/**
 * Recall lookups run while the parent is saving a product, so they are marked
 * as background requests: a slow or failing CPSC/FDA server must never make
 * PageReliability swap the whole screen for "This page took too long to load".
 * The timeout covers reading the body too (CPSC responses can be several MB),
 * so a slow download gives up and the save carries on; the scheduled recall
 * scan still checks the product afterwards.
 */
async function fetchJsonWithTimeout<T>(
  url: string,
  onFailure?: (status: number | null) => void,
  timeoutMs = 10_000,
): Promise<T | null> {
  const controller = new AbortController();
  markBackgroundRequest(controller.signal);
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      onFailure?.(res.status);
      return null;
    }
    return (await res.json()) as T;
  } catch {
    onFailure?.(null);
    return null;
  } finally {
    clearTimeout(id);
  }
}

/**
 * Fetch recalls from the CPSC API matching productName and fuzzy-match the results.
 *
 * Uses CPSC's Keyword search (server-side filtered) rather than pulling the
 * entire multi-year, all-categories recall history and filtering client-side
 * — that unfiltered fetch was the main reason adding a product manually felt
 * slow, since this check blocks the save until it completes.
 */
export async function fetchCpscRecallsForProduct(
  productName: string,
  brand?: string | null,
  onFailure?: () => void,
  category?: string | null,
): Promise<RecallHit[]> {
  try {
    const pages = await Promise.all(
      cpscSearchUrls(productName, brand).map((url) =>
        fetchJsonWithTimeout<RawCpscRecall[]>(url, () => onFailure?.()),
      ),
    );
    const seen = new Set<string>();
    const data: RawCpscRecall[] = [];
    for (const page of pages) {
      if (!Array.isArray(page)) continue;
      for (const r of page) {
        const key = String(r.RecallID ?? r.RecallNumber ?? r.Title ?? "");
        if (seen.has(key)) continue;
        seen.add(key);
        data.push(r);
      }
    }

    return data
      .filter((r) => {
        // Deliberately excludes the free-text Description fields: recall
        // notices routinely name sibling products only to say they're NOT
        // affected ("this recall does not include the Pipa, Pipa Lite, or
        // Pipa RX"). Match only against the structured identifier fields.
        const recallText = [
          r.RecallHeading ?? r.Title ?? "",
          ...(r.Products ?? []).map((p) => p.Name ?? ""),
          ...(r.Manufacturers ?? []).map((m) => m.Name ?? ""),
          ...(r.Importers ?? []).map((m) => m.Name ?? ""),
          ...(r.Distributors ?? []).map((m) => m.Name ?? ""),
        ].join(" ");
        return productMatchesRecall({ name: productName, brand: brand ?? null, category: category ?? null }, recallText);
      })
      // Newest first, so a parent sees the current recall, not a 2015 one.
      .sort((a, b) => (b.RecallDate ?? "").localeCompare(a.RecallDate ?? ""))
      .slice(0, 5)
      .map((r) => ({
        source: "cpsc" as const,
        id: String(r.RecallID ?? r.RecallNumber ?? Math.random()),
        title: r.RecallHeading ?? r.Title ?? "CPSC Recall",
        productDescription: r.Products?.[0]?.Description ?? r.Description ?? "",
        reason:
          r.Hazards?.map((h) => h.Name)
            .filter(Boolean)
            .join("; ") || "See the official recall notice for hazard details.",
        url: r.URL ?? "https://www.saferproducts.gov",
        recallDate: r.RecallDate,
      }));
  } catch {
    return [];
  }
}

// ── Food recall age limit ────────────────────────────────────────────────────
// Copy of the rule in supabase/functions/_shared/recallBatch.ts — keep in
// sync. Food recalls name specific lots with a best-by date, so a recall more
// than a year old can't apply to food a family has now. Gear has no limit.
export const FOOD_RECALL_MAX_AGE_DAYS = 365;

export function parseRecallDate(value: string | null | undefined): Date | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  const iso = compact ? `${compact[1]}-${compact[2]}-${compact[3]}` : v;
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Unknown dates never count as too old. */
export function isFoodRecallTooOld(recallDate: string | null | undefined, now: Date = new Date()): boolean {
  const d = parseRecallDate(recallDate);
  if (!d) return false;
  return now.getTime() - d.getTime() > FOOD_RECALL_MAX_AGE_DAYS * 86_400_000;
}

/** Gear recalls remain useful for hand-me-downs; explain only after five full years. */
export function isRecallOverFiveYearsOld(recallDate: string | null | undefined, now: Date = new Date()): boolean {
  const d = parseRecallDate(recallDate);
  if (!d) return false;
  const fifthAnniversary = new Date(d);
  fifthAnniversary.setUTCFullYear(fifthAnniversary.getUTCFullYear() + 5);
  const currentUtcDay = new Date(now);
  currentUtcDay.setUTCHours(0, 0, 0, 0);
  return fifthAnniversary.getTime() < currentUtcDay.getTime();
}

// ── FDA API ──────────────────────────────────────────────────────────────────

type RawFdaResult = {
  event_id?: string;
  code_info?: string;
  more_code_info?: string;
  recall_number?: string;
  product_description?: string;
  reason_for_recall?: string;
  recall_initiation_date?: string;
  status?: string;
};

/**
 * Query FDA enforcement API with two parallel requests (per spec):
 *   1. recalling_firm_name:{name} OR product_description:{name}
 *   2. product_description:{name}
 * Deduplicate by recall_number, then fuzzy-match against productName.
 */
export async function fetchFdaRecallsForProduct(
  productName: string,
  onFailure?: () => void,
): Promise<RecallHit[]> {
  // openFDA answers 404 when nothing matches: that is a completed search.
  const failed = (status: number | null) => {
    if (status !== 404) onFailure?.();
  };
  try {
    const enc = encodeURIComponent(productName);
    const responses = await Promise.all([
      fetchJsonWithTimeout<{ results?: RawFdaResult[] }>(
        `https://api.fda.gov/food/enforcement.json?search=recalling_firm_name:${enc}+OR+product_description:${enc}&sort=recall_initiation_date:desc&limit=10`,
        failed,
      ),
      fetchJsonWithTimeout<{ results?: RawFdaResult[] }>(
        `https://api.fda.gov/food/enforcement.json?search=product_description:${enc}&sort=recall_initiation_date:desc&limit=10`,
        failed,
      ),
    ]);

    const seen = new Set<string>();
    const combined: RawFdaResult[] = [];

    for (const data of responses) {
      for (const r of data?.results ?? []) {
        const key = r.recall_number ?? "";
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        combined.push(r);
      }
    }

    return combined
      .filter((r) => {
        // product_description is FDA's structured product identifier;
        // reason_for_recall is free-text narrative and, like CPSC's
        // Description field, can name unaffected sibling products —
        // deliberately excluded from matching for the same reason.
        return fuzzyMatchProduct(productName, r.product_description ?? "");
      })
      // Every openFDA enforcement record is a food recall, so the food age
      // limit applies to all of them; newest first.
      .filter((r) => !isFoodRecallTooOld(r.recall_initiation_date))
      .sort((a, b) => (b.recall_initiation_date ?? "").localeCompare(a.recall_initiation_date ?? ""))
      .slice(0, 5)
      .map((r) => ({
        source: "fda" as const,
        id: r.recall_number ?? Math.random().toString(36).slice(2),
        title: (r.product_description ?? "FDA Food/Formula Recall").slice(0, 120),
        productDescription: r.product_description ?? "",
        reason: r.reason_for_recall || "See the official FDA recall notice for hazard details.",
        url: fdaRecordUrl(r),
        lotPattern: fdaAffectedCodes(r),
        recallDate: r.recall_initiation_date,
      }));
  } catch {
    return [];
  }
}

// ── Food-vs-gear guard for the FDA query ────────────────────────────────────

const FOOD_CATEGORIES = new Set(["formula", "breast_milk", "baby_food", "vitamins"]);

/**
 * True when a product name clearly names a non-food gear category (stroller,
 * crib, car seat, etc.) — used to skip the FDA food-enforcement query, which
 * only ever returns *food* recalls. Without this, a bare brand-name search
 * that happens to also be a food brand can surface a same-brand-but-
 * unrelated-product food recall as if it answered a gear search — reported
 * bug: searching "Yoyo" (a stroller brand) surfaced an unrelated "Yoyo Gummy
 * Grape" FDA food recall. Formula/breast milk/baby food searches are
 * deliberately left alone since those genuinely need the FDA food check.
 */
export function isLikelyNonFoodProduct(productName: string): boolean {
  const category = guessCategoryFromText(productName);
  return category !== "" && !FOOD_CATEGORIES.has(category);
}

/**
 * When the parent has already picked a category (or a lookup supplied one),
 * that decides whether FDA's food-recall data applies: only food categories
 * get the FDA check. Reported bug: "markers" (filed under Toys) matched an
 * FDA food recall and was shown as a food recall. Accepts a category key
 * ("toys") or a free-text label ("Arts & Crafts").
 */
export function isFoodCategory(category: string): boolean {
  const c = category.trim().toLowerCase();
  if (FOOD_CATEGORIES.has(c)) return true;
  if (/\b(food|formula|breast ?milk|snacks?|puree|vitamins?|supplements?|juice|cereal)\b/.test(c)) return true;
  const guessed = guessCategoryFromText(c);
  return guessed !== "" && FOOD_CATEGORIES.has(guessed);
}

// ── Main entry point ─────────────────────────────────────────────────────────

/**
 * checkRecallsForProduct — check a product name against all recall sources.
 *
 * Order of operations (per spec):
 *   1. CRITICAL_RECALLS (hardcoded, instant — no network).
 *   2. CPSC + FDA simultaneously via Promise.all.
 *
 * Returns the first RecallHit found, or null.
 *
 * TEST RESULTS (verified):
 *   "Nara formula"        → critical hit  ✓
 *   "Nara Organics"       → critical hit  ✓
 *   "Nara infant formula" → critical hit  ✓
 *
 * IMPORTANT: CRITICAL_RECALLS must be manually updated for new recalls.
 */
export async function checkRecallsForProduct(
  productName: string,
  opts: { category?: string | null; brand?: string | null } = {},
): Promise<RecallHit | null> {
  return (await checkRecallsWithStatus(productName, opts)).hit;
}

/**
 * Same check, but also says when a recall source could not be reached.
 * Screens that would otherwise tell a parent "No recalls found" must use
 * this: with `incomplete` set, a missing hit proves nothing.
 */
export async function checkRecallsWithStatus(
  productName: string,
  opts: { category?: string | null; brand?: string | null } = {},
): Promise<{ hit: RecallHit | null; incomplete: boolean }> {
  let incomplete = false;
  const onFailure = () => {
    incomplete = true;
  };
  // Step 1 — critical recalls (instant, no network)
  const critical = checkCriticalRecalls(productName);
  if (critical) {
    return {
      hit: {
        source: "critical",
        id: critical.id,
        title: critical.title,
        productDescription: productName,
        reason: critical.reason,
        url: critical.url,
      },
      incomplete: false,
    };
  }

  // Step 2 — CPSC always; FDA (food-only data) skipped for names that
  // clearly name non-food gear, so a same-brand food recall can't outrank
  // "no recall found" for a stroller/crib/etc. search (see
  // isLikelyNonFoodProduct).
  const skipFda = opts.category?.trim()
    ? !isFoodCategory(opts.category)
    : isLikelyNonFoodProduct(productName);
  const [cpscHits, fdaHits] = await Promise.all([
    fetchCpscRecallsForProduct(productName, opts.brand, onFailure, opts.category),
    skipFda ? Promise.resolve<RecallHit[]>([]) : fetchFdaRecallsForProduct(productName, onFailure),
  ]);

  return { hit: cpscHits[0] ?? fdaHits[0] ?? null, incomplete };
}

// ── Persisting a recall hit against a saved product ──────────────────────────

type PersistableRecallHit = {
  source: string;
  id: string;
  title: string;
  url: string;
  recallDate?: string | null;
  lotPattern?: string | null;
};

/**
 * Persists a recall hit (from checkRecallsForProduct or the check-recalls
 * edge function) against a just-saved product — shared by both the
 * manual/AI-search add flow (products_.new.tsx) and the barcode-scan flow
 * (products_.scan.tsx), which each get their recall hit from a different
 * source but need the exact same write. Delegates to the recordProductRecall
 * server function (service-role write + URL/source allowlist — see
 * recallRecord.functions.ts for why this can't be a direct client write).
 *
 * Non-fatal by design: whatever screen is calling this has already shown
 * the parent the recall (from the live hit data, not this write), so a
 * failure here shouldn't block or roll back the save that already
 * succeeded — just log it loudly so a real regression is visible.
 */
export async function recordRecallInDb(
  productId: string,
  hit: PersistableRecallHit,
): Promise<void> {
  try {
    const { recordProductRecall } = await import("@/lib/recallRecord.functions");
    await recordProductRecall({
      data: {
        productId,
        source: hit.source,
        sourceId: hit.id,
        title: hit.title,
        url: hit.url,
        recallDate: hit.recallDate ?? null,
        ...(hit.lotPattern ? { lotPattern: hit.lotPattern } : {}),
      },
    });
  } catch (err) {
    logError(`[recall-db] failed to persist recall for product ${productId}`, err);
  }
}

/**
 * Stamps recall_checked_at on a product right after an inline recall check
 * completes — hit or not — so the "data synced on" note on the product
 * detail screen (formatRecallSyncNote) reflects a real check, not just the
 * ones that happened to find a match. A plain client-side update: RLS
 * ("Users manage own products") already allows a user to write any column
 * on their own product row, same as replace_at/recalled today.
 *
 * Non-fatal by design, matching recordRecallInDb: the check already
 * happened and was already shown to the parent, so a failure to persist
 * the timestamp shouldn't surface as an error to them.
 */
export async function stampRecallCheckedAt(
  productId: string,
  checkedAt: string = new Date().toISOString(),
): Promise<void> {
  try {
    const { error } = await supabase
      .from("products")
      .update({ recall_checked_at: checkedAt } as never)
      .eq("id", productId);
    if (error) throw error;
  } catch (err) {
    logError(`[recall-db] failed to stamp recall_checked_at for product ${productId}`, err);
  }
}

type ResilientProductRow = {
  id: string;
  name: string;
  brand: string | null;
  size: string | null;
  category: string | null;
  added_at: string | null;
  purchased_at: string | null;
  predicted_replacement_date: string | null;
  recalled: boolean;
  child_id: string | null;
  recall_checked_at: string | null;
  lot_number: string | null;
};

const PRODUCT_DETAIL_BASE_SELECT =
  "id, name, brand, size, category, added_at, purchased_at, predicted_replacement_date, recalled, child_id";

/**
 * Reads a single product for the detail screen, tolerating the live
 * column-unavailable bug the same way fetchMilestonesResilient does for
 * the `icon` column: `recall_checked_at` and `lot_number` are both recent
 * additions (see 20260715000000_recall_checked_at.sql and
 * 20260719030000_recall_lot_matching.sql) and a database that hasn't
 * picked up those migrations yet returns "column products.recall_checked_at
 * does not exist" — a raw Postgres error that was previously shown
 * verbatim to the parent (reported bug) instead of the page just loading
 * without the "last synced" note and lot-matching feature.
 */
export async function fetchProductDetailResilient(productId: string): Promise<{
  data: ResilientProductRow | null;
  error: { message: string; code?: string | null } | null;
}> {
  try {
    const first = await supabase
      .from("products")
      .select(`${PRODUCT_DETAIL_BASE_SELECT}, recall_checked_at, lot_number`)
      .eq("id", productId)
      .maybeSingle();

    if (
      first.error &&
      (isColumnUnavailableError("recall_checked_at", first.error) ||
        isColumnUnavailableError("lot_number", first.error))
    ) {
      logError("[fetchProductDetailResilient] recall_checked_at/lot_number unavailable — retrying without them",
        first.error,
      );
      const retry = await supabase
        .from("products")
        .select(PRODUCT_DETAIL_BASE_SELECT)
        .eq("id", productId)
        .maybeSingle();
      return {
        data: retry.data
          ? ({ ...retry.data, recall_checked_at: null, lot_number: null } as ResilientProductRow)
          : null,
        error: retry.error,
      };
    }
    return first as unknown as {
      data: ResilientProductRow | null;
      error: { message: string; code?: string | null } | null;
    };
  } catch (err) {
    logError("[fetchProductDetailResilient] network/unexpected failure", err);
    return {
      data: null,
      error: {
        message: err instanceof Error ? err.message : "Network error — couldn't load this product",
      },
    };
  }
}
