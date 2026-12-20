import { CalendarDays } from "lucide-react";
import { isRecallOverFiveYearsOld, parseRecallDate } from "@/lib/recallCheck";

function displayDate(value: string): string {
  const parsed = parseRecallDate(value);
  if (!parsed) return value;
  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Prominent date plus the reason older recalls still matter for saved gear. */
export function RecallDateNotice({ recallDate }: { recallDate: string | null | undefined }) {
  if (!recallDate) return null;
  const isOlder = isRecallOverFiveYearsOld(recallDate);

  return (
    <div className="mt-2 rounded-2xl border border-destructive/25 bg-card/80 px-3 py-2.5">
      <p className="flex flex-wrap items-center gap-1.5 font-body text-xs font-semibold text-destructive">
        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Recall date:</span>
        <time dateTime={recallDate}>{displayDate(recallDate)}</time>
      </p>
      {isOlder && (
        <p className="mt-1.5 font-body text-xs leading-relaxed text-foreground">
          Why you’re seeing this: even an older recall can matter if the product is a hand-me-down
          or was purchased secondhand. Check your model and any lot details against the official notice.
        </p>
      )}
    </div>
  );
}
