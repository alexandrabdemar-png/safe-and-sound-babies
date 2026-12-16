// Emails the team when a scheduled system check (recall audit, barcode
// scanner) fails or warns. Same recipient and sender as in-app feedback.
import { sendFallbackEmail } from "./notify.ts";
import type { AuditCheck, AuditStatus } from "./recallAudit.ts";

export const CHECK_ALERT_RECIPIENT = "peaceofminebaby@gmail.com";

export function buildCheckAlert(
  name: string,
  status: AuditStatus,
  checks: AuditCheck[],
): { subject: string; text: string } {
  const icon = (s: AuditStatus) => (s === "pass" ? "✓" : s === "warn" ? "!" : "✗");
  const subject = `[Peace of Mine] ${name} check: ${status === "fail" ? "FAILED" : "needs a look"}`;
  const text = [
    `${name} check — ${status.toUpperCase()}`,
    "",
    ...checks.map((c) => `${icon(c.status)} ${c.label}\n   ${c.detail}`),
    "",
    "Full history: Profile → Recall system check (admin).",
  ].join("\n");
  return { subject, text };
}

export async function emailCheckAlert(name: string, status: AuditStatus, checks: AuditCheck[]) {
  const { subject, text } = buildCheckAlert(name, status, checks);
  const res = await sendFallbackEmail(
    fetch,
    Deno.env.get("LOVABLE_API_KEY"),
    Deno.env.get("NOTIFY_FROM_EMAIL") ?? "noreply@peace-of-mine.app",
    CHECK_ALERT_RECIPIENT,
    subject,
    text,
    { label: "system-check" },
  );
  if (!res.ok) console.warn(`[checkAlert] ${name} alert email failed:`, res.reason);
}
