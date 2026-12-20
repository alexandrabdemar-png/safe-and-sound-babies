import { logError } from "@/lib/sanitize-error";
import { createFileRoute, Link } from "@tanstack/react-router";
import { groupRecallsByCategory } from "@/lib/recallRadarCategory";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { recallRadarQueryOptions } from "@/lib/recallRadarQuery";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Loader2,
  Radio,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomNav } from "@/components/BottomNav";
import { DataAsOf } from "@/components/DataAsOf";
import { supabase } from "@/integrations/supabase/client";
import { fetchRecentBabyRecalls } from "@/lib/cpscSearch";
import { isAgencyHomeUrl, recallFallbackUrl } from "@/lib/recallCheck";
import { toast } from "sonner";
import { friendlyError } from "@/lib/errors";
import {
  mapCpscResults,
  mapCriticalRecalls,
  mapExtraResults,
  mergeRecallSources,
  classifyRecallFetchStatus,
  filterDismissedRecalls,
  isNewRecall,
  isRecallDismissed,
  sortRecallsNewestFirst,
  type ExtraRecallRow,
  type RadarRecall,
} from "@/lib/recallRadarMerge";

export const Route = createFileRoute("/_authenticated/recall-radar")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { category?: string } => {
    const category = search["category"];
    return typeof category === "string" && category ? { category } : {};
  },
  component: RecallRadarPage,
  head: () => ({ meta: [
      { name: "description", content: "Recall Radar in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:title", content: "Recall Radar \u2014 Peace of Mine" },
      { property: "og:description", content: "Recall Radar in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },{ title: "Recall Radar — Peace of Mine" }] }),
});

const SOURCE_LABEL: Record<string, string> = {
  cpsc: "CPSC",
  fda: "FDA",
  critical: "Critical alert",
  usda_fsis: "USDA FSIS",
  nhtsa: "NHTSA",
  health_canada: "Health Canada",
  eu_safety_gate: "EU Safety Gate",
};

function RecallRadarPage() {
  const { user } = Route.useRouteContext();
  const { category: categoryParam } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery(recallRadarQueryOptions(user.id));
  const loading = query.isPending;
  const recalls = query.data?.recalls ?? [];
  const error = query.error?.message ?? query.data?.error ?? null;
  const degradedSources = query.data?.degradedSources ?? [];
  const dismissedIds = query.data?.dismissedIds ?? new Set<string>();
  const retry = () => query.refetch();

  // Manual select-then-insert instead of a plain upsert on (user_id,
  // recall_id) — matches the established pattern in alerts.tsx/home.tsx for
  // insight_dismissals, kept here too for consistency even though this
  // table's constraint is unambiguous (only one migration ever created it).
  async function markRecallDone(recallId: string) {

    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) return;
    try {
      const { data: existing, error: selectError } = await supabase
        .from("recall_radar_dismissals")
        .select("id")
        .eq("user_id", userId)
        .eq("recall_id", recallId)
        .maybeSingle();
      if (selectError) throw selectError;
      if (!existing) {
        const { error: insertError } = await supabase
          .from("recall_radar_dismissals")
          .insert({ user_id: userId, recall_id: recallId });
        if (insertError) throw insertError;
      }
      await queryClient.invalidateQueries({ queryKey: ["recall-radar", user.id] });
    } catch (err) {
      toast.error(friendlyError((err as { message?: string })?.message ?? err));
    }
  }

  // Newest first (last 30 days only) so the freshest recalls are on top;
  // counts still come from the shared query cache, so Home and this page agree.
  const visibleRecalls = sortRecallsNewestFirst(query.data?.visibleRecalls ?? []);
  // Categories in a fixed order ("Other" last), newest first inside each one.
  const groups = groupRecallsByCategory(visibleRecalls);
  const selected = groups.find((g) => g.category === categoryParam)?.category ?? null;
  const shownGroups = selected ? groups.filter((g) => g.category === selected) : groups;
  const chooseCategory = (category: string | null) =>
    void navigate({ to: ".", search: category ? { category } : {}, replace: true });
  const reviewedRecalls = sortRecallsNewestFirst(
    recalls.filter((r) => isRecallDismissed(r, dismissedIds)),
  );

  return (
    <div className="flex min-h-screen flex-col bg-background pb-28 animate-fade-in">
      <header className="px-5 pt-8 pb-4 sm:px-6">
        <div className="mx-auto max-w-md">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-ml-2 rounded-full font-body text-xs"
          >
            <Link to="/home">
              <ArrowLeft className="mr-1 h-3.5 w-3.5" /> Home
            </Link>
          </Button>
          <div className="mt-3 flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-destructive/15 text-destructive">
              <Radio className="h-4.5 w-4.5" />
            </span>
            <div>
              <h1 className="font-display text-3xl font-semibold tracking-tight">Recall Radar</h1>
              <p className="font-body text-xs text-muted-foreground">
                Baby &amp; kids product recalls · last 30 days
              </p>
            </div>
          </div>
          <DataAsOf
            sources={["cpsc", "fda", "usda_fsis", "nhtsa", "health_canada", "eu_safety_gate"]}
            className="mt-2"
            showSources={false}
          />
        </div>
      </header>

      <main className="flex-1 px-5 sm:px-6">
        <div className="mx-auto max-w-md space-y-4">
          {loading ? (
            <div className="flex items-center gap-2 py-10 font-body text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Scanning recall databases…
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-4 font-body text-sm text-destructive space-y-3">
              <p>{error}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={retry}
                className="rounded-full border-destructive/40 font-body text-xs text-destructive hover:bg-destructive/10"
              >
                <RotateCw className="mr-1.5 h-3.5 w-3.5" /> Try again
              </Button>
            </div>
          ) : visibleRecalls.length === 0 ? (
            <div className="rounded-3xl border border-border/60 bg-card px-5 py-10 text-center animate-scale-in">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <p className="font-display text-lg font-semibold tracking-tight">
                {recalls.length > 0 ? "You're all caught up" : "No recalls found this month"}
              </p>
              <p className="mt-1 mx-auto max-w-xs font-body text-sm text-muted-foreground">
                {recalls.length > 0
                  ? "You've marked every recall from the last 30 days as done."
                  : "No baby or kids product recalls were issued in the last 30 days, based on the sources we check roughly every 30 minutes."}
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <p className="font-body text-sm font-semibold text-destructive">
                  {visibleRecalls.length} recall{visibleRecalls.length !== 1 ? "s" : ""} this month
                </p>
                <span className="font-body text-xs text-muted-foreground">
                  6 agencies + brand watch
                </span>
              </div>
              {degradedSources.length > 0 && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 font-body text-xs text-amber-800 dark:text-amber-400">
                  <span>
                    Couldn't load the latest from {degradedSources.join(" and ")} — this list may be
                    incomplete.
                  </span>
                  <button
                    type="button"
                    onClick={retry}
                    className="shrink-0 font-semibold underline underline-offset-2"
                  >
                    Retry
                  </button>
                </div>
              )}
              <div
                role="group"
                aria-label="Filter recalls by category"
                className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
              >
                <CategoryChip
                  label="All"
                  count={visibleRecalls.length}
                  active={selected === null}
                  onClick={() => chooseCategory(null)}
                />
                {groups.map((g) => (
                  <CategoryChip
                    key={g.category}
                    label={g.category}
                    count={g.recalls.length}
                    active={selected === g.category}
                    onClick={() => chooseCategory(g.category)}
                  />
                ))}
              </div>
              {shownGroups.map((g) => (
                <section key={g.category} aria-label={g.category} className="space-y-3">
                  <h2 className="pt-2 font-display text-lg font-semibold tracking-tight">
                    {g.category}{" "}
                    <span className="font-body text-xs font-normal text-muted-foreground">
                      {g.recalls.length}
                    </span>
                  </h2>
                  <ul className="space-y-3">
                    {g.recalls.map((r) => (
                      <RecallCard key={r.id} recall={r} onDone={() => markRecallDone(r.id)} />
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )}

          {dismissedIds.size > 0 && <details className="font-body text-sm">
            <summary className="cursor-pointer">Reviewed recalls</summary>
            <ul className="mt-3 space-y-3">{reviewedRecalls.map(r => <RecallCard key={r.id} recall={r} />)}</ul>
          </details>}
          <div className="rounded-2xl border border-border/40 bg-muted/30 px-4 py-3 font-body text-xs text-muted-foreground space-y-1">
            <p>
              Data sourced from CPSC, the FDA, USDA FSIS, NHTSA, and Health Canada. For the complete
              CPSC list visit{" "}
              <a
                href="https://cpsc.gov/Recalls"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-foreground underline underline-offset-2"
              >
                cpsc.gov/Recalls
              </a>
            </p>
            <p>
              EU Safety Gate alerts are compiled from public listings, since the European Commission
              doesn't offer a direct data feed. For the official, up-to-date record, visit{" "}
              <a
                href="https://ec.europa.eu/safety-gate-alerts/screen/webReport"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-foreground underline underline-offset-2"
              >
                Safety Gate
              </a>
              .
            </p>
          </div>
        </div>
      </main>

      <BottomNav />
    </div>
  );
}

function CategoryChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-11 shrink-0 whitespace-nowrap rounded-full border px-4 font-body text-xs font-medium transition-colors ${
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border/60 bg-card text-muted-foreground hover:border-primary/60"
      }`}
    >
      {label} <span>({count})</span>
    </button>
  );
}

function RecallCard({ recall, onDone }: { recall: RadarRecall; onDone?: () => void }) {
  const href = recall.url || recallFallbackUrl(recall.title, recall.source);
  // Some agencies (EU Safety Gate) give no link to the single alert, only
  // their general site — say so rather than promise "Full recall details".
  const generic = isAgencyHomeUrl(href);
  const linkLabel = generic
    ? `Look it up on ${SOURCE_LABEL[recall.source] ?? "the agency site"}`
    : "Full recall details";
  return (
    <li className="rounded-2xl border border-destructive/25 bg-destructive/5 px-4 py-4 space-y-2">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-destructive/15 text-destructive">
          <ShieldAlert className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-body text-sm font-semibold leading-snug text-foreground">
            {recall.title}
          </p>
          <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
            {isNewRecall(recall) && (
              <span className="rounded-full bg-primary/15 px-1.5 py-0.5 font-body text-[0.625rem] font-semibold uppercase tracking-wide text-primary">
                New
              </span>
            )}
            {recall.dateLabel && (
              <span className="font-body text-xs text-muted-foreground">{recall.dateLabel}</span>
            )}
            <span className="rounded-full bg-muted px-1.5 py-0.5 font-body text-[0.625rem] font-semibold uppercase tracking-wide text-muted-foreground">
              {SOURCE_LABEL[recall.source] ?? recall.source}
            </span>
            {!recall.official && (
              <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 font-body text-[0.625rem] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-400">
                Unofficial source
              </span>
            )}
          </div>
        </div>
      </div>
      {recall.description && (
        <p className="font-body text-xs text-muted-foreground leading-relaxed pl-10 line-clamp-3">
          {recall.description}
        </p>
      )}
      {recall.lotPattern && (
        <p className="font-body text-xs text-muted-foreground pl-10">
          Affected batch/lot:{" "}
          <span className="font-semibold text-foreground">{recall.lotPattern}</span>
        </p>
      )}
      {recall.referenceNumber && (
        <p className="font-body text-xs text-muted-foreground pl-10">
          Alert number:{" "}
          <span className="font-semibold text-foreground select-all">{recall.referenceNumber}</span>
        </p>
      )}
      <div className="pl-10 flex items-center gap-3">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-body text-xs font-semibold text-destructive underline underline-offset-2"
        >
          {linkLabel} <ArrowUpRight className="h-3 w-3" />
        </a>
        {onDone && (
          <Button
            size="sm"
            variant="ghost"
            onClick={onDone}
            className="rounded-full font-body text-xs text-muted-foreground"
          >
            <Check className="mr-1 h-3.5 w-3.5" /> Mark as done
          </Button>
        )}
      </div>
    </li>
  );
}
