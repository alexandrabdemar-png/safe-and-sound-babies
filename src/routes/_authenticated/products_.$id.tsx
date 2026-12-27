import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { lastProductFilters } from "@/lib/productFilters";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  ArrowLeft,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  ShieldCheck,
  ExternalLink,
  Sparkles,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReportIssueButton } from "@/components/ReportIssueSheet";
import { localDateToTimestamp, localISODate } from "@/lib/localDate";

import { CATEGORIES, CATEGORY_BY_KEY, categoryFromLabel } from "@/lib/productCategories";
import { formatMonthYear, daysBetween } from "@/lib/predictions";
import { requestGuidelines, useGuidelinesInFlight } from "@/lib/guidelinesInFlight";
import { GUIDELINES_PRO_DESCRIPTION, GUIDELINES_PRO_FEATURE } from "@/lib/guidelineStatus";
import { openProGate, useProGate } from "@/hooks/useProGate";
import { ProductInfoFooter } from "@/components/ProductInfoFooter";
import { CategoryBadge } from "@/components/CategoryBadge";
import { RecallApplicabilityControl } from "@/components/RecallApplicabilityControl";
import { RecallDateNotice } from "@/components/RecallDateNotice";
import { productIllustration } from "@/lib/foodIllustrations";
import {
  recallVerificationUrl,
  recallSourceLabel,
  formatRecallSyncNote,
  lotMatches,
  canCompareRecallLot,
  fetchProductDetailResilient,
} from "@/lib/recallCheck";

