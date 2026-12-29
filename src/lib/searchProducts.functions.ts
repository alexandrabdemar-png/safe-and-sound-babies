import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createLovableAiGatewayProvider } from "@/lib/ai-gateway.server";
import { generateText } from "ai";
import { feedingGearKind } from "@/lib/feedingCategory";
import { fetchProductListings } from "@/lib/productListings.server";
import { mergeSearchResults, searchCatalogTable, type SupabaseLike } from "@/lib/searchProductCatalog";

// Caps the text we forward to the AI gateway: long inputs burn credits and are
// never legitimate product names.
const MAX_QUERY_LENGTH = 100;


export interface ProductSearchResult {
  name: string;
  brand: string;
  category: string;
  model: string;
  safe_use_duration_days: number;
  safe_use_notes: string;
  age_range: string;
  cpsc_product_type: string;
}

const SYSTEM_PROMPT = `You are a baby product safety expert. When given a baby product search query, return structured JSON for matching baby products.

Return a JSON array of up to 5 matches. Each object must have exactly:
- name: string (full product name with model if known)
- brand: string (manufacturer/brand)
- category: string (one of: pacifier, car_seat, crib, stroller, carrier, swaddle, bottle, breast_milk, formula, baby_food, bouncer, swing, high_chair, bath, monitor)
- model: string (model name/number, or "" if generic)
- safe_use_duration_days: number (days from purchase until replacement needed for safety)
- safe_use_notes: string (plain-English replacement guidance, e.g. "Replace every 4–6 weeks or at first sign of wear")
- age_range: string (e.g. "0–6 months", "birth to 30 lb", or "")
- cpsc_product_type: string (CPSC product category for recall matching)

breast_milk and formula mean the milk itself. A feeding bottle, nipple or sippy cup is always "bottle", whatever it is made of or holds.

Safe use duration reference:
- Pacifiers: 42 (4–6 weeks)
- Infant car seats: 2555 (7 years from manufacture)
- Convertible car seats: 3285 (9 years)
- Cribs / crib mattresses: 3650 (10 years)
- Bottles: 180 (sooner if scratched or cloudy)
- Breast milk refrigerated: 4 days
- Breast milk frozen: 182 days
- Formula opened: 30 days
- Baby food opened: 2 days
- Swaddles: 365 or until baby rolls
- Strollers: 3650
- Baby carriers: 1825
- Bouncers / swings: 1825 or at weight limit
- Baby monitors: 3650

The search may come with a list of real product listings. When a listing is the product that was searched for, use its exact product name and brand (drop colour or pack-size wording only if the search did not mention it) and list those matches first. Ignore listings that are a different product. Never invent a model that is neither in the listings nor one you are sure exists.

Return ONLY a valid JSON array. No markdown fences, no explanation.`;

/** Real listings as extra context for the AI, so new or niche models are named correctly. */
export function listingsPrompt(
  listings: Array<{ name: string; brand: string | null }>,
): string {
  if (listings.length === 0) return "";
  const lines = listings
    .slice(0, 12)
    .map((l) => `- ${l.brand ? `${l.brand.slice(0, 60)} — ` : ""}${l.name.slice(0, 160)}`);
  return `\n\nReal product listings found for this search:\n${lines.join("\n")}`;
}

/**
 * Extracts the JSON array substring from a raw LLM response. Despite the
 * system prompt saying "no markdown fences, no explanation", models
 * routinely ignore that instruction — a leading sentence like "Sure, here
 * are the matches:" or a trailing markdown fence is common. The previous
 * implementation only stripped a fence anchored to the very start/end of
 * the trimmed string, so ANY surrounding text made JSON.parse fail on the
 * whole response and silently return zero results — indistinguishable in
 * the UI from "no matches found" for a real product like Tommee Tippee.
 * This instead finds a fenced block anywhere in the text, or failing that,
 * slices from the first `[` to the last `]` — robust to prose on either
 * side, which is the actual failure mode this fixes.
 */
export function extractJsonArrayText(raw: string): string | null {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const start = candidate.indexOf("[");
  const end = candidate.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return null;
  return candidate.slice(start, end + 1);
}

