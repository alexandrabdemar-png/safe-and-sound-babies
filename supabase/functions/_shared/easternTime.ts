/** Hour of day (0–23) in America/New_York, daylight saving included. */
export function easternHour(now: Date): number {
  const h = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    hourCycle: "h23",
  }).format(now);
  return Number(h);
}
