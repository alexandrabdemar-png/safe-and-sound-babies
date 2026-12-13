import { useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Flag, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { APP_VERSION } from "@/lib/constants";
import { isNativeApp } from "@/lib/isNativeApp";
import { extractFunctionsErrorMessage } from "@/lib/functionsError";

/**
 * In-context "Report an issue" — the pattern top apps use (Google Maps'
 * "Suggest an edit", Instagram's "Report a problem"): the button lives next
 * to the thing that's wrong, offers a few one-tap reasons, and attaches the
 * context automatically (screen, product, app version, device), so the
 * parent writes one line instead of explaining where they were.
 *
 * Server labels must stay in sync with supabase/functions/_shared/feedback.ts.
 */
type ServerType = "Bug report" | "Feature request" | "General feedback";

export type ReportReason = { label: string; type: ServerType };

const DEFAULT_REASONS: ReportReason[] = [
  { label: "Something isn't working", type: "Bug report" },
  { label: "Wrong or missing information", type: "Bug report" },
  { label: "Idea or request", type: "Feature request" },
  { label: "Something else", type: "General feedback" },
];

export function ReportIssueSheet({
  open,
  onOpenChange,
  title = "Report an issue",
  context,
  reasons = DEFAULT_REASONS,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  /** What the report is about, e.g. `Product: Jarmelo Dot Paint Markers (id …)`. */
  context?: string;
  reasons?: ReportReason[];
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [reason, setReason] = useState<ReportReason>(reasons[0]!);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim()) return;
    setSending(true);
    try {
      const ctx = [
        `Reason: ${reason.label}`,
        context,
        `Screen: ${pathname}`,
        `App: ${isNativeApp() ? "iPhone app" : "web"} ${APP_VERSION}`,
        typeof navigator !== "undefined" ? `Device: ${navigator.userAgent.slice(0, 200)}` : null,
      ]
        .filter(Boolean)
        .join("\n");
      const { error } = await supabase.functions.invoke("submit-feedback", {
        body: { type: reason.type, message: message.trim(), appVersion: APP_VERSION, context: ctx },
      });
      if (error) throw error;
      toast.success("Thanks — we read every report.");
      setMessage("");
      onOpenChange(false);
    } catch (err) {
      toast.error(await extractFunctionsErrorMessage(err, "Couldn't send that — please try again."));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">{title}</DialogTitle>
          <DialogDescription className="font-body text-xs">
            We'll include this screen and your app version, so you only need to say what's wrong.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={send} className="space-y-3 font-body">
          <div className="flex flex-wrap gap-2">
            {reasons.map((r) => (
              <button
                key={r.label}
                type="button"
                onClick={() => setReason(r)}
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  reason.label === r.label
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="What happened?"
            rows={4}
            maxLength={2000}
            className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/40"
          />
          <Button type="submit" disabled={sending || !message.trim()} className="w-full rounded-full">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send report"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Small text button that opens the sheet — place it next to the content it's about. */
export function ReportIssueButton({
  label = "Report an issue",
  ...sheet
}: { label?: string } & Omit<Parameters<typeof ReportIssueSheet>[0], "open" | "onOpenChange">) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 font-body text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        <Flag className="h-3.5 w-3.5" /> {label}
      </button>
      <ReportIssueSheet open={open} onOpenChange={setOpen} {...sheet} />
    </>
  );
}
