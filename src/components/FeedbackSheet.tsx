// In-app "Send feedback" sheet. Opened from Profile and Help & Support.
//
// Follows the pattern of well-run consumer apps' "Report a problem" flows:
// pick what it's about → describe it → optionally attach screenshots →
// device/app details included automatically (with a visible opt-out) →
// lands in the support inbox with Reply-To set to the parent.
import { useEffect, useRef, useState } from "react";
import {
  Bug,
  Camera,
  Check,
  ChevronDown,
  Lightbulb,
  Loader2,
  MessageCircle,
  ShieldAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { APP_VERSION, SUPPORT_EMAIL } from "@/lib/constants";
import { extractFunctionsErrorMessage } from "@/lib/functionsError";
import { isNativeApp } from "@/lib/isNativeApp";
import { hapticLight, hapticSuccess } from "@/lib/haptic";
import {
  FEEDBACK_CATEGORIES,
  MAX_FEEDBACK_MESSAGE,
  MAX_FEEDBACK_SCREENSHOTS,
  collectFeedbackContext,
  compressScreenshot,
  describeScreen,
  type FeedbackCategoryId,
} from "@/lib/feedback";

const ICONS: Record<FeedbackCategoryId, typeof Bug> = {
  bug: Bug,
  safety_data: ShieldAlert,
  idea: Lightbulb,
  other: MessageCircle,
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultCategory?: FeedbackCategoryId;
  /** "Pro" / "Free" if the caller already knows it — saves a lookup. */
  plan?: string;
};

export function FeedbackSheet({ open, onOpenChange, defaultCategory, plan }: Props) {
  const [category, setCategory] = useState<FeedbackCategoryId | null>(defaultCategory ?? null);
  const [message, setMessage] = useState("");
  const [shots, setShots] = useState<string[]>([]);
  const [addingShot, setAddingShot] = useState(false);
  const [includeDetails, setIncludeDetails] = useState(true);
  const [showDetails, setShowDetails] = useState(false);
  const [okToContact, setOkToContact] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  // Screen the sheet was opened from, captured at open time.
  const [screen, setScreen] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    setScreen(describeScreen(window.location.pathname));
    if (defaultCategory && !message) setCategory(defaultCategory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultCategory]);

  const selected = FEEDBACK_CATEGORIES.find((c) => c.id === category) ?? null;
  const context = open ? collectFeedbackContext(isNativeApp(), { screen, plan }) : null;
  const canSend = !!category && message.trim().length > 0 && !submitting && !addingShot;

  function reset() {
    setCategory(defaultCategory ?? null);
    setMessage("");
    setShots([]);
    setShowDetails(false);
    setDone(false);
  }

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
    // Keep an unsent draft if the sheet is swiped away by accident; clear
    // only after a successful send.
    if (!next && done) setTimeout(reset, 300);
  }

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_FEEDBACK_SCREENSHOTS - shots.length;
    const picked = Array.from(files).slice(0, room);
    if (files.length > room)
      toast.info(`You can attach up to ${MAX_FEEDBACK_SCREENSHOTS} screenshots`);
    setAddingShot(true);
    try {
      const encoded: string[] = [];
      for (const f of picked) encoded.push(await compressScreenshot(f));
      setShots((s) => [...s, ...encoded].slice(0, MAX_FEEDBACK_SCREENSHOTS));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add that image");
    } finally {
      setAddingShot(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSend || !category) return;
    setSubmitting(true);
    try {
      const { error } = await supabase.functions.invoke("submit-feedback", {
        body: {
          category,
          message: message.trim(),
          appVersion: APP_VERSION,
          okToContact,
          context: includeDetails ? context : {},
          screenshots: shots.map((dataUrl) => ({ dataUrl })),
        },
      });
      if (error) throw error;
      hapticSuccess();
      setDone(true);
    } catch (err) {
      toast.error(
        await extractFunctionsErrorMessage(err, "Couldn't send your feedback — please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[92vh] overflow-y-auto rounded-t-3xl border-border/60 pb-[max(env(safe-area-inset-bottom),1.25rem)]"
      >
        <div className="mx-auto max-w-md">
          {done ? (
            <div className="py-8 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Check className="h-7 w-7" />
              </div>
              <SheetTitle className="font-display text-2xl font-semibold">
                Thank you — it's on its way
              </SheetTitle>
              <SheetDescription className="mt-2 font-body text-sm text-muted-foreground">
                We read every message, and yours helps make Peace of Mine better for every family.
                {" "}Questions? Contact us at{" "}
                <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary underline underline-offset-2">
                  {SUPPORT_EMAIL}
                </a>.
              </SheetDescription>
              <Button className="mt-6 w-full rounded-full" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <SheetHeader className="text-left">
                <SheetTitle className="font-display text-2xl font-semibold tracking-tight">
                  Send us feedback
                </SheetTitle>
                <SheetDescription className="font-body text-sm text-muted-foreground">
                  It goes straight to our small team — we read every message.
                  {" "}You can also email us at{" "}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary underline underline-offset-2">
                    {SUPPORT_EMAIL}
                  </a>.
                </SheetDescription>
              </SheetHeader>

              {/* 1. What's it about */}
              <fieldset>
                <legend className="mb-2 font-body text-xs font-medium text-muted-foreground">
                  What's this about?
                </legend>
                <div role="radiogroup" className="grid grid-cols-2 gap-2">
                  {FEEDBACK_CATEGORIES.map((c) => {
                    const Icon = ICONS[c.id];
                    const active = category === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          hapticLight();
                          setCategory(c.id);
                        }}
                        className={`flex flex-col items-start gap-2 rounded-2xl border p-3 text-left transition-colors ${
                          active
                            ? "border-primary bg-primary/8 ring-1 ring-primary/40"
                            : "border-border/70 bg-card hover:border-primary/40"
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 ${active ? "text-primary" : "text-muted-foreground"}`}
                        />
                        <span className="font-body text-[0.8125rem] font-medium leading-snug text-foreground">
                          {c.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {selected && (
                <>
                  {/* 2. Describe it */}
                  <div>
                    <label
                      htmlFor="feedback-message"
                      className="mb-1.5 block font-body text-xs font-medium text-muted-foreground"
                    >
                      {selected.prompt}
                    </label>
                    <textarea
                      id="feedback-message"
                      value={message}
                      onChange={(e) => setMessage(e.target.value.slice(0, MAX_FEEDBACK_MESSAGE))}
                      placeholder={selected.placeholder}
                      rows={5}
                      className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2.5 font-body text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/40 sm:text-sm"
                    />
                    {message.length > MAX_FEEDBACK_MESSAGE * 0.8 && (
                      <p className="mt-1 text-right font-body text-[0.6875rem] text-muted-foreground">
                        {message.length}/{MAX_FEEDBACK_MESSAGE}
                      </p>
                    )}
                  </div>

                  {/* 3. Screenshots */}
                  <div>
                    <p className="mb-1.5 font-body text-xs font-medium text-muted-foreground">
                      Screenshots <span className="font-normal">(optional)</span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {shots.map((src, i) => (
                        <div
                          key={i}
                          className="relative h-20 w-20 overflow-hidden rounded-xl border border-border/70"
                        >
                          <img
                            src={src}
                            alt={`Screenshot ${i + 1}`}
                            className="h-full w-full object-cover"
                          />
                          <button
                            type="button"
                            aria-label={`Remove screenshot ${i + 1}`}
                            onClick={() => setShots((s) => s.filter((_, j) => j !== i))}
                            className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      {shots.length < MAX_FEEDBACK_SCREENSHOTS && (
                        <button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          disabled={addingShot}
                          className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-primary"
                        >
                          {addingShot ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : (
                            <Camera className="h-5 w-5" />
                          )}
                          <span className="font-body text-[0.6875rem]">Add</span>
                        </button>
                      )}
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => void handleFiles(e.target.files)}
                      />
                    </div>
                    {category === "bug" && shots.length === 0 && (
                      <p className="mt-1.5 font-body text-[0.6875rem] leading-relaxed text-muted-foreground">
                        Tip: a screenshot of the problem helps us fix it much faster.
                      </p>
                    )}
                  </div>

                  {/* 4. Device details + contact */}
                  <div className="space-y-3 rounded-2xl border border-border/60 bg-muted/30 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-body text-sm font-medium">
                          Include device & app details
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowDetails((s) => !s)}
                          className="mt-0.5 inline-flex items-center gap-0.5 font-body text-[0.6875rem] text-primary"
                        >
                          What's included
                          <ChevronDown
                            className={`h-3 w-3 transition-transform ${showDetails ? "rotate-180" : ""}`}
                          />
                        </button>
                      </div>
                      <Switch
                        checked={includeDetails}
                        onCheckedChange={setIncludeDetails}
                        aria-label="Include device and app details"
                      />
                    </div>
                    {showDetails && context && (
                      <dl className="space-y-0.5 rounded-xl bg-background/70 p-2.5 font-body text-[0.6875rem] text-muted-foreground">
                        <Row k="App version" v={APP_VERSION} />
                        <Row k="Device" v={context.platform} />
                        {context.screen && <Row k="Screen" v={context.screen} />}
                        <Row k="Display" v={context.display} />
                        <Row
                          k="Language / time zone"
                          v={`${context.language} · ${context.timeZone}`}
                        />
                        <p className="pt-1">No baby details, products, or photos are included.</p>
                      </dl>
                    )}
                    <div className="flex items-start justify-between gap-3 border-t border-border/50 pt-3">
                      <div>
                        <p className="font-body text-sm font-medium">You can email me about this</p>
                      </div>
                      <Switch
                        checked={okToContact}
                        onCheckedChange={setOkToContact}
                        aria-label="OK to email me about this"
                      />
                    </div>
                  </div>
                </>
              )}

              <Button type="submit" disabled={!canSend} className="w-full rounded-full">
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send feedback"}
              </Button>
            </form>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2">
      <dt className="shrink-0 font-medium text-foreground/70">{k}:</dt>
      <dd className="break-all">{v}</dd>
    </div>
  );
}
