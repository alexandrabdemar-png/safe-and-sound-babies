/**
 * Admin-only view of the twice-daily recall system check.
 *
 * The check itself runs in the database on a schedule (and on demand from
 * here). This screen only reads its results; the table is readable by admins
 * alone and nobody can write to it from the browser.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronLeft, Loader2, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { amICatalogAdmin } from "@/lib/catalogModeration.functions";

export const Route = createFileRoute("/_authenticated/profile_/recall-health")({
  head: () => ({
    meta: [
      { title: "Recall system check — Peace of Mine" },
      { name: "description", content: "Twice-daily check that recall scans and alerts are working." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RecallHealthPage,
});

type Status = "pass" | "warn" | "fail";
type CheckItem = { key: string; label: string; status: Status; detail: string };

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

  const runsQuery = useQuery({
    queryKey: ["recall-health-checks"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recall_health_checks")
        .select("id, checked_at, status, trigger, checks")
        .order("checked_at", { ascending: false })
        .limit(14);
      if (error) throw new Error(error.message);
      return data ?? [];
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

  const runs = runsQuery.data ?? [];

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-border/60 bg-background/95 px-4 py-3 backdrop-blur">
        <Button variant="ghost" size="icon" className="rounded-full" asChild aria-label="Back to profile">
          <Link to="/profile">
            <ChevronLeft className="h-5 w-5" />
          </Link>
        </Button>
        <h1 className="font-display text-lg">Recall system check</h1>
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
                Runs every day at 8am and 8pm Eastern. It checks that recalls are being collected and that alerts
                reach families.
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
                Run now
              </Button>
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
                No checks have run yet. Tap "Run now" to run the first one.
              </p>
            ) : (
              <ul className="space-y-4">
                {runs.map((run, index) => {
                  const status: Status = run.status === "pass" || run.status === "warn" ? run.status : "fail";
                  return (
                    <li key={run.id} className="rounded-3xl border border-border/60 bg-card p-5">
                      <div className="flex items-center gap-3">
                        <StatusIcon status={status} />
                        <div className="min-w-0">
                          <p className="font-body text-sm font-medium">{OVERALL[status]}</p>
                          <p className="font-body text-xs text-muted-foreground">
                            {new Date(run.checked_at).toLocaleString(undefined, {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                            {run.trigger === "manual"
                              ? " · run by hand"
                              : run.trigger === "independent_audit"
                                ? " · checked against CPSC/FDA"
                                : run.trigger === "scanner_check"
                                  ? " · barcode scanner"
                                  : run.trigger === "reminders_check"
                                    ? " · guidelines, reminders & push"
                                    : " · scheduled"}
                            {index === 0 ? " · latest" : ""}
                          </p>
                        </div>
                      </div>
                      <ul className="mt-4 space-y-3">
                        {parseChecks(run.checks).map((check) => (
                          <li key={check.key} className="flex gap-3">
                            <StatusIcon status={check.status} />
                            <div className="min-w-0">
                              <p className="font-body text-sm">{check.label}</p>
                              <p className="font-body text-xs text-muted-foreground">{check.detail}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </main>
    </div>
  );
}
