import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Check, Loader2, Package, Plus, AlertTriangle, ScanLine } from "lucide-react";
import { CribIllustration } from "@/components/EmptyIllustration";
import { BottomNav } from "@/components/BottomNav";
import { ChildSwitcher } from "@/components/ChildSwitcher";
import { Button } from "@/components/ui/button";
import { useActiveChild } from "@/hooks/useActiveChild";
import { useProGate } from "@/hooks/useProGate";
import { ProductInfoFooter } from "@/components/ProductInfoFooter";
import { CategoryBadge } from "@/components/CategoryBadge";
import { ProductFilterBar } from "@/components/ProductFilterBar";
import { productIllustration } from "@/lib/foodIllustrations";

import { formatMonthYear, isOverdue } from "@/lib/predictions";
import { CATEGORY_BY_KEY, categoryFromLabel, type CategoryKey } from "@/lib/productCategories";
import { isOnboardingPlaceholderProduct } from "@/lib/onboardingPlaceholderProduct";
import { guidelineCaption } from "@/lib/guidelineStatus";
import {
  activeProductFilters,
  filterProducts,
  parseProductFilters,
  rememberProductFilters,
  sortByUrgency,
  type ProductFilters,
} from "@/lib/productFilters";
import { canMarkReplaced, markProductReplaced, type ReplacedFields } from "@/lib/markReplaced";
import { friendlyError } from "@/lib/errors";
import { hapticSuccess } from "@/lib/haptic";
import { requestGuidelines, useGuidelinesInFlight } from "@/lib/guidelinesInFlight";

// Products this session already tried to backfill, so a lookup that keeps
// failing isn't retried on every visit.
const backfillTried = new Set<string>();
const NO_GUIDELINE_CATEGORIES = new Set(["baby_food", "formula", "breast_milk"]);

