// Batch (all-products-at-once) recall detection — the logic behind the
// consolidated scheduled-recall-check edge function. This replaces the two
// TanStack Start hooks it retires (check-recalls.ts, check-extra-recalls.ts),
// reusing the same structured-field-only matching rule (fuzzyMatchProduct
// from recallMatch.ts) so this pipeline doesn't regress the sibling-product
// false-positive fix that logic already has.
//
// Deliberately DB-agnostic: returns catalog rows to upsert and match keys
// (source + source_id, not a resolved DB id) — the Deno entrypoint upserts
// the catalog rows, maps source_id -> uuid, then resolves these matches
// against that map. This split is what makes the matching logic itself
// testable under Vitest without a live Supabase connection.
import { cpscIdentityText, fuzzyMatchProduct, productMatchesRecall } from "./recallMatch.ts";
import {
  fetchAllExtraRecallSources,
  getLastSourceStatus,
  recordSourceHealth,
  type NormalizedRecall,
} from "./allRecallSources.ts";
import { classifyRecallSeverity, type SeverityTier } from "./recallSeverity.ts";
import { computeContentHash, hazardFingerprint } from "./recallFreshness.ts";
import { BABY_KEYWORDS } from "./babyKeywords.ts";
import { fdaRecordUrl, fdaAffectedCodes } from "./fdaRecallDetails.ts";

export type BatchProduct = {
  id: string;
  user_id: string;
  name: string;
  brand: string | null;
  category: string | null;
  model: string | null;
  // Set for rows mirrored from First Foods (product_type 'food'). Foods are
  // matched on brand + product name only (never name alone — "oat puffs"
  // on its own would match any brand's puffs), and a UPC printed in the
  // recall notice is an exact match on its own.
  product_type?: string | null;
  barcode?: string | null;
};

export type RecallCatalogRow = {
  source: string;
  source_id: string;
  title: string;
  brand: string | null;
  product_name: string | null;
  category: string | null;
  description: string | null;
  hazard: string | null;
  remedy: string | null;
  url: string | null;
  image_url: string | null;
  recall_date: string | null;
  model: string | null;
  affected_date_start: string | null;
  affected_date_end: string | null;
  official: boolean;
  content_hash?: string;
  hazard_fingerprint?: string;
  severity_tier?: SeverityTier;
  lot_pattern?: string | null;
};

/**
 * Enrich a catalog row with computed severity, content hash and hazard
 * fingerprint. Awaits the async hash but never throws — a hashing failure
 * simply skips the fields, and the batch upsert continues.
 */
export async function enrichCatalogRow(row: RecallCatalogRow): Promise<RecallCatalogRow> {
  const severity_tier = classifyRecallSeverity(row);
  const content_hash = await computeContentHash(row);
  const hazard_fp = hazardFingerprint(row);
  return {
    ...row,
    severity_tier,
    content_hash,
    hazard_fingerprint: hazard_fp,
  };
}

export type RecallMatch = {
  user_id: string;
  product_id: string;
  source: string;
  source_id: string;
};

function productDisplayName(p: BatchProduct): string {
  return [p.name, p.brand ?? ""].filter(Boolean).join(" ");
}

function isFood(p: BatchProduct): boolean {
  return p.product_type === "food";
}

/**
 * True when the product's UPC/EAN appears in the recall text. FDA and USDA
 * notices print UPCs with arbitrary spacing ("UPC 0 15000 07418 6"), so this
 * compares digit runs with separators stripped. A 12-digit UPC-A and its
 * 13-digit EAN form (leading 0) are treated as the same code. Codes shorter
 * than 8 digits are ignored — too short to be a reliable identifier.
 */
export function recallTextHasBarcode(barcode: string | null | undefined, text: string): boolean {
  const code = (barcode ?? "").replace(/\D/g, "");
  if (code.length < 8) return false;
  const variants = new Set([code, code.replace(/^0+/, "")]);
  const runs = text.match(/\d[\d -]{6,20}\d/g) ?? [];
  return runs.some((run) => {
    const digits = run.replace(/\D/g, "");
    const trimmed = digits.replace(/^0+/, "");
    for (const v of variants) {
      if (!v) continue;
      if (digits === v || trimmed === v || digits.includes(v)) return true;
    }
    return false;
  });
}

