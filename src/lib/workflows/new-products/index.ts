import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { addNewProducts, findNewProducts, logNewProductSearch } from "@/lib/newProducts.server";
import { PRODUCT_AREAS } from "@/lib/newProducts";

export const newProducts = createWorkflow({
  id: "new-products",
  version: "v1",
  description: "Searches the web for newly launched baby and kids products and adds them to product search.",
}).handler(async (ctx) => {
  const now = await ctx.now({
    id: "search-date",
    meta: { title: "Note today's date", description: "Sets the range of launch dates to search." },
  });
  const results = await Promise.all(
    PRODUCT_AREAS.map((area) =>
      ctx.step(
        `search-${area.key}`,
        async () => {
          try {
            return { products: await findNewProducts(area.key, new Date(now)), failed: null };
          } catch (err) {
            // One area that can't be searched must not lose the others.
            console.error("[new-products]", area.key, err);
            return { products: [], failed: area.label };
          }
        },
        {
          timeout: 600000,
          meta: {
            title: "Search for new products",
            description: "Searches the web for baby and kids products launched in the last five weeks.",
            group: { id: "product-areas", label: "Product areas" },
          },
        },
      ),
    ),
  );
  const found = results.flatMap((r) => r.products);
  const added = await ctx.step("add-products", () => addNewProducts(found), {
    retry: { maxAttempts: 3 },
    meta: { title: "Add new products", description: "Adds the products that product search doesn't have yet." },
  });
  await ctx.step(
    "log-search",
    () =>
      logNewProductSearch({
        found: found.length,
        added,
        failedAreas: results.flatMap((r) => (r.failed ? [r.failed] : [])),
      }),
    { meta: { title: "Save to the test log", description: "Records what was found and added in the admin test log." } },
  );
  return { found: found.length, added: added.length };
});