function coerceString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function coerceNumber(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Validates and sanitizes one parsed item into a well-typed
 * ProductSearchResult, defending against the LLM omitting a field or using
 * the wrong type (e.g. safe_use_duration_days as a numeric string) —
 * neither of which is guaranteed by a prompt alone. Items with no usable
 * name are dropped entirely rather than shown as a blank result card.
 */
export function sanitizeSearchResult(item: unknown): ProductSearchResult | null {
  if (!item || typeof item !== "object") return null;
  const r = item as Record<string, unknown>;
  const name = coerceString(r.name).trim();
  if (!name) return null;
  return {
    name,
    brand: coerceString(r.brand),
    category: coerceString(r.category),
    model: coerceString(r.model),
    safe_use_duration_days: coerceNumber(r.safe_use_duration_days),
    safe_use_notes: coerceString(r.safe_use_notes),
    age_range: coerceString(r.age_range),
    cpsc_product_type: coerceString(r.cpsc_product_type),
  };
}

/** Parses a raw LLM response into validated search results. Never throws —
 * any malformed or unexpected shape resolves to an empty array. */
export function parseSearchResults(raw: string): ProductSearchResult[] {
  const jsonText = extractJsonArrayText(raw);
  if (!jsonText) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map(sanitizeSearchResult)
    .filter((r): r is ProductSearchResult => r !== null);
}

/**
 * Like parseSearchResults, but also accepts the other shapes models return
 * despite the prompt: an object wrapping the array ({"products": [...]}) or
 * a single bare object. Each of these previously parsed to zero results and
 * showed "No matches found" for real products.
 */
export function parseSearchResponse(raw: string): ProductSearchResult[] {
  const direct = parseSearchResults(raw);
  if (direct.length > 0) return direct;
  const trimmed = raw.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1].trim() : trimmed;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end < start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object") return [];
  const wrapped = Object.values(parsed as Record<string, unknown>).find(Array.isArray);
  const items = wrapped ? (wrapped as unknown[]) : [parsed];
  return items
    .map(sanitizeSearchResult)
    .filter((r): r is ProductSearchResult => r !== null);
}

/** Replacement windows (days) per category, mirroring the reference table in SYSTEM_PROMPT. */
const CATEGORY_DEFAULT_DAYS: Record<string, number> = {
  pacifier: 42,
  car_seat: 2555,
  crib: 3650,
  bottle: 180,
  breast_milk: 4,
  formula: 30,
  baby_food: 2,
  swaddle: 365,
  stroller: 3650,
  carrier: 1825,
  bouncer: 1825,
  swing: 1825,
  high_chair: 1825,
  bath: 1825,
  monitor: 3650,
};

/** Maps free text to one of the categories SYSTEM_PROMPT allows. */
export function guessSearchCategory(text: string): string {
  const t = text.toLowerCase();
  if (/car ?seat/.test(t)) return "car_seat";
  if (/high ?chair|booster seat/.test(t)) return "high_chair";
  if (/crib|bassinet|play ?yard|pack ?n ?play/.test(t)) return "crib";
  if (/stroller|pram/.test(t)) return "stroller";
  if (/carrier|baby wrap|sling/.test(t)) return "carrier";
  if (/swing/.test(t)) return "swing";
  if (/bouncer|rocker/.test(t)) return "bouncer";
  if (/pacifier|soother/.test(t)) return "pacifier";
  if (/swaddle|sleep ?sack/.test(t)) return "swaddle";
  if (/formula/.test(t)) return "formula";
  if (/breast ?milk/.test(t)) return "breast_milk";
  if (/baby food|puree|pouch/.test(t)) return "baby_food";
  if (/bottle|sippy/.test(t)) return "bottle";
  if (/\bbath|tub\b/.test(t)) return "bath";
  if (/monitor/.test(t)) return "monitor";
  return "";
}

/** The product's own name decides; a listing's category is only a fallback. */
export function guessListingCategory(name: string, listingCategory: string | null | undefined): string {
  const gear = feedingGearKind(name);
  if (gear === "bottle") return "bottle";
  if (gear === "not_food") return "";
  return guessSearchCategory(name) || guessSearchCategory(listingCategory ?? "");
}

const TYPICAL_NOTE =
  "Typical replacement window for this kind of product — check the manufacturer's label for your exact model.";
const NO_WINDOW_NOTE = "Check the manufacturer's label for replacement guidance.";
const CONSUMABLES = new Set(["breast_milk", "formula", "baby_food"]);

/** Stops a bottle or storage bag from carrying milk's or formula's few-day window. */
export function correctFeedingGear(r: ProductSearchResult): ProductSearchResult {
  if (!CONSUMABLES.has(r.category)) return r;
  const gear = feedingGearKind(r.name);
  if (!gear) return r;
  const category = gear === "bottle" ? "bottle" : "";
  const days = CATEGORY_DEFAULT_DAYS[category] ?? 0;
  return {
    ...r,
    category,
    safe_use_duration_days: days,
    safe_use_notes: days ? TYPICAL_NOTE : NO_WINDOW_NOTE,
    cpsc_product_type: category,
  };
}