// ── Food recall age limit ──────────────────────────────────────────────────
// A food recall is tied to specific lots with a best-by date. Pouches, snacks,
// frozen foods and formula are used up or expire well within a year or so,
// so an old food recall can't apply to food a family has now — reported bug:
// a "Waffles" entry in the Food Log was flagged with a Nature's Path recall
// whose lots expired in October 2023. Gear is different (cribs, car seats
// and hand-me-downs stay in use for years), so this limit is food-only.
// Keep in sync with src/lib/recallCheck.ts.
export const FOOD_RECALL_MAX_AGE_DAYS = 365;

/** Parses "YYYY-MM-DD", "YYYYMMDD" (openFDA) or a full ISO time; null if unknown. */
export function parseRecallDate(value: string | null | undefined): Date | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  const iso = compact ? `${compact[1]}-${compact[2]}-${compact[3]}` : v;
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * True when a recall is too old to apply to food. An unknown date never
 * counts as too old — missing a real recall is worse than a stale alert.
 */
export function isFoodRecallTooOld(recallDate: string | null | undefined, now: Date = new Date()): boolean {
  const d = parseRecallDate(recallDate);
  if (!d) return false;
  return now.getTime() - d.getTime() > FOOD_RECALL_MAX_AGE_DAYS * 86_400_000;
}

/**
 * The text the FDA search and match use for a product. Foods use brand +
 * name so a recall has to name the same brand; everything else keeps the
 * long-standing name-only query.
 */
export function fdaQueryFor(p: BatchProduct): string {
  return isFood(p) ? [p.brand ?? "", p.name].filter(Boolean).join(" ").trim() : p.name;
}

// ── Critical recalls — manually curated, no network, instant ───────────────
// Copy of src/lib/recallCheck.ts's CRITICAL_RECALLS. Keep in sync manually;
// this list is for recalls that may not reliably surface via CPSC/FDA
// keyword search or that fall outside those feeds' retention windows.
export type CriticalRecall = {
  id: string;
  title: string;
  keywords: string[];
  reason: string;
  url: string;
  date: string;
};

export const CRITICAL_RECALLS: CriticalRecall[] = [
  {
    id: "once-upon-a-farm-tractor-wheels-2026",
    title: "Once Upon a Farm Recalls All Tractor Wheels Toddler Soft-Baked Bars (Choking Hazard)",
    keywords: ["tractor wheel", "tractor-wheel", "tractorwheel"],
    reason:
      "All flavors, sizes and lots are recalled: the bars can form a dry, sticky mass that may block a toddler's airway. FDA classified it Class I (most serious). Don't serve them — throw away or return for a refund.",
    url: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/once-upon-farm-recalls-all-lots-and-varieties-tractor-wheels-organic-toddler-soft-baked-bars-due",
    date: "2026-10-30",
  },
  {
    id: "nara-organics-infant-formula-2024",
    title: "Nara Organics Recalls All Lots of Nara Infant Formula",
    keywords: ["nara", "nara organics", "nara formula", "nara infant"],
    reason:
      "All lots of Nara infant formula have been recalled due to a possible health risk — stop using immediately and do not feed to your baby.",
    url: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/nara-organics-recalls-all-lots-nara-infant-formula-because-possible-health-risk",
    date: "2024",
  },
];

export function matchCriticalRecall(product: BatchProduct): CriticalRecall | null {
  const name = productDisplayName(product).toLowerCase();
  for (const critical of CRITICAL_RECALLS) {
    if (critical.keywords.some((kw) => name.includes(kw.toLowerCase()))) return critical;
  }
  return null;
}

export function criticalRecallToCatalogRow(c: CriticalRecall): RecallCatalogRow {
  return {
    source: "critical",
    source_id: c.id,
    title: c.title,
    brand: null,
    product_name: null,
    category: null,
    description: c.reason,
    hazard: null,
    remedy: null,
    url: c.url,
    image_url: null,
    recall_date: null,
    model: null,
    affected_date_start: null,
    affected_date_end: null,
    official: true,
  };
}