export const Route = createFileRoute("/_authenticated/products_/$id")({
  ssr: false,
  component: ProductDetailPage,
  head: () => ({ meta: [
      { name: "description", content: "Product in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:title", content: "Product \u2014 Peace of Mine" },
      { property: "og:description", content: "Product in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },{ title: "Product — Peace of Mine" }] }),
});
type Product = {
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
type _u = never; // photo_url removed

type Guideline = {
  max_weight_lbs: number | null;
  max_height_inches: number | null;
  average_use_months: number | null;
  replacement_interval_months: number | null;
  size_up_trigger: string | null;
  replacement_trigger: string | null;
  source: string | null;
};

type RecallInfo = {
  notApplicable: boolean;
  sourceId: string;
  title: string;
  url: string | null;
  description: string | null;
  recallDate: string | null;
  source: string | null;
  lotPattern: string | null;
};

function ProductDetailPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [product, setProduct] = useState<Product | null>(null);
  const [guideline, setGuideline] = useState<Guideline | null>(null);
  const [recalls, setRecalls] = useState<RecallInfo[]>([]);
  const [refreshingAI, setRefreshingAI] = useState(false);
  const { isPro, loading: subscriptionLoading } = useProGate();
  const guidelineRequests = useGuidelinesInFlight();
  const isFree = !isPro && !subscriptionLoading;
  // A lookup started when the product was added may still be running.
  const fetchingGuidelines = isPro && (refreshingAI || guidelineRequests.ids.has(id));
  const [editOpen, setEditOpen] = useState(false);

  async function load() {
    setLoading(true);
    const { data: p, error } = await fetchProductDetailResilient(id);
    if (error || !p) {
      toast.error(error?.message ?? "Product not found");
      setLoading(false);
      return;
    }
    setProduct(p as unknown as Product);

    const [{ data: g }, { data: r }] = await Promise.all([
      supabase
        .from("product_guidelines")
        .select(
          "max_weight_lbs, max_height_inches, average_use_months, replacement_interval_months, size_up_trigger, replacement_trigger, source",
        )
        .eq("product_id", id)
        .maybeSingle(),
      // Not filtered by acknowledged — this page shows recall history for
      // the product regardless of whether the parent already dismissed it
      // from the Alerts feed; "acknowledged" only controls whether it's
      // still an actionable item there, not whether the article is visible.
      supabase
        .from("product_recalls")
        .select("not_applicable, recalls(title, url, description, recall_date, source, source_id, lot_pattern)")
        .eq("product_id", id),
    ]);
    setGuideline((g as Guideline) ?? null);
    type RecallRow = {
      not_applicable: boolean;
      recalls: {
        title: string;
        url: string | null;
        description: string | null;
        recall_date: string | null;
        source: string | null;
        source_id: string;
        lot_pattern: string | null;
      } | null;
    };
    setRecalls(
      ((r ?? []) as unknown as RecallRow[])
        .filter((x) => x.recalls !== null)
        .map((row) => ({
          notApplicable: row.not_applicable,
          sourceId: row.recalls!.source_id,
          title: row.recalls!.title,
          url: row.recalls!.url,
          description: row.recalls!.description,
          recallDate: row.recalls!.recall_date,
          source: row.recalls!.source,
          lotPattern: row.recalls!.lot_pattern,
        })),
    );
    setLoading(false);
  }

  useEffect(() => {
    load(); /* eslint-disable-next-line */
  }, [id]);

  // Pick up guidelines saved by a lookup for THIS product that finished while
  // the page was open. Only the guideline is re-read, and without the page
  // spinner, so an open Edit box keeps what the parent has typed.
  const lookupRunningHere = guidelineRequests.ids.has(id);
  const wasLookupRunningHere = useRef(lookupRunningHere);
  useEffect(() => {
    const justFinished = wasLookupRunningHere.current && !lookupRunningHere;
    wasLookupRunningHere.current = lookupRunningHere;
    if (!justFinished || refreshingAI) return;
    let cancelled = false;
    supabase
      .from("product_guidelines")
      .select(
        "max_weight_lbs, max_height_inches, average_use_months, replacement_interval_months, size_up_trigger, replacement_trigger, source",
      )
      .eq("product_id", id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!cancelled && !error) setGuideline((data as Guideline) ?? null);
      });
    return () => {
      cancelled = true;
    };
    /* eslint-disable-next-line */
  }, [lookupRunningHere, id]);

  async function refreshAI() {
    if (!product) return;
    if (isFree) {
      openProGate(GUIDELINES_PRO_FEATURE, GUIDELINES_PRO_DESCRIPTION);
      return;
    }
    setRefreshingAI(true);
    try {
      const outcome = await requestGuidelines(product.id);
      if (outcome === "pro_required") {
        openProGate(GUIDELINES_PRO_FEATURE, GUIDELINES_PRO_DESCRIPTION);
        return;
      }
      toast.success("Guidelines refreshed");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't refresh");
    } finally {
      setRefreshingAI(false);
    }
  }

  async function deleteProduct() {
    if (!product) return;
    if (!confirm("Delete this product?")) return;
    const { error } = await supabase.from("products").delete().eq("id", product.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Deleted");
    navigate({ to: "/products", search: lastProductFilters() });
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!product) return null;

  const activeRecalls = recalls.filter((r) => !r.notApplicable);
  const excludedRecalls = recalls.filter((r) => r.notApplicable);
  const cat = categoryFromLabel(product.category);
  const Icon = cat?.icon ?? CATEGORY_BY_KEY.other.icon;
  const added = product.added_at
    ? new Date(product.added_at).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-background pb-16">
      <header className="px-5 pt-8 pb-2 sm:px-6">
        <div className="mx-auto max-w-md">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-ml-2 rounded-full font-body text-xs"
          >
            <Link to="/products" search={lastProductFilters()}>
              <ArrowLeft className="mr-1 h-3.5 w-3.5" /> Products
            </Link>
          </Button>
        </div>
      </header>
      <main className="flex-1 px-5 sm:px-6">
        <div className="mx-auto max-w-md space-y-5">
          {/* Recall status */}
          {product.recalled || activeRecalls.length > 0 ? (
            <div className="rounded-3xl bg-destructive/15 border border-destructive/30 p-4">
              <div className="flex items-center gap-2 font-body text-sm font-semibold text-destructive">
                <AlertTriangle className="h-4 w-4" /> POSSIBLE RECALL MATCH
              </div>
              {activeRecalls.length > 0 ? (
                <ul className="mt-2 space-y-3">
                  {activeRecalls.map((rc, i) => {
                    const hasLotMatch = lotMatches(product.lot_number, rc.lotPattern);
                    return (
                      <li key={i} className="space-y-1">
                        <RecallDateNotice recallDate={rc.recallDate} />
                        <p className="font-body text-sm font-semibold text-destructive">
                          {rc.title}
                        </p>
                        {rc.description && (
                          <p className="font-body text-xs leading-relaxed text-destructive">
                            {rc.description}
                          </p>
                        )}
                        {rc.lotPattern && (
                          <p className="font-body text-[0.6875rem] text-destructive">
                            Affected batch/lot:{" "}
                            <span className="font-semibold">{rc.lotPattern}</span> — check your
                            product's sticker or packaging to compare.
                          </p>
                        )}
                        {product.lot_number && rc.lotPattern && canCompareRecallLot(rc.lotPattern) && (
                          <p
                            className={`font-body text-[0.6875rem] font-semibold ${hasLotMatch ? "text-destructive" : "text-emerald-700"}`}
                          >
                            {hasLotMatch
                              ? "Your recorded batch/lot matches this recall."
                              : "Your recorded batch/lot doesn't match this recall's listed batch/lot — still worth double-checking manually."}
                          </p>
                        )}
                        <a
                          href={recallVerificationUrl(rc)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-body text-xs font-semibold text-destructive underline underline-offset-2"
                        >
                          View official recall notice <ExternalLink className="h-3 w-3" />
                        </a>
                        <p className="font-body text-[0.6875rem] text-destructive">
                          Source: {recallSourceLabel(rc)}
                        </p>
                        {rc.source && <RecallApplicabilityControl productId={id} source={rc.source} sourceId={rc.sourceId} onSaved={() => void load()} />}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-1 font-body text-xs text-destructive">
                  This product was flagged for a recall, but details aren't available yet.
                </p>
              )}
              <p className="mt-3 pt-3 border-t border-destructive/20 font-body text-[0.6875rem] leading-relaxed text-destructive">
                {formatRecallSyncNote(product.recall_checked_at)}
              </p>
            </div>
          ) : excludedRecalls.length > 0 ? (
            <div role="status" className="rounded-3xl border border-border bg-card p-4 font-body text-sm">
              You marked the matched recall notice{excludedRecalls.length === 1 ? "" : "s"} as not applicable. Your product stays saved and we'll keep checking for other recalls.
            </div>
          ) : (
            <div className="rounded-3xl bg-emerald-50 border border-emerald-200 p-4">
              <div className="flex items-center gap-2 font-body text-sm font-semibold text-emerald-800">
                <ShieldCheck className="h-4 w-4" /> No known recalls
              </div>
              <p className="mt-3 pt-3 border-t border-emerald-200 font-body text-[0.6875rem] leading-relaxed text-emerald-800/70">
                {formatRecallSyncNote(product.recall_checked_at)}
              </p>
            </div>
          )}

          {excludedRecalls.length > 0 && <details className="rounded-3xl border border-border bg-card p-4">
            <summary className="cursor-pointer font-body text-sm font-semibold">Recalls you marked as not applicable ({excludedRecalls.length})</summary>
            <ul className="mt-3 space-y-4">{excludedRecalls.map((rc) => <li key={`${rc.source}:${rc.sourceId}`} className="space-y-2 font-body text-sm">
              <RecallDateNotice recallDate={rc.recallDate} />
              <p className="font-semibold">{rc.title}</p>
              {rc.description && <p>{rc.description}</p>}
              {rc.lotPattern && <p>Affected batch/lot: {rc.lotPattern}</p>}
              <a href={recallVerificationUrl(rc)} target="_blank" rel="noopener noreferrer" className="block text-primary underline">View official recall notice</a>
              {rc.source && <RecallApplicabilityControl productId={id} source={rc.source} sourceId={rc.sourceId} notApplicable onSaved={() => void load()} />}
            </li>)}</ul>
          </details>}

          <p className="font-body text-[0.6875rem] leading-relaxed text-muted-foreground px-1">
            Registration cards and mail-in forms that came with this product still matter — filling
            one out and sending it to the manufacturer is the fastest way to be notified directly if
            it's ever recalled.
          </p>

          {/* Header */}
          <div className="flex items-start gap-3">
            {cat ? (
              <CategoryBadge
                icon={Icon}
                illustration={productIllustration(product.name, cat.key, cat.illustration)}
                className="h-20 w-20"
              />
            ) : (
              <div className="h-20 w-20 rounded-2xl bg-sand/50 flex items-center justify-center">
                <Icon className="h-7 w-7 text-accent" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-2xl font-semibold tracking-tight">{product.name}</h1>
              <p className="font-body text-sm text-muted-foreground">
                {[product.brand, cat?.label ?? product.category].filter(Boolean).join(" · ")}
              </p>
              {added && (
                <p className="mt-1 font-body text-xs text-muted-foreground">Added {added}</p>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditOpen(true)}
              className="shrink-0 rounded-full font-body text-xs"
            >
              <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
            </Button>
          </div>

          <EditProductDialog
            product={product}
            open={editOpen}
            onOpenChange={setEditOpen}
            onSaved={() => void load()}
          />

          {/* Timeline */}
          <DetailTimeline
            addedAt={product.added_at}
            replacementDate={product.predicted_replacement_date}
          />

          {/* Guidance */}
          <div className="rounded-3xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold">Safety guidelines</h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={refreshAI}
                disabled={fetchingGuidelines}
                className="rounded-full text-xs"
              >
                {fetchingGuidelines ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 mr-1" /> Refresh
                  </>
                )}
              </Button>
            </div>
            {guideline ? (
              <div className="space-y-3 font-body text-sm">
                <div className="inline-flex items-center gap-1 rounded-full bg-sand/60 px-2.5 py-1 text-xs font-medium text-foreground/70 border border-border">
                  <Sparkles className="h-3 w-3" /> AI-generated estimate
                </div>
                <KV
                  label="Max weight"
                  value={guideline.max_weight_lbs ? `${guideline.max_weight_lbs} lb` : "—"}
                />
                <KV
                  label="Max height"
                  value={guideline.max_height_inches ? `${guideline.max_height_inches}"` : "—"}
                />
                {(guideline.max_weight_lbs || guideline.max_height_inches) && (
                  <p className="text-xs text-muted-foreground">
                    Generally safe to use until your child reaches{" "}
                    {[
                      guideline.max_weight_lbs ? `${guideline.max_weight_lbs} lb` : null,
                      guideline.max_height_inches ? `${guideline.max_height_inches}"` : null,
                    ]
                      .filter(Boolean)
                      .join(" or ")}
                    , whichever comes first.
                  </p>
                )}
                <KV
                  label="Average use"
                  value={
                    guideline.average_use_months ? `${guideline.average_use_months} months` : "—"
                  }
                />
                <KV
                  label="Replace every"
                  value={
                    guideline.replacement_interval_months
                      ? `${guideline.replacement_interval_months} months`
                      : "—"
                  }
                />
                {guideline.size_up_trigger && (
                  <div className="rounded-2xl bg-sand/60 px-3 py-2.5">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">
                      Size up when
                    </p>
                    <p>{guideline.size_up_trigger}</p>
                  </div>
                )}
                {guideline.replacement_trigger && (
                  <div className="rounded-2xl bg-sand/60 px-3 py-2.5">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">
                      Replace when
                    </p>
                    <p>{guideline.replacement_trigger}</p>
                  </div>
                )}
                {guideline.source && (
                  <p className="text-xs text-muted-foreground">Cited source: {guideline.source}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  Generated by AI from the product name and category — not reviewed by a
                  pediatrician or verified against the manufacturer. Always confirm against your
                  product's manual or packaging before relying on these numbers.
                </p>
              </div>
            ) : (
              <p className="font-body text-sm text-muted-foreground">
                {fetchingGuidelines
                  ? "Fetching guidelines…"
                  : isFree
                    ? "We're watching this product for recalls. AI safety and replacement guidelines are included in Pro — tap Refresh to see the plans."
                    : "No guidelines yet. Tap Refresh to fetch."}
              </p>
            )}
          </div>

          <Button
            variant="ghost"
            onClick={deleteProduct}
            className="w-full rounded-full text-destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" /> Delete product
          </Button>

          <div className="flex justify-center">
            <ReportIssueButton
              label="Something wrong with this product? Report it"
              title="Report a product issue"
              context={`Product: ${product.name} (${product.id}) · category: ${product.category ?? "none"}`}
              reasons={[
                { label: "Wrong category or details", type: "safety_data" },
                { label: "Wrong recall match", type: "safety_data" },
                { label: "Wrong replacement date", type: "safety_data" },
                { label: "Something else", type: "other" },
              ]}
            />
          </div>

          <ProductInfoFooter className="text-center" />
        </div>
      </main>
    </div>
  );
}

function EditProductDialog({
  product,
  open,
  onOpenChange,
  onSaved,
}: {
  product: Product;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(product.name);
  const [brand, setBrand] = useState(product.brand ?? "");
  const [size, setSize] = useState(product.size ?? "");
  const [lot, setLot] = useState(product.lot_number ?? "");
  const [categoryKey, setCategoryKey] = useState<string>(
    categoryFromLabel(product.category)?.key ?? "other",
  );
  const [purchased, setPurchased] = useState(
    product.purchased_at ? localISODate(new Date(product.purchased_at)) : "",
  );
  const [saving, setSaving] = useState(false);

  // Reset the form to the saved values every time it opens.
  useEffect(() => {
    if (!open) return;
    setName(product.name);
    setBrand(product.brand ?? "");
    setSize(product.size ?? "");
    setLot(product.lot_number ?? "");
    setCategoryKey(categoryFromLabel(product.category)?.key ?? "other");
    setPurchased(product.purchased_at ? localISODate(new Date(product.purchased_at)) : "");
  }, [open, product]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Give the product a name");
      return;
    }
    setSaving(true);
    const categoryChanged = categoryKey !== (categoryFromLabel(product.category)?.key ?? "other");
    const { error } = await supabase
      .from("products")
      .update({
        name: name.trim(),
        brand: brand.trim() || null,
        size: size.trim() || null,
        purchased_at: purchased ? localDateToTimestamp(purchased) : null,
        // A wrong category (e.g. paint markers scanned into the Food Log and
        // mirrored as "Baby food") can be corrected here; product_type
        // follows it so recall matching uses the right kind of product.
        ...(categoryChanged
          ? {
              category: CATEGORIES.find((c) => c.key === categoryKey)?.label ?? categoryKey,
              product_type:
                categoryKey === "car_seat"
                  ? "car_seat"
                  : ["baby_food", "formula", "breast_milk"].includes(categoryKey)
                    ? "food"
                    : "other",
            }
          : {}),
        // Only send lot_number when it changed: older databases may not
        // have the column yet (see fetchProductDetailResilient).
        ...((lot.trim() || null) !== (product.lot_number ?? null)
          ? { lot_number: lot.trim() || null }
          : {}),
      } as never)
      .eq("id", product.id);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Product updated");
    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Edit product</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3 font-body">
          <div className="space-y-1.5">
            <Label htmlFor="edit-name">Name</Label>
            <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-brand">Brand</Label>
            <Input id="edit-brand" value={brand} onChange={(e) => setBrand(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-category">Category</Label>
            <select
              id="edit-category"
              value={categoryKey}
              onChange={(e) => setCategoryKey(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-size">Size</Label>
              <Input id="edit-size" value={size} onChange={(e) => setSize(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-lot">Batch / lot</Label>
              <Input id="edit-lot" value={lot} onChange={(e) => setLot(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-purchased">Purchase date</Label>
            <Input
              id="edit-purchased"
              type="date"
              value={purchased}
              max={localISODate()}
              onChange={(e) => setPurchased(e.target.value)}
            />
          </div>
          <DialogFooter className="pt-2">
            <Button type="submit" disabled={saving} className="w-full rounded-full">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}

function DetailTimeline({
  addedAt,
  replacementDate,
}: {
  addedAt: string | null;
  replacementDate: string | null;
}) {
  if (!addedAt || !replacementDate) return null;
  return (
    <div className="rounded-3xl border border-border bg-card p-5 space-y-3">
      <h2 className="font-display text-base font-semibold">Timeline</h2>
      <TimelineRow label="Replace by" date={replacementDate} addedAt={addedAt} variant="replace" />
    </div>
  );
}

function TimelineRow({
  label,
  date,
  addedAt,
  variant,
}: {
  label: string;
  date: string;
  addedAt: string;
  variant?: "replace";
}) {
  const start = new Date(addedAt);
  const end = new Date(date + "T00:00:00");
  const now = new Date();
  const total = Math.max(1, daysBetween(start, end));
  const elapsed = Math.max(0, Math.min(total, daysBetween(start, now)));
  const pct = Math.round((elapsed / total) * 100);
  const remaining = daysBetween(now, end);
  let barClass = variant === "replace" ? "bg-primary" : "bg-emerald-500";
  if (variant !== "replace") {
    if (remaining <= 14) barClass = "bg-destructive";
    else if (remaining <= 30) barClass = "bg-amber-500";
  }
  return (
    <div>
      <div className="flex items-baseline justify-between font-body text-sm">
        <span>{label}</span>
        <span className="font-semibold">{formatMonthYear(date)}</span>
      </div>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className={`h-full ${barClass}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 font-body text-xs text-muted-foreground">
        {remaining > 0
          ? `${remaining} days from today`
          : "Past this estimated date — worth reviewing against the manufacturer's guidance"}
      </p>
    </div>
  );
}
