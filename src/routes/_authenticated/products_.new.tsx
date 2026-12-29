import { RecallApplicabilityControl } from "@/components/RecallApplicabilityControl";
import { requestGuidelines } from "@/lib/guidelinesInFlight";
import { logError } from "@/lib/sanitize-error";
import { addLocalDays, localDateToTimestamp, localISODate } from "@/lib/localDate";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { Component, useEffect, useMemo, useRef, useState, type ReactNode, cloneElement, isValidElement } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ExternalLink,
  Loader2,
  Search,
  ShieldCheck,
  Sparkles,
  ScanLine,
  Camera,
  X,
} from "lucide-react";
import { checkRecallsWithStatus, recallVerificationUrl, recallSourceLabel, recordRecallInDb, stampRecallCheckedAt, type RecallHit } from "@/lib/recallCheck";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useActiveChild } from "@/hooks/useActiveChild";

import { CATEGORIES, type CategoryKey } from "@/lib/productCategories";
import { formCategoryFor, suggestionQuery } from "@/lib/productSuggestion";
import { useProductSuggestions } from "@/hooks/useProductSuggestions";
import { knownBrandIn } from "../../../supabase/functions/_shared/possibleRecall";
import { CategoryBadge } from "@/components/CategoryBadge";
import { ProductInfoFooter } from "@/components/ProductInfoFooter";
import { RecallDateNotice } from "@/components/RecallDateNotice";
import { resolveCarSeatReplaceAt } from "@/lib/carSeatExpiration";

// Server functions are imported dynamically to prevent module-level evaluation
// crashing the page if the server environment or API keys aren't available.
type ProductSearchResult = {
  name: string;
  brand: string;
  category: string;
  model: string;
  safe_use_duration_days: number;
  safe_use_notes: string;
  age_range: string;
  cpsc_product_type: string;
};

async function runSearchProducts(query: string): Promise<ProductSearchResult[]> {
  const { searchProducts } = await import("@/lib/searchProducts.functions");
  return searchProducts({ data: { query } });
}

async function runLookupGuidelines(productId: string): Promise<void> {
  // Tracked so the list shows "Fetching…" only while this runs; Free
  // accounts get a "pro_required" outcome, which needs no handling here.
  await requestGuidelines(productId);
}

// ─── Error boundary for AI search ────────────────────────────────────────────

class SearchErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    logError("[ProductSearchAI] render error:", err);
  }
  render() {
    if (this.state.failed) return null; // silently hide — manual form still works
    return this.props.children;
  }
}

export type NewProductSearch = { name?: string; brand?: string; category?: string; from?: "photo" };

