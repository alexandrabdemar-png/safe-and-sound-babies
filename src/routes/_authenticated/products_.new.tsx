import { requestGuidelines } from "@/lib/guidelinesInFlight";
import { logError } from "@/lib/sanitize-error";
import { addLocalDays, localDateToTimestamp, localISODate } from "@/lib/localDate";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "@/integrations/supabase/client";
import { validateBarcode } from "@/lib/barcodeValidation";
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
import { checkRecallsForProduct, recallSourceLabel, recordRecallInDb, stampRecallCheckedAt, type RecallHit } from "@/lib/recallCheck";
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
import { useActiveChild } from "@/hooks/useActiveChild";
import { useProGate } from "@/hooks/useProGate";

import { CATEGORIES, guessCategoryFromText, type CategoryKey } from "@/lib/productCategories";
import { searchProductCatalog, type CatalogSearchResult } from "@/lib/searchProductCatalog";
import { liveProductSearch } from "@/lib/liveProductSearch";
import { CategoryBadge } from "@/components/CategoryBadge";
import { ProductInfoFooter } from "@/components/ProductInfoFooter";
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

const BarcodeScanner = lazy(() =>
  import("@/components/BarcodeScanner").then((m) => ({ default: m.BarcodeScanner })),
);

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
  const { requirePro } = useProGate();

  const { activeChildId, children: childOptions } = useActiveChild();
  const [saving, setSaving] = useState(false);
  const prefill = Route.useSearch();
  const [category, setCategory] = useState<CategoryKey | "">(
    CATEGORIES.some((c) => c.key === prefill.category) ? (prefill.category as CategoryKey) : "",
  );
  const [name, setName] = useState(prefill.name ?? "");
  const [formChildId, setFormChildId] = useState<string | null>(null);
  const [brand, setBrand] = useState(prefill.brand ?? "");
  const [barcode, setBarcode] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [purchasedAt, setPurchasedAt] = useState(toISODate(new Date()));
  const [carSeatExpiry, setCarSeatExpiry] = useState("");
  const [carSeatManufactureDate, setCarSeatManufactureDate] = useState("");
  const [swaddleSize, setSwaddleSize] = useState("");
  const [otherCategoryDetail, setOtherCategoryDetail] = useState("");
  const [lotNumber, setLotNumber] = useState("");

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
    return "";
  }, [category, carSeatExpiry, carSeatManufactureDate]);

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
          brand: brand.trim() || null,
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
        const hit = await checkRecallsForProduct(name.trim(), { category, brand: brand.trim() || null });
        void stampRecallCheckedAt(productId);
        if (hit) {
          await recordRecallInDb(productId, hit);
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
          {/* Scan a barcode — fastest path when the product is in hand */}
          <Button
            asChild
            variant="outline"
            className="h-12 w-full gap-2 rounded-2xl border-primary/25 bg-card font-body text-sm font-semibold text-foreground"
          >
            <Link to="/products/scan">
              <ScanLine className="h-4 w-4 text-primary" /> Scan a barcode instead
            </Link>
          </Button>

          {/* No barcode or name on it (e.g. a hand-me-down walker): identify from a photo. Pro. */}
          <Button
            asChild
            variant="outline"
            className="-mt-3 h-12 w-full gap-2 rounded-2xl border-primary/25 bg-card font-body text-sm font-semibold text-foreground"
          >
            <Link to="/products/identify">
              <Camera className="h-4 w-4 text-primary" /> No barcode? Show us a photo
            </Link>
          </Button>

          {/* AI Product Search — primary flow */}
          <SearchErrorBoundary>
            <ProductSearchAI onPick={(r) => setSheetProduct(r)} />
          </SearchErrorBoundary>

          <p className="-mt-2 font-body text-[11px] leading-relaxed text-muted-foreground/70">
            Product information is matched using trusted databases when available. Please verify that the model and details match your product before relying on reminders.
          </p>

          {/* Divider */}
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-border" />
            <span className="font-body text-xs text-muted-foreground">or continue manually</span>
            <div className="h-px flex-1 bg-border" />
          </div>

          {/* Manual form — fallback */}
          <form onSubmit={handleSubmit} className="space-y-6">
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

            <Field label="Category" required>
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
              {activeCategory && (
                <p className="mt-2 flex items-center gap-1.5 font-body text-xs text-muted-foreground">
                  <Sparkles className="h-3 w-3 text-accent" />
                  {activeCategory.hint}
                </p>
              )}
            </Field>

            <Field label="Product name" required>
              <ProductNameInput
                id="product-name"
                value={name}
                onChange={setName}
                onPick={(r) => {
                  setName(r.name);
                  if (r.brand) setBrand(r.brand);
                  if (r.barcode) setBarcode(r.barcode);
                  const guessed = guessCategoryFromText(`${r.category ?? ""} ${r.name}`);
                  if (guessed) setCategory(guessed);
                }}
              />
            </Field>

            <Field label="Brand (optional)">
              <Input
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Nuna"
                maxLength={80}
                className="h-12 rounded-2xl bg-card px-4 font-body text-base"
              />
            </Field>

            <Field label="Barcode (optional)">
              <div className="flex gap-2">
                <Input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Scan or type"
                  className="h-12 flex-1 rounded-2xl bg-card px-4 font-body text-base"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 rounded-2xl px-4"
                  onClick={() => {
                    if (
                      !requirePro(
                        "Barcode scanner",
                        "Scan a product's barcode and we'll fill in the details and check it for recalls instantly.",
                      )
                    )
                      return;
                    setScannerOpen(true);
                  }}
                >
                  <ScanLine className="mr-1 h-4 w-4" /> Scan
                </Button>

              </div>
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

            <Button
              type="submit"
              disabled={saving}
              className="mt-2 h-12 w-full rounded-full bg-primary font-body text-sm font-semibold"
            >
              {saving ? <Loader2 data-inline-spinner="" className="h-4 w-4 animate-spin" /> : "Add to My Products"}
            </Button>
          </form>

          <ProductInfoFooter className="pb-2 text-center" />
        </div>
      </main>

      <Suspense fallback={null}>
        <BarcodeScanner
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          manualEntryFieldId="product-name"
          onDetected={(code) => {
            setBarcode(code);
            // Previously this only filled the barcode, so scanning from the
            // form left "Product name" blank. Look the product up the same
            // way the Scan page does and fill in whatever is still empty.
            const validation = validateBarcode(code);
            if (!validation.ok) {
              toast.error(validation.reason);
              return;
            }
            const toastId = toast.loading("Looking up product…");
            supabase.functions
              .invoke("lookup-product", { body: { barcode: validation.barcode } })
              .then(({ data, error }) => {
                if (error) throw error;
                const p = data?.found ? (data.product as { name?: string | null; brand?: string | null; category?: string | null }) : null;
                const foundName = p?.name?.trim() ?? "";
                if (!foundName) {
                  toast.info("Couldn't find that product — please type the name.", { id: toastId });
                  return;
                }
                setName((prev) => prev.trim() || foundName);
                const foundBrand = p?.brand?.trim();
                if (foundBrand) setBrand((prev) => prev.trim() || foundBrand);
                const guessed = guessCategoryFromText(`${p?.category ?? ""} ${foundName}`);
                if (guessed) setCategory((prev) => prev || guessed);
                toast.success(`Found ${foundName}`, { id: toastId });
              })
              .catch((err: unknown) => {
                logError("[products/new] barcode lookup failed:", err);
                toast.error("Lookup failed — please type the product name.", { id: toastId });
              });
          }}
        />
      </Suspense>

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
  hit,
  productName,
  onDismiss,
}: {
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

          {hit.recallDate && (
            <p className="font-body text-xs text-muted-foreground">Recall date: {hit.recallDate}</p>
          )}

          <a
            href={hit.url}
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
            Got it — save product anyway
          </button>
        </div>
      </div>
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
            We'll look up available product information and safety alerts when available, and fill in the details for you.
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
            placeholder="e.g. Philips Avent Soothie, Nuna Pipa…"
            className="h-11 rounded-2xl bg-background pl-9 pr-9 font-body text-base"
            maxLength={80}
          />
          {query && (
            <button
              type="button"
              onClick={clear}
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
          Looking up safety data…
        </div>
      )}

      {searched && !loading && results.length === 0 && (
        <p className="font-body text-xs text-muted-foreground">
          No matches found. Try a different name, or fill in the manual form below.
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
                  <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 font-body text-[10px] font-medium text-primary">
                    {daysToLabel(r.safe_use_duration_days)}
                  </span>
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

// ─── Product name with live suggestions ───────────────────────────────────────

/**
 * The manual form's name field. As the parent types it suggests matching
 * products from the shared product catalog and UPCitemdb, so the saved name
 * is the real product name the recall check can match. Picking one fills in
 * name, brand, barcode and (when it can tell) category. Enter never saves
 * the form from here — the parent still reviews and taps Save.
 */
function ProductNameInput({
  id,
  value,
  onChange,
  onPick,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  onPick: (r: CatalogSearchResult) => void;
}) {
  const [results, setResults] = useState<CatalogSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  // Only search for what the parent typed, not after a pick fills the field.
  const [typed, setTyped] = useState("");
  const requestIdRef = useRef(0);

  useEffect(() => {
    const q = typed.trim();
    const requestId = ++requestIdRef.current;
    if (q.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const t = setTimeout(() => {
      searchProductCatalog(q, { supabase, liveSearch: liveProductSearch })
        .catch(() => [] as CatalogSearchResult[])
        .then((r) => {
          if (requestId !== requestIdRef.current) return;
          setResults(r.slice(0, 6));
          setLoading(false);
        });
    }, 350);
    return () => clearTimeout(t);
  }, [typed]);

  const showList = open && typed.trim().length >= 2 && (loading || results.length > 0);

  return (
    <div className="relative">
      <Input
        id={id}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        // Delay so a tap on a suggestion lands before the list closes.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (results.length > 0 && showList) {
              onPick(results[0]);
              setOpen(false);
              setTyped("");
            }
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder="Start typing, e.g. Nuna Pipa Lite"
        maxLength={120}
        autoComplete="off"
        className="h-12 rounded-2xl bg-card px-4 pr-10 font-body text-base"
      />
      {loading && (
        <Loader2 data-inline-spinner="" className="absolute right-4 top-6 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      )}
      {showList && (
        <ul className="mt-2 max-h-80 space-y-1.5 overflow-y-auto rounded-2xl border border-border bg-card p-1.5 shadow-warm-sm">
          {loading && results.length === 0 && (
            <li className="px-3 py-2 font-body text-xs text-muted-foreground">Finding products…</li>
          )}
          {results.map((r, i) => (
            <li key={r.barcode ?? `${r.name}-${r.brand ?? ""}-${i}`}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(r);
                  setOpen(false);
                  setTyped("");
                }}
                className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-primary/5"
              >
                {r.imageUrl ? (
                  <img
                    src={r.imageUrl}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-lg border border-border object-cover"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <Search className="h-4 w-4 text-muted-foreground" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-body text-sm font-semibold text-foreground">
                    {r.name}
                  </p>
                  <p className="truncate font-body text-xs text-muted-foreground">
                    {[r.brand, r.category].filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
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

  const replaceAt = product ? addDays(purchasedAt, product.safe_use_duration_days) : "";

  async function handleSave() {
    if (!product) return;
    setSaving(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) throw new Error("Not signed in");

      const replaceDate = addDays(purchasedAt, product.safe_use_duration_days);

      const { data: inserted, error } = await supabase
        .from("products")
        .insert({
          user_id: session.user.id,
          child_id: childId || null,
          name: product.name,
          brand: product.brand || null,
          category: product.category,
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
        const hit = await checkRecallsForProduct(product.name, { category: product.category, brand: product.brand || null });
        void stampRecallCheckedAt(productId);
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
            {product ? `${product.brand} · ${product.category.replace(/_/g, " ")}` : ""}
          </SheetDescription>
        </SheetHeader>

        {product && (
          <div className="space-y-5">
            {/* Found-details checklist — reassuring without overclaiming;
                the recall check itself only runs on save (handleSave), so
                we don't say it's "checked" until it actually has been. */}
            <ul className="space-y-1 font-body text-xs text-muted-foreground">
              <li className="flex items-center gap-1.5">
                <ShieldCheck className="h-3 w-3 shrink-0 text-primary" /> Manufacturer identified
              </li>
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
                  Estimated use window: {daysToLabel(product.safe_use_duration_days)}
                </p>
                <p className="mt-0.5 font-body text-xs text-muted-foreground">
                  {product.safe_use_notes}
                </p>
                <p className="mt-1 font-body text-[11px] text-muted-foreground/70">
                  AI-generated estimate, not verified against the manufacturer — confirm with your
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
              {saving ? <Loader2 data-inline-spinner="" className="h-4 w-4 animate-spin" /> : "Save & set reminder"}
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
      {children}
    </div>
  );
}