export const Route = createFileRoute("/_authenticated/products")({
  validateSearch: parseProductFilters,
  ssr: false,
  component: ProductsPage,
  head: () => ({ meta: [
      { name: "description", content: "Products in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:title", content: "Products \u2014 Peace of Mine" },
      { property: "og:description", content: "Products in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },{ title: "Products — Peace of Mine" }] }),
});

type Product = {
  id: string;
  name: string;
  brand: string | null;
  size: string | null;
  category: string | null;
  added_at: string | null;
  replace_at: string | null;
  predicted_replacement_date: string | null;
  recalled: boolean;
  child_id: string | null;
  // Fetched only to run isOnboardingPlaceholderProduct() below, not
  // rendered directly.
  model: string | null;
  barcode: string | null;
  notes: string | null;
  purchased_at: string | null;
}; type _PhotoRemoved = never;

function ProductsPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { activeChildId } = useActiveChild();
  const { isPro, loading: subscriptionLoading } = useProGate();
  const guidelineRequests = useGuidelinesInFlight();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let q: any = supabase
        .from("products")
        .select(
          "id, name, brand, size, category, added_at, replace_at, predicted_replacement_date, recalled, child_id, model, barcode, notes, purchased_at",
        )
        .order("created_at", { ascending: false });
      if (activeChildId) q = q.or(`child_id.eq.${activeChildId},child_id.is.null`);
      const { data, error } = await q;
      if (cancelled) return;
      if (error) toast.error(error.message);
      else {
        // Client-side safety net for a since-fixed onboarding bug that
        // inserted a placeholder row per selected category directly into
        // `products` (see supabase/migrations/20260717000000_
        // category_watchlist_fix_onboarding_products.sql, which cleans
        // these up server-side) — filtered here too so the list is
        // correct immediately, independent of whether that migration has
        // reached this database yet.
        const rows = (data ?? []) as Product[];
        setProducts(rows.filter((p) => !isOnboardingPlaceholderProduct(p)));
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [activeChildId, guidelineRequests.settled]);

  // Self-heal: a Pro product whose guideline lookup never finished (app
  // closed mid-request, a timeout) gets it requested again here, a few at a
  // time. The daily reminders-health check reports anything still missing.
  useEffect(() => {
    if (!isPro || subscriptionLoading || products.length === 0) return;
    let cancelled = false;
    (async () => {
      const candidates = products.filter(
        (p) =>
          !backfillTried.has(p.id) &&
          !guidelineRequests.ids.has(p.id) &&
          !NO_GUIDELINE_CATEGORIES.has(categoryFromLabel(p.category)?.key ?? ""),
      );
      if (candidates.length === 0) return;
      const { data } = await supabase
        .from("product_guidelines")
        .select("product_id")
        .in("product_id", candidates.map((p) => p.id));
      if (cancelled) return;
      const have = new Set((data ?? []).map((g) => g.product_id as string));
      for (const p of candidates.filter((c) => !have.has(c.id)).slice(0, 3)) {
        backfillTried.add(p.id);
        requestGuidelines(p.id).catch(() => {});
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run when the list or plan changes, not per in-flight tick
  }, [products, isPro, subscriptionLoading]);

  // Typing is kept here as well as in the address, which updates a moment
  // later and would otherwise drop fast keystrokes.
  const [query, setQuery] = useState(search.q ?? "");
  useEffect(() => {
    if (!search.q) setQuery("");
  }, [search.q]);

  const filters = activeProductFilters(products, { ...search, q: query });
  const shown = sortByUrgency(filterProducts(products, filters));
  const setFilters = (next: ProductFilters) => {
    setQuery(next.q ?? "");
    void navigate({ to: "/products", search: next, replace: true });
  };

  const [replacingId, setReplacingId] = useState<string | null>(null);
  const patchProduct = (id: string, fields: ReplacedFields) =>
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, ...fields } : p)));

  async function markReplaced(product: Product) {
    if (replacingId) return;
    setReplacingId(product.id);
    try {
      const { fields, nextDate, undo } = await markProductReplaced(product.id);
      patchProduct(product.id, fields);
      hapticSuccess();
      toast.success(`${product.name} marked as replaced`, {
        description: nextDate
          ? `We'll remind you again around ${formatMonthYear(nextDate)}.`
          : "We don't have a replacement date for the new one yet.",
        duration: 8000,
        action: {
          label: "Undo",
          onClick: () => {
            undo()
              .then((before) => patchProduct(product.id, before))
              .catch((err) => toast.error(friendlyError(err?.message ?? err)));
          },
        },
      });
    } catch (err) {
      toast.error(friendlyError((err as { message?: string })?.message ?? err));
    } finally {
      setReplacingId(null);
    }
  }

  useEffect(() => {
    rememberProductFilters({ q: search.q, category: search.category, when: search.when });
  }, [search.q, search.category, search.when]);

  return (
    <div className="flex min-h-screen flex-col bg-background pb-28 animate-fade-in">
      <header className="px-5 pt-10 pb-6 sm:px-6">
        <div className="mx-auto flex max-w-md flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-body text-xs font-semibold uppercase tracking-[0.2em] text-accent">
              Your baby gear
            </p>
            <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">Products</h1>
          </div>
          <div className="flex items-center gap-2">
            <ChildSwitcher />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-full px-3 font-body text-xs font-semibold"
              onClick={() => navigate({ to: "/products/scan" })}
            >
              <ScanLine className="mr-1 h-3.5 w-3.5" /> Scan
            </Button>
            <Button
              type="button"
              size="sm"
              className="rounded-full bg-primary px-4 font-body text-xs font-semibold"
              onClick={() => navigate({ to: "/products/new" })}
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> Add
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 px-5 sm:px-6">
        <div className="mx-auto max-w-md">
          {loading ? (
            <div className="flex justify-center pt-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : products.length === 0 ? (
            <EmptyProducts onAdd={() => navigate({ to: "/products/new" })} />
          ) : (
            <>
              {products.length > 1 && (
                <ProductFilterBar
                  products={products}
                  shown={shown}
                  search={query}
                  filters={filters}
                  onChange={setFilters}
                />
              )}
              {shown.length === 0 && (
                <p className="rounded-2xl border border-dashed border-border p-4 font-body text-sm text-muted-foreground">
                  No products match these filters. Everything you've saved is still here.
                </p>
              )}
              <ul className="space-y-3">
                {shown.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    isPro={isPro}
                    subscriptionLoading={subscriptionLoading}
                    inFlight={guidelineRequests.ids.has(p.id)}
                    replacing={replacingId === p.id}
                    onReplaced={() => void markReplaced(p)}
                  />
                ))}
              </ul>
              <ProductInfoFooter className="mt-5 text-center" />
            </>
          )}
        </div>
      </main>

      <BottomNav />
    </div>
  );
}

