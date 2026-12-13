/**
 * What a product shows in place of safety guidelines it does not have.
 * "Fetching" is only ever returned while a lookup is genuinely running for
 * a Pro family — Free accounts get a calm baseline line instead, because
 * the server skips AI guidelines for them (reason: "pro_required").
 */
export type GuidelineCaption =
  | { kind: "fetching"; text: string }
  | { kind: "upgrade"; text: string }
  | { kind: "baseline"; text: string };

export const GUIDELINES_PRO_FEATURE = "AI safety guidance";
export const GUIDELINES_PRO_DESCRIPTION =
  "AI safety and replacement guidelines for each product are included in Pro. Recall monitoring stays on for every product on the free plan.";

export function isProRequiredSkip(result: unknown): boolean {
  if (!result || typeof result !== "object") return false;
  const r = result as { skipped?: unknown; reason?: unknown };
  return r.skipped === true && r.reason === "pro_required";
}

export function guidelineCaption(input: {
  inFlight: boolean;
  isPro: boolean;
  subscriptionLoading: boolean;
  /** Brand or barcode on file — enough identity to match recalls. */
  recallReady: boolean;
}): GuidelineCaption {
  const { inFlight, isPro, subscriptionLoading, recallReady } = input;
  if (inFlight && isPro) return { kind: "fetching", text: "Fetching guidelines…" };
  const base = recallReady
    ? "Recall monitoring active"
    : "Add a brand or barcode for recall checks";
  if (isPro || subscriptionLoading) return { kind: "baseline", text: base };
  return { kind: "upgrade", text: `${base} · Upgrade to Pro for AI safety guidelines` };
}