// ── CPSC (bulk fetch, all-products matching) ────────────────────────────────

export type CpscRawRecall = {
  RecallID?: number | string;
  RecallNumber?: string;
  Title?: string;
  RecallHeading?: string;
  URL?: string;
  RecallDate?: string;
  Description?: string;
  Products?: Array<{ Name?: string; Description?: string; Model?: string; Type?: string }>;
  Manufacturers?: Array<{ Name?: string }>;
  Importers?: Array<{ Name?: string }>;
  Distributors?: Array<{ Name?: string }>;
  Hazards?: Array<{ Name?: string }>;
  Remedies?: Array<{ Name?: string }>;
  Images?: Array<{ URL?: string }>;
};

export async function fetchCpscBulkRecalls(fetchImpl: typeof fetch): Promise<CpscRawRecall[]> {
  try {
    // Bounded by start date: without one CPSC sends its whole 28 MB history,
    // which pushed scans over the worker's limits. A year holds more than the
    // 500 newest notices kept below.
    const start = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
    const url = `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=${start}`;
    const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
    if (!res.ok) {
      console.warn(`[recallBatch] CPSC returned ${res.status}`);
      recordSourceHealth("cpsc", false, `HTTP ${res.status}`);
      return [];
    }
    const data = (await res.json()) as CpscRawRecall[];
    if (!Array.isArray(data)) {
      recordSourceHealth("cpsc", false, "unexpected response shape");
      return [];
    }
    recordSourceHealth("cpsc", true);
    return data.filter((r) => r.RecallID && (r.Title || r.RecallHeading)).slice(0, 500);
  } catch (err) {
    console.warn(
      "[recallBatch] CPSC fetch failed:",
      err instanceof Error ? err.message : "unknown",
    );
    recordSourceHealth("cpsc", false, err instanceof Error ? err.message : "unknown");
    return [];
  }
}

/**
 * CPSC recalls dated on or after `startIso` (YYYY-MM-DD). The bulk fetch
 * above asks for the past year and keeps the first 500, which says
 * nothing about whether the newest recalls are in that slice — this bounded
 * query guarantees the recent ones are seen. Throws on failure so callers
 * can tell "none published" from "couldn't reach CPSC".
 */
export async function fetchCpscRecentRecalls(
  fetchImpl: typeof fetch,
  startIso: string,
): Promise<CpscRawRecall[]> {
  const url = `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=${startIso}`;
  const res = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`CPSC HTTP ${res.status}`);
  const data = (await res.json()) as CpscRawRecall[];
  if (!Array.isArray(data)) throw new Error("CPSC unexpected response shape");
  return data.filter((r) => r.RecallID && (r.Title || r.RecallHeading));
}

export function cpscRecallSourceId(r: CpscRawRecall): string {
  return String(r.RecallID ?? r.RecallNumber ?? "");
}

export function cpscRecallToCatalogRow(r: CpscRawRecall): RecallCatalogRow {
  return {
    source: "cpsc",
    source_id: cpscRecallSourceId(r),
    title: (r.Title ?? r.RecallHeading ?? "").slice(0, 500),
    brand: r.Manufacturers?.[0]?.Name?.slice(0, 200) ?? null,
    product_name: r.Products?.[0]?.Name?.slice(0, 300) ?? null,
    category: r.Products?.[0]?.Type?.slice(0, 100) ?? null,
    description: r.Description?.slice(0, 2000) ?? null,
    hazard:
      r.Hazards?.map((h) => h.Name)
        .filter(Boolean)
        .join("; ")
        .slice(0, 1000) || null,
    remedy:
      r.Remedies?.map((h) => h.Name)
        .filter(Boolean)
        .join("; ")
        .slice(0, 1000) || null,
    url: r.URL ?? null,
    image_url: r.Images?.[0]?.URL ?? null,
    recall_date: r.RecallDate ? r.RecallDate.slice(0, 10) : null,
    model: r.Products?.[0]?.Model?.slice(0, 200) ?? null,
    affected_date_start: null,
    affected_date_end: null,
    official: true,
  };
}

