// "Check your model" matching for products saved with a vague name.
//
// The strict rules in recallMatch.ts need a parent's words to appear in the
// notice, so "Nestig wave crib white oak" saved with no brand missed "NESTIG
// Recalls Wave Cribs". This rule asks a different question: is the notice
// about the same company AND the same kind of product, without the saved name
// pointing to a different model? It only ever widens what gets flagged.
//
// Shared by the scheduled scan and the app (src/lib/recallCheck.ts imports
// it), so a product is judged the same way when saved and every scan after.
// Text is split and cached per notice: the scan compares every product with
// every notice under a tight CPU limit.
import { BABY_BRANDS } from "./babyBrands.ts";

/** Kinds of gear, as notices and parents word them. Food is deliberately absent. */
const TYPES: Array<[string, RegExp]> = [
  ["car_seat", /\bcar ?seats?\b|\bcarseats?\b|\bbooster seats?\b|\bchild (seats?|restraints?)\b/],
  ["stroller", /\bstrollers?\b|\bprams?\b|\bbuggy\b|\bbuggies\b/],
  ["mattress", /\bmattress(es)?\b/],
  ["crib", /\bcribs?\b/],
  ["bassinet", /\bbassinets?\b|\bcradles?\b|\bbedside sleepers?\b/],
  ["sleeper", /\binclined sleepers?\b|\bloungers?\b|\binfant sleepers?\b/],
  ["play_yard", /\bplay ?yards?\b|\bplayards?\b|\bpack ?(n|and) ?plays?\b|\bplaypens?\b/],
  ["carrier", /\b(baby|infant|child|soft|ring)? ?(carriers?|slings?)\b|\bbaby wraps?\b/],
  ["high_chair", /\bhigh ?chairs?\b/],
  ["swing", /\bswings?\b/],
  ["bouncer", /\bbouncers?\b|\brockers?\b|\bbouncy seats?\b/],
  ["activity_center", /\bactivity ?(centers?|gyms?|jumpers?)\b|\bjumperoos?\b|\bexersaucers?\b/],
  ["walker", /\bwalkers?\b/],
  ["sleep_sack", /\bsleep ?sacks?\b|\bswaddles?\b|\bwearable blankets?\b/],
  ["gate", /\bgates?\b/],
  ["monitor", /\bmonitors?\b/],
  ["pacifier", /\bpacifiers?\b|\bsoothers?\b/],
  ["bottle", /\bbottles?\b|\bnipples?\b|\bsippy\b/],
  ["bath", /\bbath(tubs?)?\b|\btubs?\b/],
  ["teether", /\bteethers?\b|\bteething\b/],
  ["toy", /\btoys?\b|\brattles?\b|\bblocks?\b|\bactivity cubes?\b/],
  ["dresser", /\bdressers?\b|\bchests?\b|\bchanging tables?\b/],
];

/** Category keys whose wording differs from the patterns above. */
const CATEGORY_TYPE: Record<string, string> = {
  baby_gate: "gate", baby_monitor: "monitor", swaddle: "sleep_sack", toys: "toy", "pack 'n play": "play_yard",
};

const FILLER = new Set(
  ("a an and at baby babies by child children childs for from in infant infants is it kid kids my new newborn of on " +
    "or our the to toddler toddlers with inc llc ltd co corp corporation company companies group international intl " +
    "usa us america products product enterprises brands brand industries juvenile holdings trading store shop " +
    // Looks and materials: parents write them, notices rarely repeat them.
    "black white grey gray pink blue green red yellow purple beige tan navy teal coral mint ivory cream charcoal " +
    "silver gold brown orange natural wood wooden oak walnut birch pine maple beech ash espresso glass plastic " +
    "silicone cotton organic muslin velvet leather metal steel color colour classic modern small medium large mini " +
    "full size convertible portable folding foldable travel lightweight adjustable standard set pack bundle count " +
    "piece pieces pcs oz ml lb lbs inch inches month months mo year years old used secondhand hand me down").split(" "),
);

const RECALL_VERB = /\b(expands? |reannounces? |re-announces? )?recall(s|ed|ing)?\b/i;

function words(s: string): string[] {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);
}

const stem = (w: string) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);

function typesIn(s: string): Set<string> {
  const text = words(s.replace(/_/g, " ")).join(" ");
  const found = new Set(TYPES.filter(([, re]) => re.test(text)).map(([k]) => k));
  // "Crib mattress" and "crib sheets" are not cribs.
  if (/\bcrib (mattress|sheet|bumper|toy|mobile|rail)/.test(text) && !/\bcribs\b/.test(text)) found.delete("crib");
  return found;
}

const isTypeWord = (w: string) => TYPES.some(([, re]) => re.test(w)) || /^(car|seat|seats|high|chair|play|yard|sleep|sack)$/.test(w);
const distinctive = (w: string) => w.length >= 2 && !FILLER.has(w) && !isTypeWord(w);

/** Same word, allowing one typo in longer words ("Nestigg", "Uppababy"/"Upababy"). */
export function nearWord(a: string, b: string): boolean {
  const x = stem(a);
  const y = stem(b);
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 6 || x[0] !== y[0] || Math.abs(x.length - y.length) > 1) return false;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  const restX = x.slice(i);
  const restY = y.slice(i);
  if (x.length === y.length) {
    return restX.slice(1) === restY.slice(1) || (restX[0] === restY[1] && restX[1] === restY[0] && restX.slice(2) === restY.slice(2));
  }
  return x.length > y.length ? restX.slice(1) === restY : restX === restY.slice(1);
}

const BRANDS = BABY_BRANDS.map((b) => ({ brand: b.brand, words: words(b.brand) })).sort(
  (a, b) => b.words.length - a.words.length || b.brand.length - a.brand.length,
);

