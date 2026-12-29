import { feedingGearKind } from "@/lib/feedingCategory";
import {
  ShieldCheck, Bed, Moon, Utensils, Music, Armchair, Grid3x3, Wind, DoorClosed,
  Baby, Milk, Cookie, Brush, Radio, Tent, Package, Backpack, ToyBrick,
  Bath, Layers, Circle, Pill, Footprints,
} from "lucide-react";
import { StrollerIcon } from "@/components/StrollerIcon";
import { BottleIcon } from "@/components/BottleIcon";
// Same illustrated set shown on the public marketing home page (src/routes/
// index.tsx) — used here too so a category picked while adding a product
// looks like the same category a parent saw on the home page, instead of a
// plain outline icon. Only categories with a genuine matching illustration
// get one; the rest keep their existing lucide icon below.
import illoCarSeatAsset from "@/assets/refined-hd-carseat.png.asset.json";
import illoCribAsset from "@/assets/refined-hd-crib.png.asset.json";
import illoStrollerAsset from "@/assets/refined-hd-stroller.png.asset.json";
import illoPackNPlayAsset from "@/assets/refined-hd-packnplay.png.asset.json";
import illoSwaddleAsset from "@/assets/refined-hd-swaddle.png.asset.json";
import illoPacifierAsset from "@/assets/refined-hd-pacifier.png.asset.json";
import illoFormulaAsset from "@/assets/refined-hd-formula.png.asset.json";
import illoBreastmilkAsset from "@/assets/refined-hd-breastmilk.png.asset.json";
import illoBabyFoodAsset from "@/assets/refined-hd-babyfood.png.asset.json";
import illoBouncerAsset from "@/assets/refined-hd-bouncer.png.asset.json";
import illoBlocksAsset from "@/assets/refined-hd-blocks.png.asset.json";
import illoCarrierAsset from "@/assets/refined-hd-carrier.png.asset.json";
import illoBassinetAsset from "@/assets/refined-hd-bassinet.png.asset.json";
import illoHighChairAsset from "@/assets/refined-hd-highchair.png.asset.json";
import illoSwingAsset from "@/assets/refined-hd-swing.png.asset.json";
import illoActivityCenterAsset from "@/assets/refined-hd-activitycenter.png.asset.json";
import illoBabyGateAsset from "@/assets/refined-hd-babygate.png.asset.json";
import illoMonitorAsset from "@/assets/refined-hd-monitor.png.asset.json";
import illoToothbrushAsset from "@/assets/refined-hd-toothbrush.png.asset.json";
import illoOther from "@/assets/refined-other-diaper-bag.png.asset.json";
import illoBottleAsset from "@/assets/refined-hd-bottle.png.asset.json";
import illoBathAsset from "@/assets/refined-hd-bath.png.asset.json";
import illoDiaperAsset from "@/assets/refined-hd-diaper.png.asset.json";
import illoTeetherAsset from "@/assets/refined-hd-teether.png.asset.json";
import illoVitaminsAsset from "@/assets/refined-hd-vitamins.png.asset.json";
import illoWalkerAsset from "@/assets/refined-hd-walker.png.asset.json";


const illoCarSeat = illoCarSeatAsset.url;
const illoCrib = illoCribAsset.url;
const illoStroller = illoStrollerAsset.url;
const illoPackNPlay = illoPackNPlayAsset.url;
const illoSwaddle = illoSwaddleAsset.url;
const illoPacifier = illoPacifierAsset.url;
const illoFormula = illoFormulaAsset.url;
const illoBreastmilk = illoBreastmilkAsset.url;
const illoBabyFood = illoBabyFoodAsset.url;
const illoBouncer = illoBouncerAsset.url;
const illoBlocks = illoBlocksAsset.url;
const illoCarrier = illoCarrierAsset.url;
const illoBassinet = illoBassinetAsset.url;
const illoHighChair = illoHighChairAsset.url;
const illoSwing = illoSwingAsset.url;
const illoActivityCenter = illoActivityCenterAsset.url;
const illoBabyGate = illoBabyGateAsset.url;
const illoMonitor = illoMonitorAsset.url;
const illoToothbrush = illoToothbrushAsset.url;
const illoBottle = illoBottleAsset.url;
const illoBath = illoBathAsset.url;
const illoDiaper = illoDiaperAsset.url;
const illoTeether = illoTeetherAsset.url;
const illoVitamins = illoVitaminsAsset.url;
const illoWalker = illoWalkerAsset.url;

export type CategoryKey =
  | "car_seat"
  | "crib"
  | "bassinet"
  | "stroller"
  | "carrier"
  | "high_chair"
  | "swing"
  | "bouncer"
  | "activity_center"
  | "walker"
  | "sleep_sack"
  | "baby_gate"
  | "pacifier"
  | "formula"
  | "breast_milk"
  | "baby_food"
  | "toothbrush"
  | "baby_monitor"
  | "play_yard"
  | "toys"
  | "bottle"
  | "bath"
  | "diaper"
  | "teether"
  | "vitamins"
  | "other";

