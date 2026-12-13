// FDA's "Recalls, Market Withdrawals & Safety Alerts" RSS feed: the company
// announcements FDA posts the day a recall is announced, each linking to the
// full notice. openFDA's enforcement API (fetchFdaWeeklyBabyRecalls) lists a
// recall only once FDA classifies it, often weeks later — Once Upon a Farm's
// Tractor Wheels was announced Oct 30, 2026 but classified Class I Dec 1.
// Ported from PR #31 (which read this feed in the app) into the backend scan,
// so announcements are saved, matched to families' products and audited.
import { BABY_BRANDS } from "./babyBrands.ts";

export const FDA_RECALLS_RSS_URL =
  "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/recalls/rss.xml";

export type FdaAnnouncement = {
  id: string;
  title: string;
  url: string;
  description: string;
  /** US Eastern calendar date it was posted (YYYY-MM-DD), or null. */
  date: string | null;
};

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘",
  rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", trade: "™", reg: "®",
};

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function tag(item: string, name: string): string {
  const m = item.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  if (!m) return "";
  let v = m[1]!.trim();
  const cdata = v.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  v = cdata ? cdata[1]! : decode(v);
  return decode(v.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function easternIsoDate(pubDate: string): string | null {
  const t = Date.parse(pubDate);
  if (!Number.isFinite(t)) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(t));
}

export function parseFdaRecallRss(xml: string): FdaAnnouncement[] {
  const items = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const out: FdaAnnouncement[] = [];
  for (const item of items) {
    const title = tag(item, "title");
    const url = tag(item, "link") || tag(item, "guid");
    if (!title || !/^https?:\/\//i.test(url)) continue;
    out.push({
      id: tag(item, "guid") || url,
      title,
      url,
      description: tag(item, "description"),
      date: easternIsoDate(tag(item, "pubDate") || tag(item, "dc:date")),
    });
  }
  return out;
}

// Whole words, so "kid" doesn't hit "kidney" and "child" doesn't hit "Childers".
const BABY_TERMS = [
  "baby", "babies", "infant", "infants", "toddler", "toddlers", "newborn", "children", "child's",
  "children's", "kids", "kid's", "formula", "breast milk", "baby food", "teether", "teething",
  "pouch", "pouches", "puree", "purée", "sippy", "pacifier",
];
// Brand names only — parent companies ("Nestlé") mostly recall adult products.
const BRAND_TERMS = Array.from(new Set(BABY_BRANDS.map((b) => b.brand.toLowerCase()))).filter(
  (b) => b.length >= 4,
);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TERM_RE = new RegExp(`\\b(${[...BABY_TERMS, ...BRAND_TERMS].map(escapeRe).join("|")})\\b`, "i");

export function isBabyRelatedAnnouncement(a: { title: string; description: string }): boolean {
  return TERM_RE.test(`${a.title} ${a.description}`);
}

/** Baby/kid announcements posted in the last `daysBack` days, newest first. */
export function recentBabyAnnouncements(
  items: FdaAnnouncement[],
  daysBack = 30,
  now: Date = new Date(),
): FdaAnnouncement[] {
  const cutoff = new Date(now.getTime() - daysBack * 86_400_000).toISOString().slice(0, 10);
  return items
    .filter((i) => !!i.date && i.date >= cutoff)
    .filter(isBabyRelatedAnnouncement)
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}
