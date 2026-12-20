import { PRODUCT_TOPICS } from "@/lib/personalizedTip";

// The one next step Home's daily tip offers beside "Mark done", so a tip
// leads somewhere in the app instead of being read and forgotten.
//
// Order matters: a recall tip goes to Recall Radar; a tip about gear the
// family owns opens that product; then babyproofing, feeding and
// emergency tips open their screens; a gear tip for something they
// haven't added offers the scanner. Anything else gets no extra button.

export type TipAction =
  | { label: string; to: "/products/$id"; params: { id: string } }
  | {
      label: string;
      to: "/recall-radar" | "/checklists" | "/first-foods" | "/emergency-info" | "/products/scan";
    };

export type ActionProduct = {
  id: string;
  category: string | null;
  created_at?: string | null;
};

const BABYPROOFING =
  /outlet|anchor|dresser|tip-over|furniture|\bgates?\b|stair|window|blind cord|cords?\b|cabinet|button batter|magnet|toilet lid|back burners|tablecloth|water heater/i;
const FEEDING =
  /\bfoods?\b|solids|allergen|honey|grapes|whole nuts|peanut|rice cereal|raw sprouts|high chair|sitting upright at the table/i;
const EMERGENCY = /first aid|\bCPR\b|poison|emergency|911/i;

export function tipAction(
  tip: { id: string; text: string },
  products: ActionProduct[],
): TipAction | null {
  if (tip.id.startsWith("recall-")) {
    return { label: "Open Recall Radar", to: "/recall-radar" };
  }

  // Gear the tip is about, if it names any (car seat, crib…).
  const topic = PRODUCT_TOPICS.find((t) => t.tips.test(tip.text));
  if (topic) {
    const owned = [...products]
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
      .find((p) => !!p.category && topic.category.test(p.category));
    if (owned) {
      const noun = topic.because.replace(/^added (an? )?/, "");
      return { label: `Check my ${noun}`, to: "/products/$id", params: { id: owned.id } };
    }
  }

  if (EMERGENCY.test(tip.text)) return { label: "Update emergency info", to: "/emergency-info" };
  if (BABYPROOFING.test(tip.text))
    return { label: "Open babyproofing checklist", to: "/checklists" };
  if (FEEDING.test(tip.text)) return { label: "Open First Foods", to: "/first-foods" };
  if (topic) return { label: "Scan yours for recalls", to: "/products/scan" };
  return null;
}
