// Marks requests that run in the background of an already-loaded page (e.g.
// search-as-you-type). PageReliability's fetch wrapper replaces the whole
// screen with "This page took too long to load" when a plain GET stalls —
// right for the page's own data, wrong for a typeahead: a slow product search
// must show inline, never wipe out the form the user is filling in.
//
// Tagged by AbortSignal (not a header) so third-party requests such as
// UPCitemdb don't trigger a CORS preflight.
const backgroundSignals = new WeakSet<AbortSignal>();

export function markBackgroundRequest(signal: AbortSignal): AbortSignal {
  backgroundSignals.add(signal);
  return signal;
}

export function isBackgroundRequest(signal: AbortSignal | null | undefined): boolean {
  return !!signal && backgroundSignals.has(signal);
}

/** Attribute that exempts an inline spinner from PageReliability's stuck-page watchdog. */
export const INLINE_SPINNER_ATTR = "data-inline-spinner";
