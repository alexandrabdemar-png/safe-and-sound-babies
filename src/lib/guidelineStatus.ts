/**
 * What a product shows in place of a replacement date it does not have.
 * "Fetching" is only ever returned while a lookup is genuinely running.
 * Guidelines are free for everyone, so there is no upgrade caption.
 */
export type GuidelineCaption = { kind: "fetching" | "baseline"; text: string };

export function guidelineCaption(input: {
  inFlight: boolean;
  /** Brand or barcode on file — enough identity to match recalls. */
  recallReady: boolean;
}): GuidelineCaption {
  if (input.inFlight) return { kind: "fetching", text: "Fetching guidelines…" };
  return {
    kind: "baseline",
    text: input.recallReady ? "Recall monitoring active" : "Add a brand or barcode for recall checks",
  };
}
