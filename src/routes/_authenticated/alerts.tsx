import { RecallApplicabilityControl } from "@/components/RecallApplicabilityControl";
import { logError } from "@/lib/sanitize-error";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { BottomNav } from "@/components/BottomNav";
import { AlertTriangle, ArrowLeft, ArrowUpRight, AlarmClock, Check, ChevronDown, ChevronUp, Clock, Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { hapticSuccess, hapticDismiss } from "@/lib/haptic";
import { friendlyError } from "@/lib/errors";
import { BellIllustration } from "@/components/EmptyIllustration";
import { RecallDateNotice } from "@/components/RecallDateNotice";
import { recallVerificationUrl, recallVerifyLinkLabel, lotMatches, canCompareRecallLot } from "@/lib/recallCheck";
import { DataAsOf } from "@/components/DataAsOf";
import { REVIEW_WINDOWS, sixMonthReminder, withinReviewWindow } from "@/lib/alertReminders";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { computeBlockedRuleIds } from "@/lib/insightDismissals";

export const Route = createFileRoute("/_authenticated/alerts")({
  validateSearch: (search: Record<string, unknown>): { review?: string } => ({
    ...(typeof search["review"] === "string" ? { review: search["review"] } : {}),
  }),
  ssr: false,
  component: AlertsPage,
  head: () => ({ meta: [
      { name: "description", content: "Alerts in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:title", content: "Alerts \u2014 Peace of Mine" },
      { property: "og:description", content: "Alerts in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },{ title: "Alerts — Peace of Mine" }] }),
});

type Product = {
  id: string;
  name: string;
  brand: string | null;
  size: string | null;
  replace_at: string | null;
  predicted_replacement_date: string | null;
};

type RecallMatch = {
  id: string;
  acknowledged: boolean;
  product_id: string;
  products: { name: string; brand: string | null; lot_number: string | null } | null;
  recalls: {
    id: string;
    title: string;
    hazard: string | null;
    remedy: string | null;
    description: string | null;
    url: string | null;
    recall_date: string | null;
    lot_pattern: string | null;
    source: string | null;
    source_id: string | null;
  } | null;
};

type InsightAlert = {
  id: string;
  rule_id: string;
  child_id: string;
  title: string;
  body: string;
};

/**
 * A one-line summary for a recall card: prefer the real hazard text, but
 * fall back to the free-text description (populated by every source, per
 * recallBatch.ts / allRecallSources.ts) rather than the recall's own
 * title — which is already shown as its own line right above wherever
 * this is used, so falling back to title just repeats it with nothing
 * new. Exported for testing since FDA and the hardcoded "critical" list
 * never populate hazard, making this fallback path a real, common case,
 * not a rare edge.
 */
export function recallSnippet(recall: {
  hazard: string | null;
  description: string | null;
  title: string;
}): string {
  return recall.hazard ?? recall.description ?? recall.title;
}

/**
 * The full-detail card (RecallCard) shows hazard and remedy as separate
 * labeled lines when present. Only when BOTH are missing — the FDA /
 * "critical" source case — does it need a single combined fallback line,
 * since showing two empty labeled lines would be worse than one
 * unlabeled one.
 */
export function recallDetailsFallback(recall: {
  hazard: string | null;
  remedy: string | null;
  description: string | null;
}): string | null {
  if (recall.hazard || recall.remedy) return null;
  return recall.description;
}

function daysFromNow(dateStr: string): number {
  const d = new Date(dateStr + "T00:00:00").getTime();
  const now = Date.now();
  return Math.round((d - now) / (1000 * 60 * 60 * 24));
}

function relative(dateStr: string): string {
  const days = daysFromNow(dateStr);
  if (days < 0) return `${Math.abs(days)}d past estimate`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 7) return `in ${days} days`;
  if (days < 14) return "next week";
  return new Date(dateStr + "T00:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

type RecallHistoryItem = {
  id: string;
  title: string;
  hazard: string | null;
  remedy: string | null;
  description: string | null;
  url: string | null;
  recall_date: string | null;
  category: string | null;
  source: string | null;
};

function AlertsPage() {
  const { review } = Route.useSearch();
  const navigate = Route.useNavigate();
  const reviewWindow = REVIEW_WINDOWS.some((w) => w.value === review) ? review! : "all";
  const [savingRuleIds, setSavingRuleIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [recalls, setRecalls] = useState<RecallMatch[]>([]);
  const [activeChildId, setActiveChildIdState] = useState<string | null>(null);
  const [dismissedRuleIds, setDismissedRuleIds] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<"alerts" | "history">("alerts");
  const [history, setHistory] = useState<RecallHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    if (activeTab === "history" && history.length === 0) void loadHistory();
  }, [activeTab]);

  async function loadHistory() {
    setHistoryLoading(true);
    // Get the user's product categories to filter relevant recalls
    const { data: prods } = await supabase.from("products").select("category");
    const cats = new Set((prods ?? []).map((p: { category: string | null }) => p.category).filter(Boolean) as string[]);

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const { data, error } = await supabase
      .from("recalls")
      .select("id, title, hazard, remedy, description, url, recall_date, category, source")
      .gte("recall_date", cutoffStr)
      .order("recall_date", { ascending: false })
      .limit(100);

    if (error) { toast.error(friendlyError(error.message)); setHistoryLoading(false); return; }

    // If user has product categories, prefer matching ones; otherwise show all
    const items = (data ?? []) as RecallHistoryItem[];
    const filtered = cats.size > 0
      ? items.filter((r) => !r.category || cats.has(r.category))
      : items;

    setHistory(filtered);
    setHistoryLoading(false);
  }

  async function loadData() {
    setLoading(true);

    // Get active child id
    let childId: string | null = null;
    try { childId = localStorage.getItem("safesound.activeChildId"); } catch {}
    if (!childId) {
      const { data: kids } = await supabase.from("children").select("id").order("created_at", { ascending: true }).limit(1);
      childId = kids?.[0]?.id ?? null;
    }
    setActiveChildIdState(childId);

    const { data: authData } = await supabase.auth.getUser();
    const currentUserId = authData.user?.id;
    const [pRes, rRes, dismRes] = await Promise.all([
      supabase
        .from("products")
        .select("id, name, brand, size, replace_at, predicted_replacement_date")
        // A recalled product belongs under Safety recalls, not replacements.
        .eq("recalled", false)
        .or("replace_at.not.is.null,predicted_replacement_date.not.is.null"),
      supabase
        .from("product_recalls")
        .select(
          "id, acknowledged, product_id, products(name, brand, lot_number), recalls(id, title, hazard, remedy, description, url, recall_date, lot_pattern, source, source_id)",
        )
        .eq("acknowledged", false),
      // Previously missing entirely: a "Mark as done" wrote to
      // insight_dismissals correctly, but nothing here ever read it back,
      // so a dismissed replacement reappeared on every reload — it only
      // stayed hidden for the rest of the current in-memory session.
      // Mirrors home.tsx's dismissedIds load for the exact same table (see
      // saveInsightResponse there for the write-side twin of
      // markInsightDone below).
      currentUserId
        ? supabase
            .from("insight_dismissals")
            .select("rule_id, action, until")
            .eq("user_id", currentUserId)
            .like("rule_id", "replace:%")
        : Promise.resolve({
            data: [] as { rule_id: string; action: string; until: string | null }[],
            error: null,
          }),
    ]);

    if (pRes.error) toast.error(friendlyError(pRes.error.message));
    else setProducts((pRes.data ?? []) as Product[]);
    if (rRes.error) toast.error(friendlyError(rRes.error.message));
    else setRecalls((rRes.data ?? []) as unknown as RecallMatch[]);
    if (dismRes.error) {
      toast.error(friendlyError(dismRes.error.message));
    } else {
      setDismissedRuleIds(computeBlockedRuleIds(dismRes.data ?? []));
    }
    setLoading(false);
  }

  // Manual select-then-update-or-insert instead of `.upsert(..., { onConflict })`
  // — same fix, and same reason, as home.tsx's saveInsightResponse for this
  // exact table: onConflict requires a real unique constraint matching those
  // exact columns, and insight_dismissals' live constraint is (child_id,
  // rule_id) — two competing migrations once left a 3-column onConflict spec
  // silently mismatched, so every upsert threw "no unique or exclusion
  // constraint matching the ON CONFLICT specification" (swallowed here as
  // the generic "Something went wrong" toast) and no dismissal was ever
  // saved. This works regardless of which unique constraint is currently live.
  async function saveReminderResponse(ruleId: string, action: "done" | "snoozed") {
    if (!activeChildId) { toast.error("Select a child profile before saving a reminder."); return; }
    if (savingRuleIds.has(ruleId)) return;
    setSavingRuleIds((prev) => new Set([...prev, ruleId]));
    const until = action === "snoozed" ? sixMonthReminder() : null;
    try {
      const { data: userData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const userId = userData.user?.id;
      if (!userId) throw new Error("Please sign in again to save your reminder.");
      const { data: existing, error: selectError } = await supabase
        .from("insight_dismissals")
        .select("id")
        .eq("user_id", userId)
        .eq("rule_id", ruleId)
        .limit(1)
        .maybeSingle();
      if (selectError) throw selectError;

      if (existing) {
        const { data: saved, error } = await supabase
          .from("insight_dismissals")
          .update({ user_id: userId, action, until })
          .eq("user_id", userId).eq("rule_id", ruleId).select("id");
        if (error) throw error;
        if (!saved?.length) throw new Error("Could not save this reminder. Please try again.");
      } else {
        const { data: saved, error } = await supabase.from("insight_dismissals").insert({
          user_id: userId,
          child_id: activeChildId,
          rule_id: ruleId,
          action,
          until,
        }).select("id");
        if (error) throw error;
        if (!saved?.length) throw new Error("Could not save this reminder. Please try again.");
      }
      setDismissedRuleIds((prev) => new Set([...prev, ruleId]));
      hapticSuccess();
      toast.success(action === "done" ? "Reminder removed. Your product is still saved." : "Reminder hidden for 6 months. Your product is still saved.");
    } catch (err) {
      toast.error(friendlyError((err as { message?: string })?.message ?? err));
    } finally {
      setSavingRuleIds((prev) => { const next = new Set(prev); next.delete(ruleId); return next; });
    }
  }

  const replaceDue = useMemo(
    () =>
      products
        .map((p) => ({ ...p, when: p.predicted_replacement_date ?? p.replace_at }))
        .filter((p): p is Product & { when: string } => !!p.when)
        .sort((a, b) => a.when.localeCompare(b.when)),
    [products],
  );

  async function dismissRecall(id: string) {
    const prev = recalls;
    setRecalls((r) => r.filter((x) => x.id !== id));
    hapticDismiss();
    // Chained .select() so an RLS policy silently blocking the update (which
    // Postgres reports as "0 rows affected", not an error) is still caught
    // here instead of looking like a success that didn't actually persist.
    const { data, error } = await supabase
      .from("product_recalls")
      .update({ acknowledged: true })
      .eq("id", id)
      .select("id");
    if (error || !data?.length) {
      logError("product_recalls acknowledge failed:", error ?? "0 rows updated (likely blocked by RLS)");
      setRecalls(prev);
      toast.error(error ? friendlyError(error.message) : friendlyError("row-level security"));
    }
  }

  const visibleReplace = useMemo(() => replaceDue.filter((p) => !dismissedRuleIds.has(`replace:${p.id}`)), [replaceDue, dismissedRuleIds]);

  const filteredReplace = visibleReplace.filter((p) => withinReviewWindow(p.when, reviewWindow));
  const empty = !loading && recalls.length === 0 && visibleReplace.length === 0;

  // Recalls for products you own (already in `recalls` state — these are product_recalls with acknowledged=false)
  const ownedRecalls = recalls;

  return (
    <div className="flex min-h-screen flex-col bg-background pb-28">
      <header className="px-5 pt-10 pb-6 sm:px-6">
        <div className="mx-auto max-w-md">
          <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2 rounded-full font-body text-xs">
            <Link to="/home"><ArrowLeft className="mr-1 h-3.5 w-3.5" /> Home</Link>
          </Button>
          <p className="font-body text-xs font-semibold uppercase tracking-[0.2em] text-accent">
            Your reminders
          </p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">Alerts</h1>
          <p className="mt-2 font-body text-sm text-muted-foreground">
            Recalls and replacements for the gear you've logged.
          </p>
        </div>
      </header>

      {/* Tab switcher */}
      <div className="px-5 pb-2 sm:px-6">
        <div className="mx-auto max-w-md">
          <div className="flex rounded-2xl bg-muted p-1">
            <button
              onClick={() => setActiveTab("alerts")}
              className={`flex-1 rounded-xl py-2 font-body text-sm font-semibold transition-all ${activeTab === "alerts" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
            >
              My Alerts
            </button>
            <button
              onClick={() => setActiveTab("history")}
              className={`flex-1 rounded-xl py-2 font-body text-sm font-semibold transition-all ${activeTab === "history" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}
            >
              Recall History
            </button>
          </div>
        </div>
      </div>

      {activeTab === "history" && (
        <main className="flex-1 px-5 pb-8 sm:px-6">
          <div className="mx-auto max-w-md">
            <p className="mb-1.5 font-body text-xs text-muted-foreground">
              Recalls published in the last 90 days in your product categories — whether you own the specific product or not.
            </p>
            <DataAsOf
              sources={["usda_fsis", "nhtsa", "health_canada", "eu_safety_gate"]}
              className="mb-4"
            />
            {historyLoading ? (
              <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : history.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-border bg-card/40 px-6 py-12 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-forest/15 text-forest">
                  <Clock className="h-5 w-5" />
                </div>
                <p className="font-display text-lg font-semibold tracking-tight">No recalls in the past 90 days</p>
                <p className="mx-auto mt-1 max-w-xs font-body text-sm text-muted-foreground">
                  No recalls were issued in your product categories over the last 3 months.
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {history.map((r) => <RecallHistoryCard key={r.id} item={r} />)}
              </ul>
            )}
          </div>
        </main>
      )}

      {activeTab === "alerts" && (
      <>
      {/* Previously only the "Recall History" tab showed a freshness
          signal — the actual recall matches on this tab (the screen a
          user lands on and cares about most) had no way to tell how
          recent the scan behind them was, a real black-box gap flagged by
          a UX walkthrough. No `sources` filter here (unlike History's
          curated subset) since a match on this tab can come from any of
          the 7 recall sources. */}
      {!loading && (
        <div className="px-5 pb-2 sm:px-6">
          <div className="mx-auto max-w-md">
            <DataAsOf />
          </div>
        </div>
      )}

      {/* Prominent banner: products you own with active recalls */}
      {!loading && ownedRecalls.length > 0 && (
        <div className="px-5 pb-4 sm:px-6">
          <div className="mx-auto max-w-md">
            <div role="status" aria-live="polite" className="rounded-3xl border-2 border-destructive/40 bg-destructive/8 p-5" style={{ backgroundColor: "rgba(185, 28, 28, 0.06)" }}>
              <div className="mb-3 flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-destructive/20 text-destructive">
                  <AlertTriangle className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-base font-semibold text-destructive">
                    Possible Recall Matches on Your Products
                  </h2>
                  <p className="font-body text-xs text-destructive">
                    {ownedRecalls.length} product{ownedRecalls.length !== 1 ? "s" : ""} matched by name to an active
                    recall — verify against the official notice below before assuming it applies.
                  </p>
                </div>
              </div>
              <ul className="space-y-2.5">
                {ownedRecalls.map((r) => (
                  <BannerRecallItem key={r.id} item={r} onSaved={() => void loadData()} />
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 px-5 sm:px-6">
        <div className="mx-auto max-w-md space-y-8">
          {loading ? (
            <div className="flex justify-center pt-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : empty ? (
            <EmptyState />
          ) : (
            <>
              {recalls.length > 0 && (
                <Section title="Safety recalls" tone="danger" icon={AlertTriangle}>
                  <ul className="space-y-3">
                    {recalls.map((r) => (
                      <RecallCard key={r.id} item={r} onSaved={() => void loadData()} onDismiss={() => dismissRecall(r.id)} />
                    ))}
                  </ul>
                </Section>
              )}

              {visibleReplace.length > 0 && (
                <Section title="Worth reviewing for replacement" icon={AlarmClock}>
                  <label htmlFor="review-window" className="mb-2 block font-body text-xs font-semibold">Replacement timeframe</label>
                  <Select value={reviewWindow} onValueChange={(value) => void navigate({ search: (prev) => ({ ...prev, review: value }), replace: true })}>
                    <SelectTrigger id="review-window" className="rounded-xl bg-card font-body"><SelectValue /></SelectTrigger>
                    <SelectContent>{REVIEW_WINDOWS.map((w) => <SelectItem key={w.value} value={w.value}>{w.label}</SelectItem>)}</SelectContent>
                  </Select>
                  <p className="mt-2 mb-3 font-body text-xs text-muted-foreground">This only filters replacement reminders. Safety recalls always stay visible. Choose All dates to see items due later.</p>
                  {filteredReplace.length === 0 && <p className="rounded-2xl border border-dashed border-border p-4 font-body text-sm text-muted-foreground">No replacement reminders in this timeframe. Your later reminders are still saved.</p>}
                  <ul className="space-y-2.5">
                    {filteredReplace.map((p) => (
                      <ProductRow
                        key={p.id}
                        name={p.name}
                        meta={[p.brand, p.size].filter(Boolean).join(" · ")}
                        when={relative(p.when)}
                        overdue={daysFromNow(p.when) < 0}
                        onDone={() => void saveReminderResponse(`replace:${p.id}`, "done")}
                        onSnooze={() => void saveReminderResponse(`replace:${p.id}`, "snoozed")}
                        saving={savingRuleIds.has(`replace:${p.id}`)}
                      />
                    ))}
                  </ul>
                </Section>
              )}

            </>
          )}
        </div>
      </main>

      </>
      )}

      <BottomNav />
    </div>
  );
}

function RecallHistoryCard({ item }: { item: RecallHistoryItem }) {
  const [expanded, setExpanded] = useState(false);
  const snippet = recallSnippet(item);
  const isLong = snippet.length > 80;
  const date = item.recall_date ? new Date(item.recall_date + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  return (
    <li className="rounded-2xl border border-border/60 bg-card px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <p className="font-display text-sm font-semibold tracking-tight text-foreground">{item.title}</p>
        {date && <span className="shrink-0 font-body text-[0.625rem] text-muted-foreground">{date}</span>}
      </div>
      {item.category && (
        <span className="mt-1 inline-block rounded-full bg-muted px-2 py-0.5 font-body text-[0.625rem] text-muted-foreground capitalize">{item.category.replace(/_/g, " ")}</span>
      )}
      <p className={`mt-1.5 font-body text-xs text-foreground/70 ${!expanded && isLong ? "line-clamp-2" : ""}`}>{snippet}</p>
      {isLong && (
        <button type="button" onClick={() => setExpanded((e) => !e)}
          className="mt-1 inline-flex items-center gap-0.5 font-body text-xs font-semibold text-primary hover:underline">
          {expanded ? <><ChevronUp className="h-3 w-3" /> Less</> : <><ChevronDown className="h-3 w-3" /> More</>}
        </button>
      )}
      <a href={recallVerificationUrl(item)} target="_blank" rel="noopener noreferrer"
        className="mt-2 inline-flex items-center gap-1 font-body text-xs font-semibold text-destructive hover:underline">
        {recallVerifyLinkLabel(item)} <ArrowUpRight className="h-3 w-3" />
      </a>
    </li>
  );
}

function Section({
  title,
  icon: Icon,
  tone,
  children,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "danger";
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center gap-2">
        <span
          className={
            tone === "danger"
              ? "flex h-7 w-7 items-center justify-center rounded-full bg-destructive/15 text-destructive"
              : "flex h-7 w-7 items-center justify-center rounded-full bg-sand/60 text-accent"
          }
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <h2 className="font-display text-lg font-semibold tracking-tight">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function RecallCard({ item, onDismiss, onSaved }: { item: RecallMatch; onDismiss: () => void; onSaved: () => void }) {
  const recall = item.recalls;
  const product = item.products;
  if (!recall) return null;
  return (
    <li className="rounded-3xl border border-destructive/30 bg-destructive/5 p-4">
      <p className="font-display text-base font-semibold tracking-tight text-foreground">
        {product?.name ?? recall.title}
      </p>
      <p className="mt-1 font-body text-xs uppercase tracking-[0.15em] text-destructive">
        {recall.title}
      </p>
      <RecallDateNotice recallDate={recall.recall_date} />
      {recall.hazard && (
        <p className="mt-3 font-body text-sm text-foreground/80">
          <span className="font-semibold">Hazard:</span> {recall.hazard}
        </p>
      )}
      {recall.remedy && (
        <p className="mt-1.5 font-body text-sm text-foreground/80">
          <span className="font-semibold">What to do:</span> {recall.remedy}
        </p>
      )}
      {/* FDA recalls and the hardcoded "critical" list never populate
          hazard/remedy (see recallBatch.ts's cpscRecallToCatalogRow vs
          fdaRecallToCatalogRow/criticalRecallToCatalogRow) — without this
          fallback those recalls showed only a title and a "Read details"
          link, no inline explanation at all. description is the one field
          every source populates. */}
      {recallDetailsFallback(recall) && (
        <p className="mt-3 font-body text-sm text-foreground/80">
          <span className="font-semibold">Details:</span> {recallDetailsFallback(recall)}
        </p>
      )}
      <p className="mt-1.5 font-body text-xs text-foreground/80">
        <span className="font-semibold">Affected lot / batch / best-by:</span> {recall.lot_pattern || "Not provided in the saved notice. Check the official record before deciding whether your item is affected."}
      </p>
      {recall.source === "fda" && recall.source_id && <p className="mt-1 font-body text-xs text-muted-foreground">FDA recall number: {recall.source_id}</p>}
      {product?.lot_number && recall.lot_pattern && canCompareRecallLot(recall.lot_pattern) && (
        <p className={`mt-1 font-body text-xs font-semibold ${lotMatches(product.lot_number, recall.lot_pattern) ? "text-destructive" : "text-emerald-700"}`}>
          {lotMatches(product.lot_number, recall.lot_pattern)
            ? "Your recorded batch/lot matches this recall."
            : "Your recorded batch/lot doesn't match this recall's listed batch/lot — still worth double-checking manually."}
        </p>
      )}
      <div className="mt-4 flex items-center gap-2">
        <a
          href={recallVerificationUrl(recall)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-full bg-destructive px-3.5 py-1.5 font-body text-xs font-semibold text-destructive-foreground"
        >
          Read details <ArrowUpRight className="h-3 w-3" />
        </a>
        <Button
          size="sm"
          variant="ghost"
          onClick={onDismiss}
          className="rounded-full font-body text-xs"
        >
          <Check className="mr-1 h-3.5 w-3.5" /> I've handled it
        </Button>
      </div>
      {recall.source && recall.source_id && <RecallApplicabilityControl productId={item.product_id} source={recall.source} sourceId={recall.source_id} onSaved={onSaved} />}
    </li>
  );
}

function ProductRow({
  name,
  meta,
  when,
  overdue,
  onDone,
  onSnooze,
  saving,
}: {
  name: string;
  meta: string;
  when: string;
  overdue: boolean;
  onDone?: () => void;
  onSnooze?: () => void;
  saving: boolean;
}) {
  return (
    <li className="rounded-2xl border border-border/60 bg-card px-4 py-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="min-w-0">
          <p className="truncate font-display text-sm font-semibold tracking-tight">{name}</p>
          {meta && <p className="truncate font-body text-xs text-muted-foreground">{meta}</p>}
        </div>
        <span
          className={
            overdue
              ? "shrink-0 rounded-full bg-destructive/15 px-2.5 py-1 font-body text-[0.6875rem] font-semibold text-destructive"
              : "shrink-0 rounded-full bg-sand/60 px-2.5 py-1 font-body text-[0.6875rem] font-semibold text-foreground/70"
          }
        >
          {when}
        </span>
      </div>
      {onDone && (
        <div className="mt-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={saving} onClick={onSnooze} className="min-h-11 rounded-full font-body text-xs">
              <Clock className="mr-1 h-3.5 w-3.5" /> Remind me in 6 months
            </Button>
            <Button size="sm" variant="ghost" disabled={saving} onClick={onDone} className="min-h-11 rounded-full font-body text-xs">
              <Check className="mr-1 h-3.5 w-3.5" /> Done — remove reminder
            </Button>
          </div>
          <p className="mt-1.5 font-body text-xs text-muted-foreground">Done removes this reminder, not your product. Remind me hides it for 6 months, then shows it again in All dates.</p>
        </div>
      )}
    </li>
  );
}

function BannerRecallItem({ item, onSaved }: { item: RecallMatch; onSaved: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const recall = item.recalls;
  const product = item.products;
  if (!recall) return null;
  const snippet = recallSnippet(recall);
  const isLong = snippet.length > 80;
  return (
    <li className="rounded-2xl border border-destructive/25 bg-white/70 px-4 py-3 dark:bg-destructive/10">
      <p className="font-display text-sm font-semibold tracking-tight text-foreground">
        {product?.name ?? recall.title}
      </p>
      <RecallDateNotice recallDate={recall.recall_date} />
      <p className={`mt-2 font-body text-xs text-foreground/70 ${!expanded && isLong ? "line-clamp-2" : ""}`}>{snippet}</p>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="mt-1 inline-flex items-center gap-0.5 font-body text-xs font-semibold text-destructive hover:underline"
        >
          {expanded ? <><ChevronUp className="h-3 w-3" /> Show less</> : <><ChevronDown className="h-3 w-3" /> Show more</>}
        </button>
      )}
      <p className="mt-1 font-body text-xs text-foreground/80">
        <span className="font-semibold">Affected lot / batch / best-by:</span> {recall.lot_pattern || "Not provided in the saved notice. Check the official record."}
      </p>
      {recall.source === "fda" && recall.source_id && <p className="mt-1 font-body text-xs text-muted-foreground">FDA recall number: {recall.source_id}</p>}
      {product?.lot_number && recall.lot_pattern && canCompareRecallLot(recall.lot_pattern) && (
        <p className={`mt-0.5 font-body text-[0.6875rem] font-semibold ${lotMatches(product.lot_number, recall.lot_pattern) ? "text-destructive" : "text-emerald-700"}`}>
          {lotMatches(product.lot_number, recall.lot_pattern) ? "Matches your recorded batch/lot" : "Doesn't match your recorded batch/lot"}
        </p>
      )}
      <a
        href={recallVerificationUrl(recall)}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-flex items-center gap-1 font-body text-xs font-semibold text-destructive hover:underline"
      >
        {recallVerifyLinkLabel(recall)} <ArrowUpRight className="h-3 w-3" />
      </a>
      {recall.source && recall.source_id && <div className="mt-3"><RecallApplicabilityControl productId={item.product_id} source={recall.source} sourceId={recall.source_id} onSaved={onSaved} /></div>}
    </li>
  );
}

function EmptyState() {
  return (
    <div className="rounded-3xl border border-dashed border-border bg-card/40 px-6 py-12 text-center animate-scale-in">
      <BellIllustration className="mx-auto mb-2 h-24 w-24" />
      <p className="font-display text-lg font-semibold tracking-tight">Nothing on your radar right now</p>
      <p className="mx-auto mt-1 max-w-xs font-body text-sm text-muted-foreground">
        When something needs your attention — a recall or a replacement — it'll show up here. Add a product to get started.
      </p>
      <Link to="/products/new">
        <Button className="mt-5 rounded-full font-body text-xs font-semibold" size="sm">
          <Plus className="mr-1 h-3.5 w-3.5" /> Add your first product
        </Button>
      </Link>
    </div>
  );
}