export const Route = createFileRoute("/_authenticated/products_/new")({
  ssr: false,
  // Prefill from "Show us your product" (photo identification). Nothing is
  // saved until the parent reviews the form and taps Save.
  validateSearch: (s: Record<string, unknown>): NewProductSearch => ({
    name: typeof s.name === "string" ? s.name.slice(0, 120) : undefined,
    brand: typeof s.brand === "string" ? s.brand.slice(0, 80) : undefined,
    category: typeof s.category === "string" ? s.category.slice(0, 40) : undefined,
    from: s.from === "photo" ? "photo" : undefined,
  }),
  component: NewProductPage,
  head: () => ({ meta: [
      { name: "description", content: "Add product in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:title", content: "Add product \u2014 Peace of Mine" },
      { property: "og:description", content: "Add product in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },{ title: "Add product — Peace of Mine" }] }),
});

const RECALL_CHECK_UNFINISHED =
  "Saved, but we couldn't finish the recall check. Use Registry & Hand-Me-Down Check in a few minutes to try again.";

const toISODate = localISODate;
const addDays = addLocalDays;

function formatDate(iso: string) {
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// ─── Main page ────────────────────────────────────────────────────────────────

function NewProductPage() {
  const navigate = useNavigate();

  const { activeChildId, children: childOptions } = useActiveChild();
  const [saving, setSaving] = useState(false);
  const prefill = Route.useSearch();
  const [photoDetailsOpen, setPhotoDetailsOpen] = useState(prefill.from === "photo");
  const [category, setCategory] = useState<CategoryKey | "">(
    CATEGORIES.some((c) => c.key === prefill.category) ? (prefill.category as CategoryKey) : "",
  );
  const [name, setName] = useState(prefill.name ?? "");
  const [formChildId, setFormChildId] = useState<string | null>(null);
  const [brand, setBrand] = useState(prefill.brand ?? "");
  const [barcode, setBarcode] = useState("");
  const [purchasedAt, setPurchasedAt] = useState(toISODate(new Date()));
  const [carSeatExpiry, setCarSeatExpiry] = useState("");
  const [carSeatManufactureDate, setCarSeatManufactureDate] = useState("");
  const [swaddleSize, setSwaddleSize] = useState("");
  const [otherCategoryDetail, setOtherCategoryDetail] = useState("");
  const [lotNumber, setLotNumber] = useState("");
  // Which box the parent is typing in: matches show under that box. Null
  // until they type, so opening a prefilled form doesn't start a search.
  const [suggestFor, setSuggestFor] = useState<"name" | "brand" | null>(null);
  const suggestions = useProductSuggestions(suggestFor ? suggestionQuery(name, brand) : null, runSearchProducts);
  // Replacement window of the match they picked, as the search box above uses.
  const [pickedWindowDays, setPickedWindowDays] = useState(0);

  function typeDetail(field: "name" | "brand", value: string) {
    if (field === "name") setName(value);
    else setBrand(value);
    setSuggestFor(field);
    setPickedWindowDays(0);
  }

  function pickSuggestion(r: ProductSearchResult) {
    setName(r.name.slice(0, 120));
    if (r.brand) setBrand(r.brand.slice(0, 80));
    const picked = formCategoryFor(r);
    if (picked) setCategory(picked);
    setPickedWindowDays(r.safe_use_duration_days);
    setSuggestFor(null);
  }

  // Sheet state for AI-picked product
  const [sheetProduct, setSheetProduct] = useState<ProductSearchResult | null>(null);

  // Recall modal state
  const [recallModal, setRecallModal] = useState<{
    hit: RecallHit;
    productName: string;
    productId: string;
  } | null>(null);

  const computedReplaceAt = useMemo(() => {
    if (category === "car_seat") return resolveCarSeatReplaceAt(carSeatExpiry, carSeatManufactureDate) ?? "";
    if (pickedWindowDays > 0 && purchasedAt) return addDays(purchasedAt, pickedWindowDays);
    return "";
  }, [category, carSeatExpiry, carSeatManufactureDate, pickedWindowDays, purchasedAt]);

  const activeCategory = CATEGORIES.find((c) => c.key === category);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!category) {
      toast.error("Pick a category");
      return;
    }
    if (!name.trim()) {
      toast.error("Give your product a name");
      return;
    }

    setSaving(true);
    // A brand typed into the name is what recall matching needs most.
    const savedBrand = brand.trim() || knownBrandIn(name) || null;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) throw new Error("Not signed in");
      const { data: inserted, error } = await supabase
        .from("products")
        .insert({
          user_id: session.user.id,
          child_id: formChildId ?? activeChildId,
          name: name.trim(),
          brand: savedBrand,
          category: activeCategory?.label ?? category,
          barcode: barcode.trim() || null,
          purchased_at: purchasedAt ? localDateToTimestamp(purchasedAt) : null,
          added_at: new Date().toISOString(),
          replace_at: computedReplaceAt || null,
          size: category === "sleep_sack" ? swaddleSize.trim() || null : null,
          product_type: category === "car_seat" ? "car_seat" : "other",
          manufacture_date: category === "car_seat" ? carSeatManufactureDate || null : null,
          // The DB trigger only auto-fills expiration_date from
          // manufacture_date when expiration_date is null — an explicit
          // sticker date needs to be stored directly or the daily
          // expiration-alert cron never engages for it.
          expiration_date: category === "car_seat" ? carSeatExpiry || null : null,
          // Not shown back to the user anywhere yet — collected so we can
          // see what categories people are asking for and consider adding
          // them as real options later.
          notes: category === "other" && otherCategoryDetail.trim()
            ? `Suggested category: ${otherCategoryDetail.trim()}`
            : null,
          lot_number: lotNumber.trim() || null,
        } as never)
        .select("id")
        .single();
      if (error) throw error;
      const productId = (inserted as { id: string } | null)?.id;
      if (productId) {
        runLookupGuidelines(productId).catch((err) => {
          console.warn(
            "[guidelines] lookup failed:",
            err instanceof Error ? err.message : "unknown",
          );
        });

        // Inline recall check — must complete before navigating
        const { hit, incomplete } = await checkRecallsWithStatus(name.trim(), { category, brand: savedBrand });
        if (incomplete && !hit) toast.warning(RECALL_CHECK_UNFINISHED, { duration: 8000 });
        else void stampRecallCheckedAt(productId);
        if (hit) {
          await recordRecallInDb(productId, hit);
          setPhotoDetailsOpen(false);
          setRecallModal({ hit, productName: name.trim(), productId });
          return; // wait for user to dismiss modal before navigating
        }
      }
      toast.success("Saved — fetching safety guidelines");
      navigate({ to: "/products" });
    } catch (err) {
      logError("[products/new] handleSubmit error:", err);
      toast.error(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  const manualForm = (
          <form id="manual-product-details" onSubmit={handleSubmit} className="space-y-6">
            {childOptions.length > 1 && (
              <Field label="For">
                <select
                  value={formChildId ?? activeChildId ?? ""}
                  onChange={(e) => setFormChildId(e.target.value)}
                  className="h-12 w-full rounded-2xl border border-border bg-card px-4 font-body text-base"
                >
                  {childOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            {prefill.from === "photo" && (
            <Field label="Product name" required>
              <Input
                id="product-name"
                aria-label="Product name"
                value={name}
                onChange={(e) => typeDetail("name", e.target.value)}
                autoComplete="off"
                placeholder="e.g. Nuna Pipa Lite"
                maxLength={120}
                className="h-12 rounded-2xl bg-card px-4 font-body text-base"
              />
            </Field>
            )}
            {prefill.from === "photo" && suggestFor === "name" && <ProductSuggestions {...suggestions} onPick={pickSuggestion} />}
            <Field label="Category" required>
              {prefill.from === "photo" ? (
                <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as CategoryKey | "")} className="h-12 w-full rounded-2xl border border-border bg-card px-4 font-body text-base">
                  <option value="">Choose a category</option>
                  {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {CATEGORIES.map((c) => {
                  const active = category === c.key;
                  return (
                    <button
                      type="button"
                      key={c.key}
                      onClick={() => setCategory(c.key)}
                      className={
                        active
                          ? "flex items-center gap-2.5 rounded-2xl border border-primary bg-primary px-3 py-2.5 text-left font-body text-sm font-semibold text-primary-foreground"
                          : "flex items-center gap-2.5 rounded-2xl border border-border bg-card px-3 py-2.5 text-left font-body text-sm text-foreground/80"
                      }
                    >
                      <CategoryBadge
                        icon={c.icon}
                        illustration={c.illustration}
                        className={active ? "h-9 w-9 bg-white/20" : "h-9 w-9"}
                      />
                      <span className="truncate">{c.label}</span>
                    </button>
                  );
                })}
              </div>
              )}
              {activeCategory && (
                <p className="mt-2 flex items-center gap-1.5 font-body text-xs text-muted-foreground">
                  <Sparkles className="h-3 w-3 text-accent" />
                  {activeCategory.hint}
                </p>
              )}
            </Field>

            {prefill.from !== "photo" && (
            <Field label="Product name" required>
              <Input
                id="product-name"
                aria-label="Product name"
                value={name}
                onChange={(e) => typeDetail("name", e.target.value)}
                autoComplete="off"
                placeholder="e.g. Nuna Pipa Lite"
                maxLength={120}
                className="h-12 rounded-2xl bg-card px-4 font-body text-base"
              />
            </Field>
            )}
            {prefill.from !== "photo" && suggestFor === "name" && <ProductSuggestions {...suggestions} onPick={pickSuggestion} />}

            <Field label="Brand (optional)">
              <Input
                aria-label="Brand"
                value={brand}
                onChange={(e) => typeDetail("brand", e.target.value)}
                autoComplete="off"
                placeholder="e.g. Nuna"
                maxLength={80}
                className="h-12 rounded-2xl bg-card px-4 font-body text-base"
              />
              <p className="mt-1.5 font-body text-xs text-muted-foreground">
                Add the brand and exact model if you can. It's how we match your product to recalls.
              </p>
            </Field>
            {suggestFor === "brand" && <ProductSuggestions {...suggestions} onPick={pickSuggestion} />}

            <Field label="Barcode (optional)">
              <Input
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Type barcode if known"
                className="h-12 rounded-2xl bg-card px-4 font-body text-base"
              />
            </Field>

            <Field label="Purchase date (if known)">
              <Input
                type="date"
                value={purchasedAt}
                onChange={(e) => setPurchasedAt(e.target.value)}
                className="h-12 rounded-2xl bg-card px-4 font-body text-base"
              />
              <p className="mt-1.5 font-body text-xs text-muted-foreground">
                Used to help estimate reminders when manufacturer dates aren't available.
              </p>
            </Field>

            <Field label="Lot / batch number (optional)">
              <Input
                value={lotNumber}
                onChange={(e) => setLotNumber(e.target.value)}
                placeholder="e.g. printed on the box or a sticker on the product"
                maxLength={60}
                className="h-12 rounded-2xl bg-card px-4 font-body text-base"
              />
              <p className="mt-1.5 font-body text-xs text-muted-foreground">
                Some recalls only affect specific batches — recording this lets us flag whether your
                exact batch is listed, not just the product name.
              </p>
            </Field>

            {category === "car_seat" && (
              <>
                <Field label="Manufacturer expiration date">
                  <Input
                    type="date"
                    value={carSeatExpiry}
                    onChange={(e) => setCarSeatExpiry(e.target.value)}
                    className="h-12 rounded-2xl bg-card px-4 font-body text-base"
                  />
                  <p className="mt-1.5 font-body text-xs text-muted-foreground">
                    Usually printed on a sticker on the seat shell.
                  </p>
                </Field>

                <Field label="Manufacture date (for hand-me-downs without a legible sticker)">
                  <Input
                    type="date"
                    value={carSeatManufactureDate}
                    onChange={(e) => setCarSeatManufactureDate(e.target.value)}
                    className="h-12 rounded-2xl bg-card px-4 font-body text-base"
                  />
                  <p className="mt-1.5 font-body text-xs text-muted-foreground">
                    {carSeatExpiry
                      ? "Not needed — you already gave the expiration date above."
                      : "Many manufacturers recommend against using a car seat starting around 6 years after manufacture, though exact timelines vary by brand and model. If you don't have the exact expiration date, we'll estimate one from this manufacture date — always confirm against your seat's manual or shell sticker."}
                  </p>
                </Field>

                <div className="rounded-2xl bg-accent/10 px-4 py-3 font-body text-xs leading-relaxed text-foreground/80">
                  <span className="font-semibold">Label it:</span> write your name and phone number
                  on the underside or back of the shell. It helps the seat get back to you if it's
                  ever lost, borrowed, or separated from your child — at daycare, a rideshare, or in
                  an accident.
                </div>
              </>
            )}

            {category === "sleep_sack" && (
              <Field label="Current size / weight">
                <Input
                  value={swaddleSize}
                  onChange={(e) => setSwaddleSize(e.target.value)}
                  placeholder="e.g. 0–3 mo, up to 14 lb"
                  maxLength={40}
                  className="h-12 rounded-2xl bg-card px-4 font-body text-base"
                />
              </Field>
            )}

            {category === "other" && (
              <Field label="What kind of product is it?">
                <Input
                  value={otherCategoryDetail}
                  onChange={(e) => setOtherCategoryDetail(e.target.value)}
                  placeholder="e.g. Diaper pail, baby monitor, teething toy"
                  maxLength={80}
                  className="h-12 rounded-2xl bg-card px-4 font-body text-base"
                />
                <p className="mt-1.5 font-body text-xs text-muted-foreground">
                  If your product fits a new category, let us know so we can consider adding it!
                </p>
              </Field>
            )}

            {computedReplaceAt && (
              <div className="rounded-2xl bg-primary/8 px-4 py-3 font-body text-sm text-foreground/80">
                Estimated replace-by <span className="font-semibold">{formatDate(computedReplaceAt)}</span>
                {category === "car_seat" && !carSeatExpiry && carSeatManufactureDate && (
                  <span className="block mt-1 font-body text-xs text-muted-foreground">
                    Estimated from the manufacture date — check the shell sticker for the exact date when you can.
                  </span>
                )}
              </div>
            )}

            {category === "pacifier" && (
              <div className="rounded-2xl bg-primary/8 px-4 py-3 font-body text-sm text-foreground/80">
                Nipple size typically increases in stages (roughly 0–6mo / 6–18mo / 18mo+) — check
                your specific brand's packaging for its exact age ranges and size up as your baby
                grows.
              </div>
            )}

            {prefill.from !== "photo" && <Button
              type="submit"
              disabled={saving}
              className="mt-2 h-12 w-full rounded-full bg-primary font-body text-sm font-semibold"
            >
              {saving ? <Loader2 data-inline-spinner="" className="h-4 w-4 animate-spin" /> : "Add to My Products"}
            </Button>}
          </form>
  );

  return (
    <div className="flex min-h-screen flex-col bg-background pb-24">
      <header className="px-5 pt-8 pb-4 sm:px-6">
        <div className="mx-auto max-w-md">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-ml-2 rounded-full font-body text-xs"
          >
            <Link to="/products">
              <ArrowLeft className="mr-1 h-3.5 w-3.5" /> Products
            </Link>
          </Button>
          <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight">Add a product</h1>
          <p className="mt-1.5 font-body text-sm text-muted-foreground">
            Search to find your product and available safety information.
          </p>
        </div>
      </header>

      <main className="flex-1 px-5 sm:px-6">
        <div className="mx-auto max-w-md space-y-6">
          {/* AI Product Search — primary flow */}
          <SearchErrorBoundary>
            <ProductSearchAI onPick={(r) => setSheetProduct(r)} />
          </SearchErrorBoundary>

          <div role="group" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3" aria-label="Other ways to add a product">
            <Button asChild variant="outline" className="h-auto min-h-12 flex-wrap gap-2 whitespace-normal rounded-2xl bg-card px-3 py-2 text-center font-body text-sm">
              <Link to="/products/scan"><ScanLine className="h-4 w-4 shrink-0 text-primary" /> Scan barcode</Link>
            </Button>
            <Button asChild variant="outline" className="h-auto min-h-12 flex-wrap gap-2 whitespace-normal rounded-2xl bg-card px-3 py-2 text-center font-body text-sm">
              <Link to="/products/identify"><Camera className="h-4 w-4 shrink-0 text-primary" /> Take photo</Link>
            </Button>
          </div>

          <p className="font-body text-xs leading-relaxed text-muted-foreground">
            Not every product is listed. Confirm the brand and model match yours; recall checking happens when you save.
          </p>

          {prefill.from === "photo" ? (
            <div className="rounded-3xl border border-border bg-card p-4">
              <p className="mb-3 font-body text-sm text-muted-foreground">Your photo match is ready. Review and save the details to add it to your products.</p>
              <Button type="button" onClick={() => setPhotoDetailsOpen(true)} className="w-full rounded-full">Review photo details</Button>
            </div>
          ) : (
          <details open={prefill.from === "photo" || !!prefill.name} className="group rounded-3xl border border-border bg-card p-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-body text-sm font-semibold [&::-webkit-details-marker]:hidden">
              Enter product details manually
              <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-2 mb-5 font-body text-xs text-muted-foreground">Use this if you can't find a match, or to review details from a photo.</p>
          {/* Manual form — fallback */}
          {manualForm}
          </details>
          )}

          <ProductInfoFooter className="pb-2 text-center" />
        </div>
      </main>

      <Dialog open={photoDetailsOpen} onOpenChange={setPhotoDetailsOpen}>
        <DialogContent className="flex max-w-lg flex-col overflow-hidden rounded-3xl">
          <DialogHeader className="shrink-0 pr-6">
            <DialogTitle>Finish adding your product</DialogTitle>
            <DialogDescription>We filled in the details from your photo. Confirm the product name, brand and category, then save. Nothing has been saved yet.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto overscroll-contain pr-1">
            {prefill.from === "photo" && manualForm}
          </div>
          <Button type="submit" form="manual-product-details" disabled={saving} className="h-12 w-full shrink-0 rounded-full font-body font-semibold">
            {saving ? <><Loader2 data-inline-spinner="" className="mr-2 h-4 w-4 animate-spin" /> Saving…</> : "Save product"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* Save sheet — opened when user picks an AI result */}
      <SaveProductSheet
        product={sheetProduct}
        onClose={() => setSheetProduct(null)}
        onSaved={() => navigate({ to: "/products" })}
        onRecallFound={(hit, productName, productId) => {
          setSheetProduct(null);
          setRecallModal({ hit, productName, productId });
        }}
      />

      {/* Recall alert modal */}
      {recallModal && (
        <RecallAlertModal
          productId={recallModal.productId}
          hit={recallModal.hit}
          productName={recallModal.productName}
          onDismiss={() => {
            setRecallModal(null);
            navigate({ to: "/products" });
          }}
        />
      )}
    </div>
  );
}

// ─── Recall Alert Modal ───────────────────────────────────────────────────────

function RecallAlertModal({
  productId,
  hit,
  productName,
  onDismiss,
}: {
  productId: string;
  hit: RecallHit;
  productName: string;
  onDismiss: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      style={{ backgroundColor: "rgba(0,0,0,0.6)" }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white">
        {/* Red header */}
        <div className="px-6 py-5" style={{ backgroundColor: "#C8523A" }}>
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 text-white" />
              <span className="font-display text-lg font-semibold text-white">
                Potential Recall Match
              </span>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              className="shrink-0 rounded-full p-1 text-white/80 hover:bg-white/20 hover:text-white"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          <div>
            <p className="font-display text-xl font-semibold text-foreground">{productName}</p>
            <p className="mt-0.5 font-body text-sm text-muted-foreground">{hit.title}</p>
          </div>

          <RecallDateNotice recallDate={hit.recallDate} />

          <div>
            <p className="font-body text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Official recall summary
            </p>
            <p className="mt-1 font-body text-sm leading-relaxed text-foreground">
              We found an official recall that may relate to this product. Please review the official recall notice to determine whether your specific model is affected.
            </p>
          </div>

          <div
            className="rounded-2xl px-4 py-3"
            style={{ backgroundColor: "rgba(200,82,58,0.08)" }}
          >
            <p className="font-body text-sm leading-relaxed text-foreground">{hit.reason}</p>
            <p className="mt-2 font-body text-xs text-muted-foreground">Source: {recallSourceLabel(hit)}</p>
          </div>

          <a
            href={recallVerificationUrl(hit)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 h-12 w-full rounded-full font-body text-sm font-semibold text-white transition-colors"
            style={{ backgroundColor: "#C8523A" }}
          >
            View official recall notice
            <ExternalLink className="h-4 w-4" />
          </a>

          <button
            type="button"
            onClick={onDismiss}
            className="flex items-center justify-center h-12 w-full rounded-full border border-border font-body text-sm font-medium text-foreground hover:bg-muted transition-colors"
          >
            Keep product with recall warning
          </button>
          <RecallApplicabilityControl productId={productId} source={hit.source} sourceId={hit.id} onSaved={onDismiss} />
        </div>
      </div>
    </div>
  );
}

// ─── Matches under the manual form's Name and Brand boxes ─────────────────────

function ProductSuggestions({
  status,
  results,
  onPick,
}: {
  status: "idle" | "loading" | "done" | "failed";
  results: ProductSearchResult[];
  onPick: (r: ProductSearchResult) => void;
}) {
  if (status === "idle") return null;
  return (
    <div className="-mt-3 space-y-2" aria-live="polite">
      {status === "loading" && (
        <p className="flex items-center gap-2 font-body text-xs text-muted-foreground">
          <Loader2 data-inline-spinner="" className="h-3.5 w-3.5 animate-spin" /> Finding matching products…
        </p>
      )}
      {status === "failed" && (
        <p className="font-body text-xs text-muted-foreground">Search isn't responding. You can still save what you've typed.</p>
      )}
      {status === "done" && results.length === 0 && (
        <p className="font-body text-xs text-muted-foreground">No matches found. You can still save what you've typed.</p>
      )}
      {status === "done" && results.length > 0 && (
        <>
          <p className="font-body text-xs font-semibold text-foreground">Is it one of these?</p>
          <ul className="space-y-2">
            {results.map((r, i) => (
              <li key={`${r.name}-${i}`}>
                <button
                  type="button"
                  onClick={() => onPick(r)}
                  className="min-h-11 w-full rounded-2xl border border-border bg-background p-3 text-left transition-colors hover:border-primary/40"
                >
                  <span className="block font-body text-sm font-semibold text-foreground">{r.name}</span>
                  <span className="mt-0.5 block font-body text-xs text-muted-foreground">
                    {[r.brand, r.category.replace(/_/g, " ")].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ─── AI Product Search ────────────────────────────────────────────────────────

const SEARCH_MIN_CHARS = 3;
const SEARCH_DEBOUNCE_MS = 600;

function ProductSearchAI({ onPick }: { onPick: (r: ProductSearchResult) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProductSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Each search gets an id so a slow earlier response can't overwrite the
  // results for what the parent has typed since.
  const requestIdRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function runSearch(text: string = query) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = text.trim();
    if (!q) return;
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const data = await runSearchProducts(q);
      if (requestId !== requestIdRef.current) return;
      setResults(data);
      setSearched(true);
    } catch {
      if (requestId !== requestIdRef.current) return;
      toast.error("Search failed — please try again");
      setResults([]);
      setSearched(true);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }

  // Search as the parent types: wait for a short pause (each search is an
  // AI call, so not on every keystroke) and at least 3 characters.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = query.trim();
    if (q.length < SEARCH_MIN_CHARS) {
      requestIdRef.current++;
      setResults([]);
      setSearched(false);
      setLoading(false);
      return;
    }
    debounceRef.current = setTimeout(() => void runSearch(q), SEARCH_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  function clear() {
    requestIdRef.current++;
    setLoading(false);
    setQuery("");
    setResults([]);
    setSearched(false);
    inputRef.current?.focus();
  }

  function daysToLabel(days: number): string {
    if (days <= 7) return `${days} day${days === 1 ? "" : "s"}`;
    if (days < 60) return `${Math.round(days / 7)} week${Math.round(days / 7) === 1 ? "" : "s"}`;
    if (days < 730)
      return `${Math.round(days / 30)} month${Math.round(days / 30) === 1 ? "" : "s"}`;
    return `${Math.round(days / 365)} year${Math.round(days / 365) === 1 ? "" : "s"}`;
  }

  return (
    <div className="rounded-3xl border border-primary/20 bg-card shadow-warm-sm space-y-4 p-4">
      {/* Header */}
      <div className="flex items-start gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="h-4 w-4" />
        </div>
        <div>
          <p className="font-body text-sm font-semibold text-foreground">Find your product</p>
          <p className="font-body text-xs text-muted-foreground">
            Search by brand and product name, then choose the matching model.
          </p>
        </div>
      </div>

      {/* Input */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                runSearch();
              }
            }}
            aria-label="Search products"
            placeholder="e.g. Philips Avent Soothie, Nuna Pipa…"
            className="h-11 rounded-2xl bg-background pl-9 pr-9 font-body text-base"
            maxLength={80}
          />
          {query && (
            <button
              type="button"
              onClick={clear}
              aria-label="Clear product search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:bg-muted"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Button
          type="button"
          onClick={() => runSearch()}
          disabled={loading || !query.trim()}
          className="h-11 rounded-2xl px-4 font-body text-sm"
        >
          {loading ? <Loader2 data-inline-spinner="" className="h-4 w-4 animate-spin" /> : "Search"}
        </Button>
      </div>

      {/* States */}
      {loading && (
        <div className="flex items-center gap-2 py-2 font-body text-xs text-muted-foreground">
          <Loader2 data-inline-spinner="" className="h-3.5 w-3.5 animate-spin" />
          Finding matching products…
        </div>
      )}

      {searched && !loading && results.length === 0 && (
        <p className="font-body text-xs text-muted-foreground">
          No matches found. Try the brand and model, scan a barcode, or enter details manually below.
        </p>
      )}

      {results.length > 0 && (
        <ul className="space-y-2">
          {results.map((r, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => onPick(r)}
                className="group w-full rounded-2xl border border-border bg-background p-3.5 text-left transition-all hover:border-primary/40 hover:bg-primary/5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-body text-sm font-semibold text-foreground">
                      {r.name}
                    </p>
                    <p className="mt-0.5 font-body text-xs text-muted-foreground">
                      {[r.brand, r.category.replace(/_/g, " ")].filter(Boolean).join(" · ")}
                      {r.age_range ? ` · ${r.age_range}` : ""}
                    </p>
                  </div>
                  {r.safe_use_duration_days > 0 && (
                    <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 font-body text-[0.625rem] font-medium text-primary">
                      {daysToLabel(r.safe_use_duration_days)}
                    </span>
                  )}
                </div>
                <p className="mt-2 font-body text-xs text-muted-foreground line-clamp-2">
                  {r.safe_use_notes}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Save Product Sheet ───────────────────────────────────────────────────────

type Child = { id: string; name: string };

function SaveProductSheet({
  product,
  onClose,
  onSaved,
  onRecallFound,
}: {
  product: ProductSearchResult | null;
  onClose: () => void;
  onSaved: () => void;
  onRecallFound: (hit: RecallHit, productName: string, productId: string) => void;
}) {
  const [purchasedAt, setPurchasedAt] = useState(toISODate(new Date()));
  const [childId, setChildId] = useState<string>("");
  const [children, setChildren] = useState<Child[]>([]);
  const [saving, setSaving] = useState(false);

  // Reset date when sheet opens
  useEffect(() => {
    if (product) {
      setPurchasedAt(toISODate(new Date()));
    }
  }, [product]);

  // Fetch children once
  useEffect(() => {
    supabase
      .from("children")
      .select("id, name")
      .then(({ data }) => {
        if (data && data.length > 0) {
          setChildren(data as Child[]);
          setChildId(data[0].id);
        }
      });
  }, []);

  // No known window (0 days) means no reminder, not one due today.
  const hasWindow = !!product && product.safe_use_duration_days > 0;
  const replaceAt = hasWindow && purchasedAt ? addDays(purchasedAt, product.safe_use_duration_days) : "";

  async function handleSave() {
    if (!product) return;
    setSaving(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) throw new Error("Not signed in");

      const replaceDate = replaceAt || null;

      const { data: inserted, error } = await supabase
        .from("products")
        .insert({
          user_id: session.user.id,
          child_id: childId || null,
          name: product.name,
          brand: product.brand || null,
          category: product.category || "other",
          model: product.model || null,
          purchased_at: localDateToTimestamp(purchasedAt),
          added_at: new Date().toISOString(),
          replace_at: replaceDate,
          predicted_replacement_date: replaceDate,
          product_type: /car ?seat/i.test(product.category) ? "car_seat" : "other",
          expiration_date: /car ?seat/i.test(product.category) ? replaceDate : null,
        } as never)
        .select("id")
        .single();

      if (error) throw error;

      const productId = (inserted as { id: string } | null)?.id;
      if (productId) {
        runLookupGuidelines(productId).catch((err) => {
          console.warn(
            "[guidelines] lookup failed:",
            err instanceof Error ? err.message : "unknown",
          );
        });

        // Inline recall check — must complete before navigating
        const { hit, incomplete } = await checkRecallsWithStatus(product.name, { category: product.category, brand: product.brand || null });
        if (incomplete && !hit) toast.warning(RECALL_CHECK_UNFINISHED, { duration: 8000 });
        else void stampRecallCheckedAt(productId);
        if (hit) {
          await recordRecallInDb(productId, hit);
          onRecallFound(hit, product.name, productId);
          return;
        }
      }

      toast.success(`${product.name} saved`);
      onClose();
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  function daysToLabel(days: number): string {
    if (days <= 7) return `${days} day${days === 1 ? "" : "s"}`;
    if (days < 60) return `${Math.round(days / 7)} week${Math.round(days / 7) === 1 ? "" : "s"}`;
    if (days < 730)
      return `${Math.round(days / 30)} month${Math.round(days / 30) === 1 ? "" : "s"}`;
    return `${Math.round(days / 365)} year${Math.round(days / 365) === 1 ? "" : "s"}`;
  }

  return (
    <Sheet
      open={!!product}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent side="bottom" className="rounded-t-3xl px-5 pb-10 pt-6">
        <SheetHeader className="mb-5 text-left">
          <p className="flex items-center gap-1.5 font-body text-xs font-semibold text-primary">
            <ShieldCheck className="h-3.5 w-3.5" /> Product found
          </p>
          <SheetTitle className="font-display text-xl font-semibold">
            {product?.name ?? ""}
          </SheetTitle>
          <SheetDescription className="font-body text-sm text-muted-foreground">
            {product ? [product.brand, product.category.replace(/_/g, " ")].filter(Boolean).join(" · ") : ""}
          </SheetDescription>
        </SheetHeader>

        {product && (
          <div className="space-y-5">
            {/* Found-details checklist — reassuring without overclaiming;
                the recall check itself only runs on save (handleSave), so
                we don't say it's "checked" until it actually has been. */}
            <ul className="space-y-1 font-body text-xs text-muted-foreground">
              {product.brand && (
                <li className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3 w-3 shrink-0 text-primary" /> Brand identified
                </li>
              )}
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="h-3 w-3 shrink-0 text-primary" /> We'll check official recalls when you save
              </li>
            </ul>

            {/* AI-generated estimate — not a verified/certified claim about
                this specific product, so framed and labeled as such. */}
            <div className="flex items-start gap-3 rounded-2xl bg-primary/8 px-4 py-3">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div>
                <p className="font-body text-sm font-semibold text-foreground">
                  {hasWindow
                    ? `Estimated use window: ${daysToLabel(product.safe_use_duration_days)}`
                    : "No typical use window"}
                </p>
                <p className="mt-0.5 font-body text-xs text-muted-foreground">
                  {product.safe_use_notes}
                </p>
                <p className="mt-1 font-body text-[0.6875rem] text-muted-foreground">
                  Automatic estimate, may use AI, not verified against the manufacturer — confirm with your
                  product's manual or packaging.
                </p>
              </div>
            </div>

            {/* Purchase date */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5 font-body text-sm">
                <CalendarDays className="h-3.5 w-3.5 text-muted-foreground" />
                Purchase date
              </Label>
              <Input
                type="date"
                aria-label="Purchase date"
                value={purchasedAt}
                onChange={(e) => setPurchasedAt(e.target.value)}
                className="h-12 rounded-2xl bg-card px-4 font-body text-base"
              />
            </div>

            {/* Replace by preview */}
            {replaceAt && (
              <p className="font-body text-xs text-muted-foreground">
                Replacement reminder set for{" "}
                <span className="font-semibold text-foreground">{formatDate(replaceAt)}</span>
              </p>
            )}

            {/* Child selector */}
            {children.length > 0 && (
              <div className="space-y-1.5">
                <Label className="font-body text-sm">Assign to</Label>
                <div className="relative">
                  <select
                    aria-label="Assign to"
                    value={childId}
                    onChange={(e) => setChildId(e.target.value)}
                    className="h-12 w-full appearance-none rounded-2xl border border-border bg-card px-4 pr-9 font-body text-base text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                  >
                    <option value="">No child (general)</option>
                    {children.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                </div>
              </div>
            )}

            <Button
              onClick={handleSave}
              disabled={saving}
              className="h-12 w-full rounded-full bg-primary font-body text-sm font-semibold"
            >
              {saving ? <Loader2 data-inline-spinner="" className="h-4 w-4 animate-spin" /> : replaceAt ? "Save & set reminder" : "Save product"}
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label className="font-body text-sm">
        {label}
        {required && <span className="ml-1 text-destructive">*</span>}
      </Label>
      {isValidElement<{ "aria-label"?: string }>(children) &&
      (children.type === Input || children.type === "select" || children.type === "input") &&
      !children.props["aria-label"]
        ? cloneElement(children, { "aria-label": label })
        : children}
    </div>
  );
}