/**
 * Structured-field-only match (Title/Products.Name+Model+Type/Manufacturers)
 * — deliberately excludes the free-text Description field, since recall
 * notices routinely name sibling products only to say they're NOT affected.
 *
 * Includes the product's own model field in the match text, same as
 * matchProductAgainstExtra already does — this was previously
 * name+brand-only here, an inconsistency with the extra-sources matcher
 * that made CPSC (the highest-volume source) slightly less precise than
 * it could be for products with a distinguishing model number.
 */
export function matchProductAgainstCpsc(product: BatchProduct, recall: CpscRawRecall): boolean {
  return productMatchesRecall(
    { name: product.name, brand: product.brand, model: product.model, category: isFood(product) ? null : product.category },
    cpscIdentityText(recall),
  );
}

// ── FDA (per unique product name, capped) ───────────────────────────────────

export type FdaRawRecall = {
  event_id?: string;
  code_info?: string;
  more_code_info?: string;
  recall_number?: string;
  product_description?: string;
  reason_for_recall?: string;
  recall_initiation_date?: string;
};

export async function fetchFdaRecallsForName(
  fetchImpl: typeof fetch,
  productName: string,
): Promise<FdaRawRecall[]> {
  try {
    const enc = encodeURIComponent(productName);
    const res = await fetchImpl(
      `https://api.fda.gov/food/enforcement.json?search=product_description:${enc}&sort=recall_initiation_date:desc&limit=5`,
    );
    // openFDA answers 404 when a search simply has no hits — that's a healthy
    // "nothing recalled with this name", not a source failure.
    if (res.status === 404) {
      recordSourceHealth("fda", true);
      return [];
    }
    if (!res.ok) {
      recordSourceHealth("fda", false, `HTTP ${res.status}`);
      return [];
    }
    const data = await res.json().catch(() => null);
    recordSourceHealth("fda", true);
    return Array.isArray(data?.results) ? data.results : [];
  } catch (err) {
    recordSourceHealth("fda", false, err instanceof Error ? err.message : "unknown");
    return [];
  }
}

export function fdaRecallSourceId(r: FdaRawRecall, productName: string): string {
  return r.recall_number ?? `fda-${productName.slice(0, 20)}`;
}

export function fdaRecallToCatalogRow(r: FdaRawRecall): RecallCatalogRow {
  return {
    source: "fda",
    source_id: r.recall_number ?? `fda-${(r.product_description ?? "").slice(0, 20)}`,
    title: (r.product_description ?? "FDA Food Recall").slice(0, 500),
    brand: null,
    product_name: r.product_description?.slice(0, 300) ?? null,
    category: null,
    description: r.reason_for_recall?.slice(0, 2000) ?? null,
    hazard: null,
    remedy: null,
    url: fdaRecordUrl(r),
    lot_pattern: fdaAffectedCodes(r),
    image_url: null,
    recall_date: r.recall_initiation_date?.slice(0, 10) ?? null,
    model: null,
    affected_date_start: null,
    affected_date_end: null,
    official: true,
  };
}

export function matchProductAgainstFda(productName: string, r: FdaRawRecall): boolean {
  // product_description is FDA's structured product identifier;
  // reason_for_recall is free-text narrative — same exclusion reasoning as CPSC.
  return fuzzyMatchProduct(productName, r.product_description ?? "");
}

export function extraRecallToCatalogRow(r: NormalizedRecall): RecallCatalogRow {
  return {
    source: r.source,
    source_id: r.source_id.slice(0, 300),
    title: r.title.slice(0, 500),
    brand: r.brand?.slice(0, 200) ?? null,
    product_name: r.product_name?.slice(0, 300) ?? null,
    category: r.category?.slice(0, 100) ?? null,
    description: r.description?.slice(0, 2000) ?? null,
    hazard: r.hazard?.slice(0, 1000) ?? null,
    remedy: r.remedy?.slice(0, 1000) ?? null,
    url: r.url,
    image_url: r.image_url,
    recall_date: r.recall_date,
    model: r.model?.slice(0, 200) ?? null,
    affected_date_start: r.affected_date_start,
    affected_date_end: r.affected_date_end,
    official: r.official,
  };
}

