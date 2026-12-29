import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Search, Loader2, AlertTriangle, ShieldCheck, ExternalLink, X, Check, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import { BottomNav } from "@/components/BottomNav";
import { lookupBarcode } from "@/lib/barcodeLookup";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { RecallDateNotice } from "@/components/RecallDateNotice";
import { checkRecallsWithStatus, recallVerificationUrl, recallSourceLabel, type RecallHit } from "@/lib/recallCheck";

export const Route = createFileRoute("/recall-search")({
  // ?scan=1 opens the camera straight away.
  validateSearch: (s: Record<string, unknown>): { scan?: boolean } => ({
    scan: s.scan === 1 || s.scan === "1" || s.scan === true ? true : undefined,
  }),
  ssr: false,
  component: PublicRecallSearchPage,
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Recall Search — Peace of Mine" },
      {
        name: "description",
        content:
          "Free public recall lookup for baby and kids products — no account required. Search a product name to check CPSC, FDA, and other official recall databases.",
      },
      { property: "og:title", content: "Recall Search — Peace of Mine" },
      {
        property: "og:description",
        content: "Free public recall lookup for baby and kids products — no account required.",
      },
      { property: "og:url", content: "https://peaceofminebaby.com/recall-search" },
    ],
    links: [{ rel: "canonical", href: "https://peaceofminebaby.com/recall-search" }],
  }),
});

