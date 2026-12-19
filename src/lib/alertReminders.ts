import { addMonths } from "date-fns";

export const REVIEW_WINDOWS = [
  { value: "all", label: "All dates" },
  { value: "30", label: "Due within 30 days" },
  { value: "6months", label: "Due within 6 months" },
  { value: "1year", label: "Due within 1 year" },
] as const;

export function sixMonthReminder(now = new Date()): string {
  return addMonths(now, 6).toISOString();
}

export function withinReviewWindow(date: string, window: string, now = new Date()): boolean {
  if (window === "all") return true;
  const cutoff = new Date(now);
  if (window === "30") cutoff.setDate(cutoff.getDate() + 30);
  else if (window === "6months") cutoff.setTime(addMonths(now, 6).getTime());
  else if (window === "1year") cutoff.setTime(addMonths(now, 12).getTime());
  else return true;
  // ISO date-only comparisons keep items due today visible throughout the day.
  const end = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;
  return date <= end;
}