function matchProductAgainstExtra(product: BatchProduct, recall: NormalizedRecall): boolean {
  if (
    isFood(product) &&
    recallTextHasBarcode(
      product.barcode,
      [recall.title, recall.product_name, recall.description].filter(Boolean).join(" "),
    )
  )
    return true;
  const recallText = [recall.title, recall.brand, recall.product_name, recall.model]
    .filter(Boolean)
    .join(" ");
  return productMatchesRecall(
    { name: product.name, brand: product.brand, model: product.model, category: isFood(product) ? null : product.category },
    recallText,
  );
}

// ── This week's feed (saved for every family's Recall Radar) ───────────────
// Matching alone only saves recalls that hit a product someone owns. Recall
// Radar is industry-wide, so every baby-related recall published in the past
// week is saved too — the app then shows the week's recalls from our own
// database even when a phone cannot reach the government feeds directly.
export const WEEKLY_FEED_DAYS = 7;

function weeklyCutoff(now: Date): string {
  return new Date(now.getTime() - WEEKLY_FEED_DAYS * 86_400_000).toISOString().slice(0, 10);
}

/** Same rule the app's live Recall Radar feed uses (cpscSearch.ts isBabyRelated). */
export function isCpscBabyRelevant(r: CpscRawRecall): boolean {
  const text = [
    r.Title ?? "",
    r.RecallHeading ?? "",
    ...(r.Products ?? []).map((p) => `${p.Name ?? ""} ${p.Description ?? ""} ${p.Type ?? ""}`),
  ]
    .join(" ")
    .toLowerCase();
  return BABY_KEYWORDS.some((kw) => text.includes(kw));
}

/** Baby-related recalls dated within the past week, from the feeds already fetched this run. */
export function pickWeeklyFeedRows(
  cpscRecalls: CpscRawRecall[],
  extraRecalls: NormalizedRecall[],
  now: Date = new Date(),
): RecallCatalogRow[] {
  const cutoff = weeklyCutoff(now);
  const rows: RecallCatalogRow[] = [];
  for (const r of cpscRecalls) {
    const date = r.RecallDate?.slice(0, 10);
    if (!date || date < cutoff || !isCpscBabyRelevant(r)) continue;
    rows.push(cpscRecallToCatalogRow(r));
  }
  for (const r of extraRecalls) {
    // Extra sources are already filtered to baby-related notices when fetched.
    const date = r.recall_date?.slice(0, 10);
    if (!date || date < cutoff) continue;
    rows.push(extraRecallToCatalogRow(r));
  }
  return rows;
}

// Copy of src/lib/cpscSearch.ts's FDA_BABY_KEYWORDS (see babyKeywords.ts for why it is a copy).
const FDA_BABY_KEYWORDS = [
  "infant", "baby", "formula", "breast milk", "toddler", "newborn", "child food", "baby food",
  "nara", "enfamil", "similac", "gerber", "holle", "hipp", "kendamil", "bobbie",
  "happy baby organics", "earth's best", "serenity kids", "little spoon", "once upon a farm",
];

/**
 * Baby-related FDA food recalls the FDA published in the past week. FDA
 * publishes a recall days to weeks after it started, so the window is on the
 * publication date (report_date), and that is the date saved — it is when
 * the recall became public.
 */
