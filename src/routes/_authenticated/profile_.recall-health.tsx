/**
 * Admin-only log of every test and system check that has run: the scheduled
 * ones, the ones started here, and full feature tests of the app.
 *
 * This screen only reads the results; the table is readable by admins
 * alone and nobody can write to it from the browser.
 */
import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronLeft, Loader2, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { amICatalogAdmin } from "@/lib/catalogModeration.functions";

export const Route = createFileRoute("/_authenticated/profile_/recall-health")({
  head: () => ({
    meta: [
      { title: "Test log — Peace of Mine" },
      { name: "description", content: "Every test and system check that has run." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RecallHealthPage,
});

type Status = "pass" | "warn" | "fail";
type CheckItem = { key: string; label: string; status: Status; detail: string };

const PAGE_SIZE = 20;

const KINDS: Record<string, string> = {
  schedule: "Recall system check",
  manual: "Recall system check · run by hand",
  independent_audit: "Recalls compared with official sources",
  scanner_check: "Barcode scanner",
  reminders_check: "Guidelines, reminders and push",
  feature_test: "Full feature test",
  product_finder: "New product search",
};

const FILTERS = [
  { key: "all", label: "All tests", triggers: null },
  { key: "features", label: "Feature tests", triggers: ["feature_test"] },
  { key: "recalls", label: "Recall checks", triggers: ["schedule", "manual", "independent_audit"] },
  { key: "scanner", label: "Barcode scanner", triggers: ["scanner_check"] },
  { key: "reminders", label: "Reminders and push", triggers: ["reminders_check"] },
  { key: "products", label: "New products", triggers: ["product_finder"] },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

const OVERALL: Record<Status, string> = {
  pass: "Everything passed",
  warn: "Passed with a warning",
  fail: "Needs attention",
};

function parseChecks(value: unknown): CheckItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const c = raw as Partial<CheckItem> | null;
    if (!c || typeof c.label !== "string" || typeof c.detail !== "string") return [];
    const status: Status = c.status === "pass" || c.status === "warn" ? c.status : "fail";
    return [{ key: String(c.key ?? c.label), label: c.label, status, detail: c.detail }];
  });
}

function StatusIcon({ status }: { status: Status }) {
  if (status === "pass") return <CheckCircle2 className="h-5 w-5 shrink-0 text-status-good" aria-label="Passed" />;
  if (status === "warn") return <AlertTriangle className="h-5 w-5 shrink-0 text-status-warn" aria-label="Warning" />;
  return <XCircle className="h-5 w-5 shrink-0 text-destructive" aria-label="Failed" />;
}

function RecallHealthPage() {
  const queryClient = useQueryClient();
  const checkAdmin = useServerFn(amICatalogAdmin);
  const adminQuery = useQuery({ queryKey: ["catalog-admin"], queryFn: () => checkAdmin() });
  const isAdmin = adminQuery.data?.isAdmin === true;

  const [filter, setFilter] = useState<FilterKey>("all");
  const [shown, setShown] = useState(PAGE_SIZE);
  const triggers = FILTERS.find((f) => f.key === filter)?.triggers ?? null;

  const runsQuery = useQuery({
    queryKey: ["recall-health-checks", filter, shown],
    placeholderData: keepPreviousData,
    enabled: isAdmin,
    queryFn: async () => {
      let query = supabase
        .from("recall_health_checks")
        .select("id, checked_at, status, trigger, checks", { count: "exact" })
        .order("checked_at", { ascending: false })
        .order("id")
        .limit(shown);
      if (triggers) query = query.in("trigger", [...triggers]);
      const { data, count, error } = await query;
      if (error) throw new Error(error.message);
      return { rows: data ?? [], total: count ?? 0 };
    },
  });

  const runNow = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("run_recall_health_check_now");
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Check finished");
      void queryClient.invalidateQueries({ queryKey: ["recall-health-checks"] });
    },
    onError: () => toast.error("Couldn't run the check. Please try again."),
  });

  const runs = runsQuery.data?.rows ?? [];
  const total = runsQuery.data?.total ?? 0;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-border/60 bg-background/95 px-4 py-3 backdrop-blur">
        <Button variant="ghost" size="icon" className="rounded-full" asChild aria-label="Back to profile">
          <Link to="/profile">
            <ChevronLeft className="h-5 w-5" />
          </Link>
        </Button>
        <h1 className="font-display text-lg">Test log</h1>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-5">
        {adminQuery.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking access…
          </div>
        ) : !isAdmin ? (
          <p className="font-body text-sm text-muted-foreground">This page is only available to admins.</p>
        ) : (
          <>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <p className="min-w-0 font-body text-sm text-muted-foreground">
                Every test that has run, newest first. Recalls, the barcode scanner and reminders are checked every
                morning and evening.
              </p>
              <Button
                variant="outline"
                className="shrink-0 rounded-full"
                onClick={() => runNow.mutate()}
                disabled={runNow.isPending}
              >
                {runNow.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                Run recall check
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 font-body text-sm">
                Show
                <select
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value as FilterKey);
                    setShown(PAGE_SIZE);
                  }}
                  className="min-h-11 rounded-full border border-border bg-card px-4"
                >
                  {FILTERS.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              {runsQuery.data && (
                <p className="font-body text-xs text-muted-foreground" role="status">
                  {total} {total === 1 ? "test" : "tests"} logged
                </p>
              )}
            </div>

            {runsQuery.isLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading results…
              </div>
            ) : runsQuery.isError ? (
              <div className="rounded-3xl border border-border/60 bg-card p-5">
                <p className="font-body text-sm">Couldn't load the results.</p>
                <Button variant="outline" className="mt-3 rounded-full" onClick={() => runsQuery.refetch()}>
                  Try again
                </Button>
              </div>
            ) : runs.length === 0 ? (
              <p className="rounded-3xl border border-border/60 bg-card p-5 font-body text-sm text-muted-foreground">
                No tests of this kind have run yet.
              </p>
            ) : (
              <ul className="space-y-4">
                {runs.map((run) => {
                  const status: Status = run.status === "pass" || run.status === "warn" ? run.status : "fail";
                  return (
                    <li key={run.id} className="rounded-3xl border border-border/60 bg-card p-5">
                      <div className="flex items-center gap-3">
                        <StatusIcon status={status} />
                        <div className="min-w-0">
                          <p className="font-body text-sm font-medium">{KINDS[run.trigger] ?? "System check"}</p>
                          <p className="font-body text-xs text-muted-foreground">
                            {new Date(run.checked_at).toLocaleString(undefined, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                            {` · ${OVERALL[status]}`}
                          </p>
                        </div>
                      </div>
                      <ul className="mt-4 space-y-3">
                        {parseChecks(run.checks).map((check) => (
                          <li key={check.key} className="flex gap-3">
                            <StatusIcon status={check.status} />
                            <div className="min-w-0">
                              <p className="font-body text-sm">{check.label}</p>
                              <p className="break-words font-body text-xs text-muted-foreground">{check.detail}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            )}
            {runs.length < total && (
              <Button
                variant="outline"
                className="w-full rounded-full"
                onClick={() => setShown((n) => n + PAGE_SIZE)}
                disabled={runsQuery.isFetching}
              >
                Show older tests
              </Button>
            )}
          </>
        )}
      </main>
    </div>
  );
}
