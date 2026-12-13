import { describe, expect, it } from "vitest";
import { isBabyRelatedAnnouncement, parseFdaRecallRss, recentBabyAnnouncements } from "./fdaAnnouncements.ts";

const RSS = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel>
<item>
  <title>Once Upon a Farm Announces Recall of Tractor Wheels&#8482; Due to Potential Choking Hazard</title>
  <link>https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/once-upon-farm-tractor-wheels</link>
  <description><![CDATA[<p>Once Upon a Farm is recalling <b>Tractor Wheels</b> soft-baked bars for toddlers.</p>]]></description>
  <pubDate>Thu, 30 Oct 2026 22:10:00 EDT</pubDate>
  <guid isPermaLink="false">at-1</guid>
</item>
<item>
  <title><![CDATA[Acme Foods Recalls Frozen Pizza Because of Undeclared Milk]]></title>
  <link>https://www.fda.gov/x/acme-pizza</link>
  <description>Adult frozen pizza &amp; garlic bread.</description>
  <pubDate>Fri, 31 Oct 2026 10:00:00 EDT</pubDate>
</item>
<item>
  <title>Kidney Bean Salad Recall</title>
  <link>https://www.fda.gov/x/kidney</link>
  <description>Childers Farms deli salad</description>
  <pubDate>Fri, 31 Oct 2026 10:00:00 EDT</pubDate>
</item>
<item>
  <title>Old Infant Formula Recall</title>
  <link>https://www.fda.gov/x/old</link>
  <description>Infant formula</description>
  <pubDate>Mon, 01 Sep 2026 10:00:00 EDT</pubDate>
</item>
<item><title>No link item</title><description>baby</description></item>
</channel></rss>`;

describe("FDA recall announcements feed", () => {
  const items = parseFdaRecallRss(RSS);

  it("parses titles, links, CDATA/HTML descriptions, and dates on the Eastern calendar", () => {
    expect(items).toHaveLength(4);
    expect(items[0]).toEqual({
      id: "at-1",
      title: "Once Upon a Farm Announces Recall of Tractor Wheels™ Due to Potential Choking Hazard",
      url: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/once-upon-farm-tractor-wheels",
      description: "Once Upon a Farm is recalling Tractor Wheels soft-baked bars for toddlers.",
      date: "2026-10-30", // 10:10pm EDT is still Oct 30 for US families
    });
  });

  it("keeps only baby/kid announcements from the last 30 days", () => {
    const recent = recentBabyAnnouncements(items, 30, new Date("2026-11-02T12:00:00Z"));
    expect(recent.map((r) => r.id)).toEqual(["at-1"]);
  });

  it("matches whole words only", () => {
    expect(isBabyRelatedAnnouncement({ title: "Kidney Bean Salad", description: "Childers Farms" })).toBe(false);
    expect(isBabyRelatedAnnouncement({ title: "Gerber Puffs recall", description: "" })).toBe(true);
  });
});