export async function fetchFdaWeeklyBabyRecalls(
  fetchImpl: typeof fetch,
  now: Date = new Date(),
): Promise<RecallCatalogRow[]> {
  try {
    const fmt = (iso: string) => iso.replace(/-/g, "");
    const start = fmt(weeklyCutoff(now));
    const end = fmt(now.toISOString().slice(0, 10));
    const res = await fetchImpl(
      `https://api.fda.gov/food/enforcement.json?search=report_date:[${start}+TO+${end}]&limit=200`,
    );
    if (res.status === 404) {
      recordSourceHealth("fda_weekly", true);
      return []; // nothing published this week
    }
    if (!res.ok) {
      console.warn(`[recallBatch] FDA weekly feed returned ${res.status}`);
      recordSourceHealth("fda_weekly", false, `HTTP ${res.status}`);
      return [];
    }
    recordSourceHealth("fda_weekly", true);
    const data = await res.json().catch(() => null);
    const results: Array<FdaRawRecall & { report_date?: string; recalling_firm?: string }> =
      Array.isArray(data?.results) ? data.results : [];
    return results
      .filter((r) => {
        const text =
          `${r.product_description ?? ""} ${r.reason_for_recall ?? ""} ${r.recalling_firm ?? ""}`.toLowerCase();
        return r.recall_number && FDA_BABY_KEYWORDS.some((kw) => text.includes(kw));
      })
      .map((r) => {
        const d = r.report_date ?? "";
        const iso = /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null;
        return { ...fdaRecallToCatalogRow(r), recall_date: iso };
      })
      .filter((row) => row.recall_date !== null);
  } catch (err) {
    console.warn(
      "[recallBatch] FDA weekly feed failed:",
      err instanceof Error ? err.message : "unknown",
    );
    recordSourceHealth("fda_weekly", false, err instanceof Error ? err.message : "unknown");
    return [];
  }
}

// ── Orchestration ────────────────────────────────────────────────────────

export type SourceStat = { ok: boolean; error: string | null; records: number };

export type RecallBatchResult = {
  sourceStats: Record<string, SourceStat>;
  catalogRows: RecallCatalogRow[];
  matches: RecallMatch[];
  fetchCounts: Record<string, number>;
};

/**
 * Runs every source, matches every product against every source, and
 * returns normalized catalog rows (for the caller to upsert into `recalls`)
 * plus match keys (source + source_id — the caller resolves these to a
 * recall_id after upserting, then upserts into `product_recalls`).
 *
 * FDA is queried once per unique product name (capped at 100 names) rather
 * than once per product, mirroring the pre-existing check-recalls.ts
 * behavior this replaces.
 */