/** A known baby brand written inside a product name, e.g. "Graco crib oak" → "Graco". */
export function knownBrandIn(name: string): string | null {
  const text = ` ${words(name).join(" ")} `;
  return BRANDS.find((b) => b.words.length > 0 && text.includes(` ${b.words.join(" ")} `))?.brand ?? null;
}

type NoticeProfile = { types: Set<string>; tokens: Set<string>; company: string | null; model: string[] };
const noticeCache = new Map<string, NoticeProfile>();

function noticeProfile(text: string): NoticeProfile {
  const cached = noticeCache.get(text);
  if (cached) return cached;
  if (noticeCache.size >= 2_000) noticeCache.clear();
  const verb = RECALL_VERB.exec(text);
  // "NESTIG Recalls Wave Cribs Due to Entrapment Hazard"
  // "Magnetic Chess Games Recalled Due to…" opens with the product, not the
  // company, so there only a known brand counts. Reading "Magnetic" as the
  // company flagged every brand's magnetic toys.
  const before = verb ? text.slice(0, verb.index) : "";
  const lead = verb && /recalled$/i.test(verb[0]) ? (knownBrandIn(before) ?? "") : before;
  const company = words(lead).find((w) => w.length >= 3 && distinctive(w)) ?? null;
  const headline = verb
    ? text.slice(verb.index + verb[0].length).split(/\b(due to|because|after|for|sold|recall)\b|;/i)[0] ?? ""
    : "";
  const profile = {
    types: typesIn(text),
    tokens: new Set(words(text).map(stem)),
    company,
    model: words(headline).filter(distinctive).map(stem),
  };
  noticeCache.set(text, profile);
  return profile;
}

type ProductProfile = { types: Set<string>; brand: string[]; name: string[]; codes: string[]; model: string[] };
const productCache = new Map<string, ProductProfile>();

function productProfile(p: { name: string; brand?: string | null; model?: string | null; category?: string | null }): ProductProfile {
  const key = JSON.stringify([p.name, p.brand, p.model, p.category]);
  const cached = productCache.get(key);
  if (cached) return cached;
  if (productCache.size >= 5_000) productCache.clear();
  const category = (p.category ?? "").toLowerCase();
  const types = typesIn(p.name);
  // The name decides ("crib mattress" filed under Crib is a mattress).
  if (types.size === 0) {
    for (const t of typesIn(category)) types.add(t);
    const mapped = CATEGORY_TYPE[category];
    if (mapped) types.add(mapped);
  }
  const brand = words(p.brand?.trim() || knownBrandIn(p.name) || "");
  // "4-in-1", "8 oz" and "0-3 months" describe; they aren't model codes.
  const text = `${p.name} ${p.model ?? ""}`
    .replace(/\d+\s*-?\s*in\s*-?\s*\d+/gi, " ")
    .replace(/\d+(\.\d+)?(\s*-\s*\d+)?\s*-?\s*(fl\.? ?)?(oz|ounces?|ml|months?|mo|m|lbs?|inch(es)?|in|pack|pk|ct|count|years?|yrs?)\b/gi, " ");
  const name = [...new Set(words(text))].filter(distinctive);
  const rest = name.filter((w) => !brand.some((b) => nearWord(b, w)));
  const isCode = (w: string) => /\d/.test(w) || w.length <= 2;
  const profile = { types, brand, name, codes: rest.filter(isCode), model: rest.filter((w) => !isCode(w)) };
  productCache.set(key, profile);
  return profile;
}

/**
 * True when a notice may cover this product and the parent should compare
 * models. Needs the same kind of product and the same company, then:
 *   - every model code saved ("RX", "KeyFit 30") must be in the notice;
 *   - if the parent named a model, one of its words must be in the notice,
 *     unless the notice itself names no model.
 */
export function possibleRecallMatch(
  p: { name: string; brand?: string | null; model?: string | null; category?: string | null },
  noticeText: string,
): boolean {
  const product = productProfile(p);
  if (product.types.size === 0) return false;
  const notice = noticeProfile(noticeText);
  let sameType = false;
  for (const t of product.types) if (notice.types.has(t)) sameType = true;
  if (!sameType) return false;

  let model = product.model;
  const inNotice = (w: string) => {
    if (notice.tokens.has(stem(w))) return true;
    if (w.length < 6) return false;
    for (const t of notice.tokens) if (nearWord(w, t)) return true;
    return false;
  };
  if (product.brand.length > 0 && product.brand.every(inNotice)) {
    // the saved (or recognised) brand is named
  } else {
    // No usable brand: the company that issued the recall must be in the name.
    const company = notice.company;
    if (!company || !product.name.some((w) => nearWord(w, company))) return false;
    model = model.filter((w) => !nearWord(w, company));
  }
  if (!product.codes.every((c) => notice.tokens.has(stem(c)))) return false;
  if (model.length === 0) return true;
  if (model.some(inNotice)) return true;
  const brandWords = [...product.brand, ...(notice.company ? [notice.company] : [])];
  return notice.company !== null && notice.model.every((w) => brandWords.some((b) => nearWord(b, w)));
}

/** Words to search CPSC for when no brand is saved: the first one is usually the brand. */
export function searchTermsWithoutBrand(name: string): string[] {
  const known = knownBrandIn(name);
  const all = [...new Set(words(name))].filter((w) => w.length >= 3);
  const useful = all.filter((w) => !FILLER.has(w));
  const longest = [...useful].sort((a, b) => b.length - a.length).slice(0, 2);
  const first = known ?? useful.find(distinctive);
  return [...new Set([...(first ? [first] : []), ...longest])].slice(0, 3);
}
