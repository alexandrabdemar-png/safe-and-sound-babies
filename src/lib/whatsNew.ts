// "What's New" home-screen banner content and dismissal-key logic. Split
// out of home.tsx so the version-scoping behavior is unit-testable: the
// dismissal is keyed by version, not a fixed key, so shipping a new entry
// (which becomes WHATS_NEW[0], and therefore the new LATEST_VERSION)
// naturally makes the banner reappear even for someone who dismissed the
// previous version — no separate "content changed" tracking needed.

export type WhatsNewEntry = {
  version: string;
  date: string;
  updates: string[];
};

// Only list things a parent can open today. When a feature is renamed or
// removed, edit or delete its line here too: this card shows to every new
// family until they dismiss it.
export const WHATS_NEW: WhatsNewEntry[] = [
  {
    version: "v1.5",
    date: "December 2026",
    updates: [
      "Registry & Hand-Me-Down Check: tap + to scan or search any baby item for recalls before you buy, register, or reuse it",
      "Recall Radar: see this week's baby product recalls right on Home",
      "Food Log: packaged foods you log are checked for recalls",
    ],
  },
];

export const LATEST_VERSION = WHATS_NEW[0].version;

/** The localStorage key a given version's dismissal is stored under. */
export function whatsNewDismissalKey(version: string): string {
  return `safesound.whatsNew.${version}`;
}
