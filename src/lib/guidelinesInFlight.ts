import { useSyncExternalStore } from "react";
import { lookupAndSaveGuidelines } from "@/lib/guidelines.functions";
import { isProRequiredSkip } from "@/lib/guidelineStatus";

// Which products have a guideline lookup running right now, so screens show
// "Fetching guidelines…" only for a real request and refresh when it ends.
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
let snapshot = { ids: new Set<string>(), settled: 0 };

function emit(settledOne: boolean) {
  snapshot = { ids: new Set(inFlight), settled: snapshot.settled + (settledOne ? 1 : 0) };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export type GuidelineRequestResult = "saved" | "pro_required";

export async function requestGuidelines(productId: string): Promise<GuidelineRequestResult> {
  inFlight.add(productId);
  emit(false);
  try {
    const result = await lookupAndSaveGuidelines({ data: { productId } });
    return isProRequiredSkip(result) ? "pro_required" : "saved";
  } finally {
    inFlight.delete(productId);
    emit(true);
  }
}

/** `ids` = products being looked up; `settled` increments each time one ends. */
export function useGuidelinesInFlight() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}