/**
 * Turns real product listings (from the UPCitemdb keyword search) into
 * search results, used when the AI lookup returns nothing. Their names are
 * real retail names, which is what the recall matcher needs anyway.
 */
export function listingsToSearchResults(
  listings: Array<{ name: string; brand: string | null; category?: string | null }>,
): ProductSearchResult[] {
  return listings.slice(0, 5).map((l) => {
    const category = guessListingCategory(l.name, l.category);
    const days = CATEGORY_DEFAULT_DAYS[category] ?? 0;
    return {
      name: l.name,
      brand: l.brand ?? "",
      category,
      model: "",
      safe_use_duration_days: days,
      safe_use_notes: days ? TYPICAL_NOTE : NO_WINDOW_NOTE,
      age_range: "",
      cpsc_product_type: category.replace(/_/g, " "),
    };
  });
}

/** Tried in order: a model that errors (retired, overloaded) or returns nothing falls through to the next. */
const SEARCH_MODELS = ["google/gemini-3-flash-preview", "google/gemini-2.5-flash"];

async function searchListingsByKeyword(
  query: string,
): Promise<Array<{ name: string; brand: string | null; category: string | null }>> {
  const words = query.trim().split(/\s+/).filter(Boolean);
  // Full text first, then shorter versions ("munchkin high chair" → "munchkin high").
  const attempts = [words.join(" ")];
  for (let n = words.length - 1; n >= 2 && attempts.length < 3; n--) attempts.push(words.slice(0, n).join(" "));
  for (const q of attempts) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(
        `https://api.upcitemdb.com/prod/trial/search?s=${encodeURIComponent(q)}`,
        { signal: controller.signal, headers: { "User-Agent": "PeaceOfMine/1.0" } },
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        items?: Array<{ title?: unknown; brand?: unknown; category?: unknown }>;
      };
      const items = (json.items ?? [])
        .filter((i) => typeof i.title === "string" && i.title)
        .map((i) => ({
          name: i.title as string,
          brand: typeof i.brand === "string" && i.brand ? i.brand : null,
          category: typeof i.category === "string" ? i.category : null,
        }));
      if (items.length > 0) return items;
    } catch {
      // timeout / network — try the next, shorter query
    } finally {
      clearTimeout(timer);
    }
  }
  return [];
}

export const searchProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { query: string }) => {
    const query = typeof data?.query === "string" ? data.query.trim() : "";
    if (query.length > MAX_QUERY_LENGTH) {
      throw new Error("Search is too long — try a shorter product name.");
    }
    return { query };
  })
  .handler(async ({ data, context }): Promise<ProductSearchResult[]> => {
    const { query } = data;
    if (query.length < 2) return [];

    // Real listings first: the saved product list plus the outside product
    // databases. The AI names products from these instead of from memory
    // alone, which is what missed newer models.
    const [saved, outside] = await Promise.all([
      searchCatalogTable(context.supabase as unknown as SupabaseLike, query).catch(() => []),
      fetchProductListings(query).catch(() => []),
    ]);
    const known = mergeSearchResults(saved, outside);

    const apiKey = process.env.LOVABLE_API_KEY;
    if (!apiKey) throw new Error("LOVABLE_API_KEY not configured");

    const gateway = createLovableAiGatewayProvider(apiKey);
    let lastError: unknown = null;
    for (const model of SEARCH_MODELS) {
      try {
        const { text } = await generateText({
          model: gateway(model),
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            {
              role: "user",
              content: `Baby product search: "${query.trim()}"${listingsPrompt(known)}`,
            },
          ],
        });
        const results = parseSearchResponse(text).map(correctFeedingGear);
        if (results.length > 0) return results;
      } catch (err) {
        lastError = err;
        console.error(`[searchProducts] ${model} failed:`, err);
      }
    }

    // AI found nothing (or every model failed): fall back to real store
    // listings so a parent never sees "No matches" for a product that is
    // plainly on shelves. Only fetched here, to spare the shared quota.
    const listings =
      known.length > 0 ? known : await searchListingsByKeyword(query).catch(() => []);
    if (listings.length > 0) return listingsToSearchResults(listings);
    if (lastError) throw lastError instanceof Error ? lastError : new Error("Search failed");
    return [];
  });
