// Finds baby and kids products launched recently and adds them to the
// name-only product directory that product search reads. Run by the
// new-products workflow. Listing a product says nothing about recalls: recall
// status still comes only from official notices.
import { streamResponse } from "@lovable.dev/ai-gateway";
import { CATEGORIES } from "@/lib/productCategories";
import {
  acceptProducts,
  isSameProduct,
  LOOKBACK_DAYS,
  NEW_PRODUCT_SOURCE,
  normalizeUrl,
  PRODUCT_AREAS,
  type FoundProduct,
  type NewDirectoryProduct,
  type ProductAreaKey,
} from "@/lib/newProducts";

const CATEGORY_KEYS: string[] = CATEGORIES.map((c) => c.key);
const day = (d: Date) => d.toISOString().slice(0, 10);

export async function findNewProducts(area: ProductAreaKey, now: Date): Promise<NewDirectoryProduct[]> {
  const topic = PRODUCT_AREAS.find((a) => a.key === area)!;
  const to = day(now);
  const from = day(new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000));

  const stream = await streamResponse({
    model: "openai/gpt-6-astra",
    tools: [{ type: "web_search" }],
    include: ["web_search_call.action.sources"],
    input: `Search the web for baby and kids products that first went on sale, or were officially announced, in the United States between ${from} and ${to}.
Only this area: ${topic.prompt}.
Use manufacturer announcements or authorized US baby gear retailers as the sources for products. You may search news to find leads, but the source_url must be the manufacturer or retailer confirming the product. Search several times with different brands and product types, and list every product you can support, up to 25.
Rules:
- Only products whose launch or announcement date in that range is stated on a page you found. Leave out new colors, sales, reviews of older products and anything you are unsure of.
- name: the exact product name including its model, without colors. brand: the brand on the product.
- launch_date: YYYY-MM-DD, the launch or announcement date the page states.
- source_url: the page that states it.
- An empty list is a correct answer when nothing qualifies.`,
    text: {
      format: {
        type: "json_schema",
        name: "new_products",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["products"],
          properties: {
            products: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["name", "brand", "category", "launch_date", "source_url"],
                properties: {
                  name: { type: "string" },
                  brand: { type: "string" },
                  category: { type: "string", enum: CATEGORY_KEYS },
                  launch_date: { type: "string" },
                  source_url: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  });

  const pagesSeen = new Set<string>();
  let text: string | null = null;
  for await (const event of stream) {
    if (event.type !== "response.completed") continue;
    for (const item of event.response.output) {
      if (item.type === "web_search_call") {
        const action = item.action as { url?: string | null; sources?: Array<{ url?: string }> } | undefined;
        for (const url of [action?.url, ...(action?.sources ?? []).map((s) => s.url)]) {
          const page = url ? normalizeUrl(url) : null;
          if (page) pagesSeen.add(page);
        }
      } else if (item.type === "message") {
        for (const part of item.content) if (part.type === "output_text") text = part.text;
      }
    }
  }
  if (!text) throw new Error(`The product search for ${topic.label} returned no answer`);
  const parsed = JSON.parse(text) as { products: FoundProduct[] };
  return acceptProducts(parsed.products, { pagesSeen, categories: new Set(CATEGORY_KEYS), from, to });
}

/** Adds the products search doesn't already have. Returns the ones added. */
export async function addNewProducts(found: NewDirectoryProduct[]): Promise<NewDirectoryProduct[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const fresh: NewDirectoryProduct[] = [];
  for (const brand of new Set(found.map((p) => p.brand))) {
    const { data: known, error } = await supabaseAdmin
      .from("product_search_index")
      .select("name, brand")
      .ilike("brand", brand.replace(/[\\%_]/g, (c) => `\\${c}`))
      .limit(1000);
    if (error) throw new Error(error.message);
    for (const p of found.filter((f) => f.brand === brand)) {
      const same = (k: { name: string | null; brand: string | null }) =>
        isSameProduct(p, { name: k.name ?? "", brand: k.brand });
      if (!(known ?? []).some(same) && !fresh.some(same)) fresh.push(p);
    }
  }
  if (!fresh.length) return [];
  const { data, error } = await supabaseAdmin
    .from("product_directory")
    .upsert(
      fresh.map((p) => ({
        name: p.name,
        brand: p.brand,
        category: p.category,
        source: NEW_PRODUCT_SOURCE,
        raw: { launch_date: p.launch_date, source_url: p.source_url },
      })),
      { onConflict: "brand,name", ignoreDuplicates: true },
    )
    .select("name");
  if (error) throw new Error(error.message);
  const added = new Set((data ?? []).map((r) => r.name));
  return fresh.filter((p) => added.has(p.name));
}

/** Writes the search to the admin test log. */
export async function logNewProductSearch(run: {
  found: number;
  added: NewDirectoryProduct[];
  failedAreas: string[];
}): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("recall_health_checks").insert({
    trigger: "product_finder",
    status: run.failedAreas.length === PRODUCT_AREAS.length ? "fail" : run.failedAreas.length ? "warn" : "pass",
    checks: [
      {
        key: "search",
        label: "Searched for newly launched products",
        status: run.failedAreas.length ? "warn" : "pass",
        detail:
          `${run.found} found, ${run.added.length} added to product search; the rest were already there.` +
          (run.failedAreas.length ? ` Couldn't search: ${run.failedAreas.join("; ")}.` : ""),
      },
      ...run.added.map((p, i) => ({
        key: `product_${i}`,
        label: p.name,
        status: "pass",
        detail: `Announced / launched ${p.launch_date} · ${p.source_url}`,
      })),
    ],
  });
  if (error) throw new Error(error.message);
}
