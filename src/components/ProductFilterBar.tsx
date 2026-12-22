import { AlertTriangle, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  REPLACEMENT_FILTERS,
  productFilterOptions,
  type FilterableProduct,
  type ProductFilters,
} from "@/lib/productFilters";

const TRIGGER = "h-auto min-h-11 rounded-xl bg-card font-body";
const ITEM = "min-h-11 font-body";

export function ProductFilterBar({
  products,
  shown,
  search,
  filters,
  onChange,
}: {
  products: FilterableProduct[];
  shown: FilterableProduct[];
  /** Exactly what is typed, spaces included. */
  search: string;
  /** Already checked against the saved products (activeProductFilters). */
  filters: ProductFilters;
  onChange: (next: ProductFilters) => void;
}) {
  const { categories, years } = productFilterOptions(products);
  const filtering = Boolean(filters.q || filters.category || filters.when);
  const hiddenRecalls =
    products.filter((p) => p.recalled).length - shown.filter((p) => p.recalled).length;
  const pick = (value: string) => (value === "all" ? undefined : value);

  return (
    <div className="mb-4">
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          enterKeyHint="search"
          autoCorrect="off"
          aria-label="Search your products"
          placeholder="Search name or brand"
          value={search}
          onChange={(e) => onChange({ ...filters, q: e.target.value || undefined })}
          onKeyDown={(e) => {
            // Puts the phone keyboard away so the results are visible.
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          className="h-auto min-h-11 rounded-xl bg-card pl-9 font-body text-base md:text-base"
        />
      </div>
      {/* Sized in rem so the two stack when the phone's text size is large. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9.5rem,100%),1fr))] gap-3">
        <div>
          <label
            htmlFor="product-category"
            className="mb-1.5 block font-body text-xs font-semibold"
          >
            Category
          </label>
          <Select
            value={filters.category ?? "all"}
            onValueChange={(v) => onChange({ ...filters, category: pick(v) })}
          >
            <SelectTrigger id="product-category" className={TRIGGER}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className={ITEM}>
                All categories
              </SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.value} value={c.value} className={ITEM}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label htmlFor="product-date" className="mb-1.5 block font-body text-xs font-semibold">
            Date
          </label>
          <Select
            value={filters.when ?? "all"}
            onValueChange={(v) => onChange({ ...filters, when: pick(v) })}
          >
            <SelectTrigger id="product-date" className={TRIGGER}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className={ITEM}>
                All dates
              </SelectItem>
              <SelectGroup>
                <SelectLabel className="font-body text-xs text-muted-foreground">
                  Replacement
                </SelectLabel>
                {REPLACEMENT_FILTERS.map((w) => (
                  <SelectItem key={w.value} value={w.value} className={ITEM}>
                    {w.label}
                  </SelectItem>
                ))}
              </SelectGroup>
              {years.length > 0 && (
                <SelectGroup>
                  <SelectLabel className="font-body text-xs text-muted-foreground">
                    Year bought or added
                  </SelectLabel>
                  {years.map((y) => (
                    <SelectItem key={y} value={y} className={ITEM}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
        </div>
      </div>

      {filtering && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
          <p role="status" className="font-body text-xs text-muted-foreground">
            Showing {shown.length} of {products.length} products
          </p>
          <button
            type="button"
            onClick={() => onChange({})}
            className="min-h-11 font-body text-xs font-semibold text-primary underline underline-offset-2"
          >
            Clear filters
          </button>
        </div>
      )}

      {/* A filter must never quietly hide a recalled product. */}
      {hiddenRecalls > 0 && (
        <button
          type="button"
          onClick={() => onChange({})}
          className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-2xl bg-destructive/15 px-3 py-2 text-left font-body text-xs font-semibold text-destructive"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {hiddenRecalls === 1
            ? "1 recalled product is hidden by these filters. Show all"
            : `${hiddenRecalls} recalled products are hidden by these filters. Show all`}
        </button>
      )}
    </div>
  );
}