function ProductCard({
  product,
  isPro,
  subscriptionLoading,
  inFlight,
  replacing,
  onReplaced,
}: {
  product: Product;
  isPro: boolean;
  subscriptionLoading: boolean;
  inFlight: boolean;
  replacing: boolean;
  onReplaced: () => void;
}) {
  const cat = categoryFromLabel(product.category) ?? CATEGORY_BY_KEY.other;
  const meta = [product.brand, product.size, cat?.label ?? product.category].filter(Boolean).join(" · ");

  const replaceDate = product.predicted_replacement_date ?? product.replace_at;
  const caption = guidelineCaption({
    inFlight,
    isPro,
    subscriptionLoading,
    recallReady: Boolean(product.brand?.trim() || product.barcode?.trim()),
  });

  return (
    <li className="rounded-3xl border border-border/60 bg-card transition-colors hover:border-primary/40">
      <Link
        to="/products/$id"
        params={{ id: product.id }}
        className="block rounded-3xl p-4"
      >
        {product.recalled && (
          <div className="mb-3 flex items-center gap-2 rounded-2xl bg-destructive/15 px-3 py-2 font-body text-xs font-semibold text-destructive">
            <AlertTriangle className="h-3.5 w-3.5" /> RECALL — tap to review
          </div>
        )}
        <div className="flex items-start gap-3">
          <CategoryBadge
            icon={cat.icon}
            illustration={productIllustration(product.name, cat.key, cat.illustration)}
            className="h-14 w-14"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-base font-semibold tracking-tight">{product.name}</p>
            {meta && <p className="mt-0.5 truncate font-body text-xs text-muted-foreground">{meta}</p>}
            <div className="mt-2 flex flex-wrap gap-2 font-body text-[0.6875rem]">
              {replaceDate && (
                <span
                  className={
                    isOverdue(replaceDate)
                      ? "rounded-full bg-destructive/15 px-2.5 py-1 font-semibold text-destructive"
                      : "rounded-full bg-sand/60 px-2.5 py-1 text-foreground/70"
                  }
                >
                  {isOverdue(replaceDate) ? "Replace overdue" : "Replace"} ·{" "}
                  {formatMonthYear(replaceDate)}
                </span>
              )}
              {!replaceDate && (
                <span className="font-body text-[0.6875rem] text-muted-foreground">{caption.text}</span>
              )}
            </div>
          </div>
        </div>
      </Link>
      {canMarkReplaced(product) && (
        <div className="px-4 pb-4">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={replacing}
            onClick={onReplaced}
            aria-label={`Mark ${product.name} as replaced`}
            className="h-auto min-h-11 w-full rounded-full font-body text-xs font-semibold"
          >
            {replacing ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="mr-1 h-3.5 w-3.5" />
            )}
            Mark as replaced
          </Button>
        </div>
      )}
    </li>
  );
}

function EmptyProducts({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="rounded-3xl border border-dashed border-border bg-card/40 px-6 py-12 text-center animate-scale-in">
      <CribIllustration className="mx-auto mb-2 h-24 w-24" />
      <p className="font-display text-lg font-semibold tracking-tight">Your gear lives here</p>
      <p className="mx-auto mt-1.5 max-w-xs font-body text-sm text-muted-foreground">
        Add the products you use and we'll watch for recalls and let you know when to replace them.
      </p>
      <Button
        type="button"
        className="mt-5 rounded-full bg-primary px-5 font-body text-xs font-semibold"
        onClick={onAdd}
      >
        <Plus className="mr-1 h-3.5 w-3.5" /> Add your first product
      </Button>
    </div>
  );
}

// satisfy unused import warning when type-only used
export type _CK = CategoryKey;