// Age-appropriateness guidance per category, in months of ADJUSTED age.
// These are conservative "not-before" thresholds drawn from AAP + product-
// safety guidance (e.g. AAP: no honey/cow's milk before 12mo; solids readiness
// ~6mo; walkers/activity centers require head control; pacifier weaning
// starts ~6mo). Used by the scan flow to warn a parent when a scanned
// product isn't age-appropriate yet for the active child — the app still
// lets them save it (they may be prepping ahead), but shows a "Wait until X"
// banner so nothing gets used before the recommended start.
//   minAgeMonths: earliest recommended start
//   maxAgeMonths: outgrown / no longer safe after this age (soft ceiling)
export const CATEGORIES: {
  key: CategoryKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Same illustrated PNG shown for this category on the marketing home
   * page, when one exists. Undefined categories fall back to `icon` above. */
  illustration?: string;
  hint?: string;
  minAgeMonths?: number;
  maxAgeMonths?: number;
}[] = [
  { key: "car_seat",        label: "Car seat",        icon: ShieldCheck, illustration: illoCarSeat,   hint: "We'll track recalls and the manufacturer expiration date", minAgeMonths: 0 },
  { key: "crib",            label: "Crib",            icon: Bed,         illustration: illoCrib,      hint: "We'll remind you when to lower the mattress", minAgeMonths: 0 },
  { key: "bassinet",        label: "Bassinet",        icon: Moon,        illustration: illoBassinet, hint: "Outgrown when your baby can push up or exceeds the weight limit", minAgeMonths: 0, maxAgeMonths: 6 },
  { key: "stroller",        label: "Stroller",        icon: StrollerIcon, illustration: illoStroller, hint: "Tracked for recalls", minAgeMonths: 0 },
  { key: "carrier",         label: "Baby carrier",    icon: Backpack,    illustration: illoCarrier,   hint: "Tracked for recalls — check the hip and head-support guidance for your baby's age", minAgeMonths: 0 },
  { key: "high_chair",      label: "High chair",      icon: Utensils,    illustration: illoHighChair, hint: "Add when your baby shows readiness for solids", minAgeMonths: 6 },
  { key: "swing",           label: "Swing",           icon: Music,       illustration: illoSwing, hint: "Outgrown when your baby can sit up independently", minAgeMonths: 0, maxAgeMonths: 6 },
  { key: "bouncer",         label: "Bouncer",         icon: Armchair,    illustration: illoBouncer,   hint: "We'll flag the weight limit", minAgeMonths: 0, maxAgeMonths: 6 },
  { key: "activity_center", label: "Activity center", icon: Grid3x3,     illustration: illoActivityCenter, hint: "Best when your baby can hold their head up but isn't yet walking", minAgeMonths: 4, maxAgeMonths: 12 },
  { key: "walker",          label: "Walker",          icon: Footprints,  illustration: illoWalker, hint: "Push and sit-in walkers — tracked for recalls; push walkers suit babies who are pulling to stand", minAgeMonths: 8, maxAgeMonths: 24 },
  { key: "sleep_sack",      label: "Sleep sack",      icon: Wind,        illustration: illoSwaddle,   hint: "We'll prompt a size-up check a few months after you add it", minAgeMonths: 0 },
  { key: "baby_gate",       label: "Baby gate",       icon: DoorClosed,  illustration: illoBabyGate, hint: "Hardware-mount at the top of stairs", minAgeMonths: 6 },
  { key: "play_yard",       label: "Pack 'n Play",    icon: Tent,        illustration: illoPackNPlay, hint: "Portable play yard / travel crib", minAgeMonths: 0 },
  { key: "baby_monitor",    label: "Baby monitor",    icon: Radio,       illustration: illoMonitor, hint: "Tracked for recalls", minAgeMonths: 0 },
  { key: "pacifier",        label: "Pacifier",        icon: Baby,        illustration: illoPacifier,  hint: "We'll remind you to replace every ~2 months", minAgeMonths: 0 },
  { key: "formula",         label: "Formula",         icon: Milk,        illustration: illoFormula,   hint: "Track expiration & opened-can dates", minAgeMonths: 0 },
  { key: "breast_milk",     label: "Breast Milk",     icon: Milk,        illustration: illoBreastmilk, hint: "Storage & freshness tracking", minAgeMonths: 0 },
  { key: "baby_food",       label: "Baby Food",       icon: Cookie,      illustration: illoBabyFood,  hint: "Track expiration dates", minAgeMonths: 6 },
  { key: "toothbrush",      label: "Toothbrush",      icon: Brush,       illustration: illoToothbrush, hint: "Replace every ~3 months", minAgeMonths: 6 },
  { key: "toys",            label: "Toys",            icon: ToyBrick,    illustration: illoBlocks,    hint: "We'll flag choking-hazard recalls, especially for small parts and batteries", minAgeMonths: 0 },
  { key: "bottle",          label: "Baby bottle",     icon: BottleIcon,  illustration: illoBottle,  hint: "We'll remind you to replace nipples and check for recalls", minAgeMonths: 0 },
  { key: "bath",            label: "Bath",            icon: Bath,        illustration: illoBath,    hint: "Tubs, soaps & lotions — tracked for recalls and expiration dates", minAgeMonths: 0 },
  { key: "diaper",          label: "Diapers & wipes", icon: Layers,      illustration: illoDiaper,  hint: "Tracked for recalls — check the package weight range as your baby grows", minAgeMonths: 0 },
  { key: "teether",         label: "Teether",         icon: Circle,      illustration: illoTeether, hint: "Tracked for recalls — check regularly for wear and small parts", minAgeMonths: 3 },
  { key: "vitamins",        label: "Vitamins & supplements", icon: Pill, illustration: illoVitamins, hint: "Prenatals, baby vitamin D drops, probiotics & supplements — we'll track expiration dates and recalls", minAgeMonths: 0 },
  { key: "other",           label: "Miscellaneous",   icon: Package,     illustration: illoOther.url, hint: "Anything else you want to track" },
];

