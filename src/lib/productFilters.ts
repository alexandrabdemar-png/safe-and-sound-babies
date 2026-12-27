// Filters for the saved-products list: category, plus one date choice that is
// either a replacement timeframe (the same ones Alerts offers) or the year the
// product was bought (or added, when no purchase date was saved).
import { REVIEW_WINDOWS, withinReviewWindow } from "@/lib/alertReminders";
import { isOverdue } from "@/lib/predictions";
import { CATEGORY_BY_KEY, categoryFromLabel, type CategoryKey } from "@/lib/productCategories";

export type FilterableProduct = {
  name: string;
  brand: string | null;
  category: string | null;
  added_at: string | null;
  purchased_at: string | null;
  replace_at: string | null;
  predicted_replacement_date: string | null;
  recalled: boolean;
};

export type ProductFilters = { q?: string; category?: string; when?: string };

export const REPLACEMENT_FILTERS = [
  { value: "overdue", label: "Replace overdue" },
  ...REVIEW_WINDOWS.filter((w) => w.value !== "all"),
];

export function parseProductFilters(search: Record<string, unknown>): ProductFilters {
  const { q, category, when } = search;
  return {
    ...((typeof q === "string" && q) || typeof q === "number" ? { q: String(q) } : {}),
    ...(typeof category === "string" && category ? { category } : {}),
    // A hand-typed ?when=2026 arrives as a number.
    ...((typeof when === "string" && when) || typeof when === "number"
      ? { when: String(when) }
      : {}),
  };
}

export function productCategoryKey(product: Pick<FilterableProduct, "category">): CategoryKey {
  return categoryFromLabel(product.category)?.key ?? "other";
}

export function productYear(
  product: Pick<FilterableProduct, "added_at" | "purchased_at">,
): string | null {
  const iso = product.purchased_at ?? product.added_at;
  if (!iso) return null;
  const year = new Date(iso).getFullYear();
  return Number.isNaN(year) ? null : String(year);
}

/** Only choices that some saved product has: categories A–Z ("other" last), newest year first. */
export function productFilterOptions(products: FilterableProduct[]) {
  const categories = [...new Set(products.map(productCategoryKey))]
    .map((key) => ({ value: key as string, label: CATEGORY_BY_KEY[key].label }))
    .sort(
      (a, b) =>
        Number(a.value === "other") - Number(b.value === "other") || a.label.localeCompare(b.label),
    );
  const years = [...new Set(products.map(productYear).filter((y): y is string => y !== null))].sort(
    (a, b) => b.localeCompare(a),
  );
  return { categories, years };
}

/** Drops a choice that no longer exists, e.g. after switching child, so the list never looks empty for no reason. */
export function activeProductFilters(
  products: FilterableProduct[],
  filters: ProductFilters,
): ProductFilters {
  const { categories, years } = productFilterOptions(products);
  const { category, when } = filters;
  const q = filters.q?.trim();
  return {
    ...(q ? { q } : {}),
    ...(category && categories.some((c) => c.value === category) ? { category } : {}),
    ...(when && (years.includes(when) || REPLACEMENT_FILTERS.some((w) => w.value === when))
      ? { when }
      : {}),
  };
}

function matchesWhen(product: FilterableProduct, when: string, now: Date): boolean {
  if (!REPLACEMENT_FILTERS.some((w) => w.value === when)) return productYear(product) === when;
  const replaceDate = (product.predicted_replacement_date ?? product.replace_at)?.slice(0, 10);
  if (!replaceDate) return false;
  return when === "overdue"
    ? isOverdue(replaceDate, now.toISOString().slice(0, 10))
    : withinReviewWindow(replaceDate, when, now);
}

/** Every typed word must appear in the name, brand or category. */
function matchesSearch(product: FilterableProduct, q: string): boolean {
  const text = [product.name, product.brand, CATEGORY_BY_KEY[productCategoryKey(product)].label]
    .join(" ")
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** Recalled first, then overdue (longest overdue on top), then the order given. */
export function sortByUrgency<T extends FilterableProduct>(products: T[], now = new Date()): T[] {
  const today = now.toISOString().slice(0, 10);
  const due = (p: T) => p.predicted_replacement_date ?? p.replace_at;
  const rank = (p: T) => (p.recalled ? 0 : isOverdue(due(p), today) ? 1 : 2);
  return [...products].sort(
    (a, b) => rank(a) - rank(b) || (rank(a) === 1 ? (due(a) ?? "").localeCompare(due(b) ?? "") : 0),
  );
}

export function filterProducts<T extends FilterableProduct>(
  products: T[],
  { q, category, when }: ProductFilters,
  now = new Date(),
): T[] {
  return products.filter(
    (p) =>
      (!q || matchesSearch(p, q)) &&
      (!category || productCategoryKey(p) === category) &&
      (!when || matchesWhen(p, when, now)),
  );
}

// The product page's "Products" link returns to the list as the parent left it.
let lastFilters: ProductFilters = {};
export function rememberProductFilters(filters: ProductFilters): void {
  lastFilters = filters;
}
export function lastProductFilters(): ProductFilters {
  return lastFilters;
}