function PublicRecallSearchPage() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [hit, setHit] = useState<RecallHit | null>(null);
  // A recall source could not be reached, so "nothing found" proves nothing.
  const [checkFailed, setCheckFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { scan } = Route.useSearch();
  const [scanOpen, setScanOpen] = useState(false);
  const [identifying, setIdentifying] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (scan) setScanOpen(true);
  }, [scan]);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setSignedIn(true);
    });
  }, []);

  /**
   * "Registry & Hand-Me-Down Check": scan a barcode in a store or at a secondhand
   * sale, name the product from the barcode databases, and run the same
   * recall check as a typed search. Nothing is saved to the account.
   */
  async function checkScanned(code: string) {
    setIdentifying(true);
    try {
      const found = await lookupBarcode(code);
      const name = [found?.brands?.split(",")[0]?.trim(), found?.product_name || found?.generic_name]
        .filter(Boolean)
        .join(" ")
        .trim();
      if (!name) {
        toast.error("We couldn't identify that barcode. Type the brand and product name instead.");
        inputRef.current?.focus();
        return;
      }
      setQuery(name.slice(0, 120));
      await runCheck(name.slice(0, 120));
    } finally {
      setIdentifying(false);
    }
  }

  async function runCheck(override?: string) {
    const q = (override ?? query).trim();
    if (!q) return;
    setLoading(true);
    setSearched(true);
    setCheckFailed(false);
    try {
      const result = await checkRecallsWithStatus(q);
      setHit(result.hit);
      setCheckFailed(!result.hit && result.incomplete);
    } catch {
      setHit(null);
      setCheckFailed(true);
    } finally {
      setLoading(false);
    }
  }

  function clear() {
    setQuery("");
    setSearched(false);
    setHit(null);
    setCheckFailed(false);
    inputRef.current?.focus();
  }

  return (
    <div className={`flex min-h-screen flex-col bg-background ${signedIn ? "pb-24" : ""}`}>
      <Header />

      <main className="flex-1 px-5 py-8 sm:px-6">
        <div className="mx-auto max-w-md">
          <Link
            to={signedIn ? "/home" : "/"}
            className="mb-5 inline-flex min-h-11 items-center gap-1.5 font-body text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Home
          </Link>
          <p className="font-body text-xs font-semibold uppercase tracking-[0.2em] text-accent">
            {signedIn ? "Free for every family" : <>Free &amp; public — no account needed</>}
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            {signedIn ? <>Registry &amp; Hand-Me-Down Check</> : "Recall Search"}
          </h1>
          <p className="mt-2 font-body text-sm text-muted-foreground">
            {signedIn
              ? "Buying new, adding to a registry, or accepting a hand-me-down? Search by name or scan the barcode to check official recall data first. Nothing is saved to your products."
              : "Search a baby or kids product name to check it against CPSC, FDA, and other official recall databases. Handy for new gear, registry picks, and hand-me-downs — no sign-up, no child profile required."}
          </p>

          <div className="mt-6 flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void runCheck();
                  }
                }}
                placeholder="e.g. Fisher-Price Rock 'n Play"
                className="h-12 rounded-2xl bg-card pl-9 pr-9 font-body text-base"
                maxLength={120}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={clear}
                  className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button
              type="button"
              onClick={() => void runCheck()}
              disabled={loading || !query.trim()}
              className="h-12 rounded-2xl px-5 font-body text-sm"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Check"}
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={() => setScanOpen(true)}
            disabled={identifying || loading}
            className="mt-3 h-11 w-full rounded-2xl font-body text-sm"
          >
            {identifying ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Identifying product…
              </>
            ) : (
              <>
                <ScanLine className="mr-2 h-4 w-4" /> Scan a barcode
              </>
            )}
          </Button>

          {loading && (
            <div className="mt-4 flex items-center gap-2 font-body text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Checking official recall databases…
            </div>
          )}

          {searched && !loading && checkFailed && (
            <div role="alert" className="mt-4 flex items-start gap-3 rounded-3xl border border-amber-500/40 bg-amber-500/10 p-4">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-800 dark:text-amber-400" />
              <div className="min-w-0">
                <p className="font-body text-sm font-semibold text-foreground">We couldn't finish this check</p>
                <p className="mt-1 font-body text-xs leading-relaxed text-muted-foreground">
                  An official recall database didn't respond, so we can't tell you whether "{query}" has
                  been recalled. Try again, or search directly at{" "}
                  <a
                    href="https://cpsc.gov/Recalls"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-foreground underline underline-offset-2"
                  >
                    cpsc.gov/Recalls
                  </a>
                  .
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void runCheck()}
                  className="mt-3 min-h-11 rounded-full font-body text-xs"
                >
                  Try again
                </Button>
              </div>
            </div>
          )}

          {searched && !loading && !hit && !checkFailed && (
            <div className="mt-4 flex items-start gap-3 rounded-3xl border border-primary/20 bg-primary/5 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div>
                <p className="font-body text-sm font-semibold text-foreground">No official recalls found</p>
                <p className="mt-1 font-body text-xs leading-relaxed text-muted-foreground">
                  No matching recalls for "{query}" in the databases we check. This isn't a guarantee the
                  exact model is unaffected — always verify with the manufacturer or search directly at{" "}
                  <a
                    href="https://cpsc.gov/Recalls"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-foreground underline underline-offset-2"
                  >
                    cpsc.gov/Recalls
                  </a>
                  .
                </p>
              </div>
            </div>
          )}

          {searched && !loading && hit && (
            <div className="mt-4 rounded-3xl border border-destructive/30 bg-destructive/10 p-4">
              <div className="flex items-center gap-2 font-body text-sm font-semibold text-destructive">
                <AlertTriangle className="h-4 w-4" /> Potential Recall Match
              </div>
              <RecallDateNotice recallDate={hit.recallDate} />
              <p className="mt-3 font-body text-sm font-semibold text-foreground">{hit.title}</p>
              <p className="mt-1 font-body text-xs leading-relaxed text-destructive">{hit.reason}</p>
              <a
                href={recallVerificationUrl(hit)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 font-body text-xs font-semibold text-destructive underline underline-offset-2"
              >
                View official recall notice <ExternalLink className="h-3 w-3" />
              </a>
              <p className="mt-2 font-body text-[0.6875rem] text-muted-foreground">Source: {recallSourceLabel(hit)}</p>
            </div>
          )}

          <p className="mt-6 font-body text-[0.6875rem] leading-relaxed text-muted-foreground">
            This tool checks product names against official CPSC and FDA recall data plus a small
            manually-curated list — it's a starting point, not a certified affected-unit lookup.
            Results are only as current as the last sync and can miss recalls issued very recently
            or announced only through other channels. Always verify with the manufacturer or the
            official government source before relying on the result.
          </p>

          {searched && !loading && !checkFailed && !signedIn && (
            <div className="mt-6 rounded-3xl border border-primary/20 bg-primary/5 p-5">
              <p className="font-body text-sm font-semibold text-foreground">
                Your search is complete.
              </p>
              <p className="mt-1 font-body text-xs text-muted-foreground">
                Create a free account to:
              </p>
              <ul className="mt-3 space-y-1.5">
                {[
                  "Save your products",
                  "Get notified about future recalls",
                  "Track replacement dates",
                  "Receive age-appropriate safety reminders",
                ].map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 font-body text-xs text-foreground"
                  >
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    {item}
                  </li>
                ))}
              </ul>
              <Link
                to="/auth"
                className="mt-4 inline-flex items-center justify-center rounded-full bg-primary px-5 py-2.5 font-body text-xs font-semibold text-primary-foreground"
              >
                Create a free account
              </Link>
            </div>
          )}
        </div>
      </main>

      {signedIn ? <BottomNav /> : <Footer />}

      <BarcodeScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onDetected={(code) => void checkScanned(code)}
      />
    </div>
  );
}
