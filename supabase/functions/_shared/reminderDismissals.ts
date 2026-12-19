export type ReminderDismissal = {
  user_id: string;
  child_id: string | null;
  rule_id: string;
  action: string;
  until: string | null;
};

/** Replacement choices are product/user scoped even when saved under another active child. */
export function replacementReminderBlocked(
  product: { id: string; user_id: string; child_id: string | null },
  rows: ReminderDismissal[],
  nowIso: string,
): boolean {
  return rows.some((row) => row.user_id === product.user_id &&
    row.rule_id === `replace:${product.id}` &&
    (row.action === "done" || row.action === "dismissed" ||
      (row.action === "snoozed" && !!row.until && row.until > nowIso)));
}