export const CATEGORY_BY_KEY: Record<CategoryKey, (typeof CATEGORIES)[number]> =
  CATEGORIES.reduce((acc, c) => { acc[c.key] = c; return acc; }, {} as Record<CategoryKey, (typeof CATEGORIES)[number]>);

export function categoryFromLabel(label: string | null | undefined): (typeof CATEGORIES)[number] | undefined {
  if (!label) return undefined;
  const lc = label.toLowerCase();
  return CATEGORIES.find((c) => c.label.toLowerCase() === lc || c.key === lc);
}

export function guessCategoryFromText(text: string): CategoryKey | "" {
  const hay = text.toLowerCase();
  if (/car ?seat/.test(hay)) return "car_seat";
  if (/bassinet/.test(hay)) return "bassinet";
  if (/crib|cot\b/.test(hay)) return "crib";
  if (/stroller|pram|buggy/.test(hay)) return "stroller";
  if (/carrier|baby wrap|baby sling|ring sling/.test(hay)) return "carrier";
  if (/high ?chair/.test(hay)) return "high_chair";
  if (/baby swing|infant swing|\bswing\b/.test(hay)) return "swing";
  if (/bouncer/.test(hay)) return "bouncer";
  if (/activity ?center|jumperoo|exersaucer/.test(hay)) return "activity_center";
  if (/\bwalkers?\b|push ?toy|sit[- ]to[- ]stand/.test(hay)) return "walker";
  if (/sleep ?sack|swaddle|wearable blanket/.test(hay)) return "sleep_sack";
  if (/baby ?gate|safety gate/.test(hay)) return "baby_gate";
  if (/pack ?n ?play|play ?yard|playard|travel crib/.test(hay)) return "play_yard";
  if (/baby monitor|video monitor/.test(hay)) return "baby_monitor";
  if (/pacifier|soother|binky|dummy/.test(hay)) return "pacifier";
  const gear = feedingGearKind(hay);
  if (gear === "bottle") return "bottle";
  if (gear !== "not_food" && /formula/.test(hay)) return "formula";
  if (gear !== "not_food" && /breast ?milk/.test(hay)) return "breast_milk";
  if (/baby food|puree|stage [1-4]/.test(hay)) return "baby_food";
  if (/toothbrush|tooth ?brush/.test(hay)) return "toothbrush";
  if (/\bvitamins?\b|\bprenatals?\b|pre-?natal|\bsupplements?\b|\bprobiotics?\b|\bmultivitamins?\b|vitamin ?d ?drops?|\bdha\b|\bgripe water\b|\bfolic acid\b|\biron drops?\b/.test(hay)) return "vitamins";
  if (/baby ?bottle|bottle ?(warmer|brush)|\bbottles?\b|sippy ?cup/.test(hay)) return "bottle";
  if (/\bbath\b|bathtub|bath ?(tub|seat|toy)|baby ?(soap|shampoo|wash|lotion)|shampoo/.test(hay)) return "bath";
  if (/\bdiapers?\b|\bwipes?\b|diaper ?(bag|pail|cream|rash)/.test(hay)) return "diaper";
  if (/teether|teething/.test(hay)) return "teether";
  if (/\btoys?\b|\bblocks?\b|\brattle\b|\bmarkers?\b|\bcrayons?\b|\bplay-?doh\b|finger ?paints?/.test(hay)) return "toys";
  return "";
}
