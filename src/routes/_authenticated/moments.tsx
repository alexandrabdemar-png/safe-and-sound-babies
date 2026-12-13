import { logError } from "@/lib/sanitize-error";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ArrowLeft, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveChild } from "@/hooks/useActiveChild";
import { useProGate } from "@/hooks/useProGate";
import { BottomNav } from "@/components/BottomNav";
import { settleWithin } from '@/lib/promiseTimeout';
import { SparkleIllustration } from "@/components/EmptyIllustration";
import {
  SketchDefs,
  MOMENT_ICONS,
  MOMENT_ICON_LABELS,
  parseLegacyNotes,
  resolveMomentIcon,
  fetchMilestonesResilient,
  type MomentIconKey,
} from "@/lib/momentIcons";

export const Route = createFileRoute("/_authenticated/moments")({
  ssr: false,
  component: MomentsPage,
  head: () => ({ meta: [
      { name: "description", content: "Memory Book in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:title", content: "Memory Book \u2014 Peace of Mine" },
      { property: "og:description", content: "Memory Book in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },{ title: "Memory Book — Peace of Mine" }] }),
});

type RawMoment = {
  id: string;
  title: string;
  logged_at: string | null;
  notes: string | null;
  icon: string | null;
};

type ParsedMoment = RawMoment & {
  resolvedIcon: MomentIconKey;
  displayNotes: string;
};

function formatDateLarge(dateStr: string | null) {
  if (!dateStr) return "";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

function MomentsPage() {
  const { isPro, loading: planLoading } = useProGate();
  const { activeChildId, loading: childLoading, error: childError, refresh } = useActiveChild();
  const [moments, setMoments] = useState<ParsedMoment[]>([]);
  const [loading, setLoading] = useState(true);
  const [childName, setChildName] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (childLoading) return;
    if (!activeChildId || childError) { setLoading(false); setError(childError); setMoments([]); return; }
    // `cancelled` stops a stale response from toasting or setting state
    // after the user has already navigated off this page — sonner toasts
    // render globally, not scoped to the current route, so an unguarded
    // toast here could appear on whatever screen (e.g. Home) the user has
    // already moved to. Same bug class as the first-foods.tsx fix — see
    // that file's mountedRef comment for the reported symptom.
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [mRes, cRes] = await settleWithin(Promise.all([
          fetchMilestonesResilient(activeChildId),
          supabase.from("children").select("name").eq("id", activeChildId).maybeSingle(),
        ]), 10000, 'Milestones');
        if (cancelled) return;
        if (mRes.error) throw mRes.error;
        if (cRes.error) throw cRes.error;
        const parsed: ParsedMoment[] = (mRes.data ?? []).map((m: RawMoment) => {
          const { legacyType, displayNotes } = parseLegacyNotes(m.notes);
          const resolvedIcon = resolveMomentIcon(m.icon, legacyType);
          return { ...m, resolvedIcon, displayNotes };
        });
        setMoments(parsed);
        setChildName(cRes.data?.name ?? "");
      } catch (err) {
        if (cancelled) return;
        // A thrown network/unexpected failure (fetchMilestonesResilient
        // already catches its own — this covers the children query, and
        // is the safety net that keeps the page from being stuck on its
        // loading spinner forever with no error shown).
        logError("[moments] failed to load", err);
        setError("Couldn't load your milestones. Please try again.");
        toast.error(err instanceof Error ? err.message : "Couldn't load your moments");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeChildId, childLoading, childError, reloadKey]);

  const filtered = useMemo(() => {
    let result = moments;
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (m) => m.title.toLowerCase().includes(q) || m.displayNotes.toLowerCase().includes(q),
      );
    }
    return result;
  }, [moments, search]);

  return (
    <div className="flex min-h-screen flex-col bg-background pb-28">
      <header className="px-5 pt-8 pb-2 sm:px-6 animate-fade-in">
        <div className="mx-auto max-w-md">
          <div className="mb-5 flex items-center justify-between">
            <Button asChild variant="ghost" size="sm" className="-ml-2 rounded-full font-body text-xs">
              <Link to="/home">
                <ArrowLeft className="mr-1 h-3.5 w-3.5" /> Home
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              className="rounded-full bg-primary px-4 font-body text-xs font-semibold"
            >
              <Link to="/moments/new">
                <Plus className="mr-1 h-3.5 w-3.5" /> Log a moment
                {!isPro && !planLoading && (
                  <span className="ml-1.5 rounded-full bg-white/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide">
                    Pro
                  </span>
                )}
              </Link>
            </Button>
          </div>

          <p className="font-body text-xs font-semibold uppercase tracking-[0.2em] text-accent">
            {childName ? `${childName}'s firsts` : "Little firsts"}
          </p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">Milestones</h1>
          <p className="mt-1.5 font-body text-sm text-muted-foreground">
            {moments.length > 0
              ? `${moments.length} ${moments.length === 1 ? "moment" : "moments"} logged`
              : "Nothing logged yet"}
          </p>

          <div className="relative mt-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search moments"
              className="w-full rounded-full border border-border/60 bg-card py-2.5 pl-10 pr-10 font-body text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-3.5 top-1/2 -translate-y-1/2"
              >
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            )}
          </div>

          {/* Categories removed — every entry is a milestone. */}
          <SketchDefs />

        </div>
      </header>

      <main className="flex-1 px-4 pt-6 sm:px-6">
        <div className="mx-auto max-w-md">
          {error ? <div role="alert" className="py-10 text-center"><p>{error}</p><Button className="mt-3" onClick={() => { void refresh(); setReloadKey(k => k + 1); }}>Try again</Button></div> : loading ? (
            <div className="py-10 text-center font-body text-sm text-muted-foreground">
              Loading…
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-border bg-card/40 px-6 py-12 text-center animate-scale-in">
              <SparkleIllustration className="mx-auto mb-2 h-20 w-20" />
              <p className="font-display text-lg font-semibold tracking-tight">
                {search ? "No matches" : "No milestones yet"}
              </p>
              <p className="mx-auto mt-1.5 max-w-xs font-body text-sm text-muted-foreground">
                {search
                  ? "Try a different search."
                  : "Log your first milestone and it'll be recorded here."}
              </p>
              {!search && (
                <Button
                  asChild
                  className="mt-5 rounded-full bg-primary px-5 font-body text-xs font-semibold"
                >
                  <Link to="/moments/new">
                    <Plus className="mr-1 h-3.5 w-3.5" /> Log your first moment
                  </Link>
                </Button>
              )}
            </div>
          ) : (
          <div className="relative pb-8">
              {/* Hand-drawn wavy spine */}
              <svg
                className="absolute left-1/2 top-0 bottom-0 h-full w-3 -translate-x-1/2 opacity-50"
                viewBox="0 0 12 800"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M6 0 Q 9 50 6 100 T 6 200 T 6 300 T 6 400 T 6 500 T 6 600 T 6 700 T 6 800"
                  fill="none"
                  stroke="#96A5BE"
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                  strokeLinecap="round"
                />
              </svg>
              <ul>
                {filtered.map((m, i) => {
                  const onLeft = i % 2 === 0;
                  const Icon = MOMENT_ICONS[m.resolvedIcon];
                  return (
                    <li
                      key={m.id}
                      className={`relative mb-6 flex items-center ${onLeft ? "justify-start" : "justify-end"}`}
                    >
                      <div
                        className={`w-[44%] rounded-2xl p-3 ${onLeft ? "text-right" : ""}`}
                        style={{
                          backgroundColor: "#FFFFFF",
                          border: "1.5px solid rgba(169,183,201,0.55)",
                          boxShadow: "0 1px 3px rgba(150,165,190,0.18)",
                        }}
                      >
                        <span
                          className="mb-0.5 block font-body text-[10px] font-semibold uppercase tracking-wider"
                          style={{ color: "#96A5BE" }}
                        >
                          {formatDateLarge(m.logged_at)}
                        </span>
                        <h3
                          className="mb-0.5 font-display text-sm font-medium leading-tight"
                          style={{ color: "#5A677A" }}
                        >
                          {m.title}
                        </h3>
                        {m.displayNotes && (
                          <p
                            className="font-body text-[11px] italic leading-relaxed line-clamp-3"
                            style={{ color: "#96A5BE" }}
                          >
                            {m.displayNotes}
                          </p>
                        )}
                      </div>
                      {/* Round sketch marker on the spine */}
                      <span
                        className="absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full shadow-sm"
                        style={{
                          backgroundColor: "#FFFDF9",
                          border: "2px solid #A9B7C9",
                        }}
                        aria-label={MOMENT_ICON_LABELS[m.resolvedIcon]}
                      >
                        <Icon px={22} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </main>

      <BottomNav />
    </div>
  );
}