export async function runRecallBatch(
  fetchImpl: typeof fetch,
  products: BatchProduct[],
  now: Date = new Date(),
): Promise<RecallBatchResult> {
  const recentStart = weeklyCutoff(now);
  const [cpscBulk, cpscRecent, extraRecalls, fdaWeeklyRows] = await Promise.all([
    fetchCpscBulkRecalls(fetchImpl),
    fetchCpscRecentRecalls(fetchImpl, recentStart).catch((err) => {
      console.warn("[recallBatch] CPSC recent fetch failed:", err instanceof Error ? err.message : err);
      return [] as CpscRawRecall[];
    }),
    fetchAllExtraRecallSources(fetchImpl),
    fetchFdaWeeklyBabyRecalls(fetchImpl, now),
  ]);
  // Bulk (first 500) + the past week, de-duplicated by RecallID, so this
  // week's recalls are always matched and saved.
  const bulkIds = new Set(cpscBulk.map((r) => cpscRecallSourceId(r)));
  const cpscRecalls = [...cpscBulk, ...cpscRecent.filter((r) => !bulkIds.has(cpscRecallSourceId(r)))];

  const catalogRows: RecallCatalogRow[] = [];
  const matches: RecallMatch[] = [];
  const seenCatalogKeys = new Set<string>();
  function addCatalogRow(row: RecallCatalogRow) {
    const key = `${row.source}:${row.source_id}`;
    if (seenCatalogKeys.has(key)) return;
    seenCatalogKeys.add(key);
    catalogRows.push(row);
  }

  for (const product of products) {
    // 1. Critical recalls
    const critical = matchCriticalRecall(product);
    if (critical) {
      addCatalogRow(criticalRecallToCatalogRow(critical));
      matches.push({
        user_id: product.user_id,
        product_id: product.id,
        source: "critical",
        source_id: critical.id,
      });
    }

    // 2. CPSC
    for (const recall of cpscRecalls) {
      if (isFood(product) && isFoodRecallTooOld(recall.RecallDate, now)) continue;
      if (!matchProductAgainstCpsc(product, recall)) continue;
      addCatalogRow(cpscRecallToCatalogRow(recall));
      matches.push({
        user_id: product.user_id,
        product_id: product.id,
        source: "cpsc",
        source_id: cpscRecallSourceId(recall),
      });
    }

    // 3. Extra sources (USDA/NHTSA/Health Canada/EU Safety Gate)
    for (const recall of extraRecalls) {
      if (isFood(product) && isFoodRecallTooOld(recall.recall_date, now)) continue;
      if (!matchProductAgainstExtra(product, recall)) continue;
      addCatalogRow(extraRecallToCatalogRow(recall));
      matches.push({
        user_id: product.user_id,
        product_id: product.id,
        source: recall.source,
        source_id: recall.source_id.slice(0, 300),
      });
    }
  }

  // 4. FDA — once per unique query (capped), then linked to every product
  // sharing that query. The query is the product name, or brand + name for
  // foods (see fdaQueryFor).
  const productsByQuery = new Map<string, BatchProduct[]>();
  for (const p of products) {
    const q = fdaQueryFor(p);
    const arr = productsByQuery.get(q) ?? [];
    arr.push(p);
    productsByQuery.set(q, arr);
  }
  const uniqueQueries = [...productsByQuery.keys()].slice(0, 100);
  for (const query of uniqueQueries) {
    const fdaHits = await fetchFdaRecallsForName(fetchImpl, query);
    for (const hit of fdaHits) {
      const nameMatch = matchProductAgainstFda(query, hit);
      // openFDA's enforcement data is all food, and its search returns
      // recalls going back to 2012 — only the age limit keeps a long-expired
      // lot from being flagged on food a family logged this week.
      const tooOldForFood = isFoodRecallTooOld(hit.recall_initiation_date, now);
      const group = (productsByQuery.get(query) ?? []).filter(
        (p) =>
          !(isFood(p) && tooOldForFood) &&
          (nameMatch ||
            (isFood(p) && recallTextHasBarcode(p.barcode, hit.product_description ?? ""))),
      );
      if (!group.length) continue;
      const row = fdaRecallToCatalogRow(hit);
      addCatalogRow(row);
      for (const product of group) {
        matches.push({
          user_id: product.user_id,
          product_id: product.id,
          source: "fda",
          source_id: row.source_id,
        });
      }
    }
  }

  // 5. This week's baby-related recalls, matched or not, for Recall Radar.
  const beforeWeekly = catalogRows.length;
  for (const row of [...pickWeeklyFeedRows(cpscRecalls, extraRecalls, now), ...fdaWeeklyRows]) {
    addCatalogRow(row);
  }
  const weeklyFeedAdded = catalogRows.length - beforeWeekly;

  // Enrich every catalog row with severity, content_hash, and
  // hazard_fingerprint so downstream consumers can (a) key UI on severity
  // tier, (b) re-notify when the material text changes, and (c) dedup the
  // same physical recall appearing in multiple upstream feeds.
  const enrichedCatalogRows = await Promise.all(catalogRows.map(enrichCatalogRow));

  // Per-source health + record counts. Health comes from the fetch layer
  // (HTTP status / network outcome), NOT from "did this source return rows",
  // so a healthy-but-quiet feed is no longer indistinguishable from an outage.
  const health = getLastSourceStatus();
  const extraCounts: Record<string, number> = {};
  for (const r of extraRecalls) extraCounts[r.source] = (extraCounts[r.source] ?? 0) + 1;
  const sourceStats: Record<string, SourceStat> = {};
  for (const source of [
    "cpsc",
    "fda",
    "usda_fsis",
    "nhtsa",
    "health_canada",
    "eu_safety_gate",
    "fda_announcement",
  ] as const) {
    const h = health[source];
    sourceStats[source] = {
      ok: h ? h.ok : false,
      error: h ? h.error : "source not attempted this run",
      records: source === "cpsc" ? cpscRecalls.length : (extraCounts[source] ?? 0),
    };
  }

  return {
    sourceStats,
    catalogRows: enrichedCatalogRows,
    matches,
    fetchCounts: {
      cpsc: cpscRecalls.length,
      extra: extraRecalls.length,
      weekly_feed: weeklyFeedAdded,
    },
  };
}
