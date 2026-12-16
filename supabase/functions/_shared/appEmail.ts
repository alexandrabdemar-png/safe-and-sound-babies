// Sends the app's emails through Lovable's email service from the verified
// peaceofminebaby.com sender. Importing this file switches every shared
// email helper over to it (see emailTransport.ts).
import { EmailAPIError, sendLovableEmail } from "npm:@lovable.dev/email-js@0.17.0";
import { setAppEmailSender, type AppEmail, type EmailResult } from "./emailTransport.ts";

const SENDER_DOMAIN = "peaceofminebaby.com";
const SITE_NAME = "Peace of Mine";

const IMAGE_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The plain-text message as simple HTML: same words, links clickable. */
export function textToHtml(text: string): string {
  const body = escapeHtml(text)
    .replace(/https:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`)
    .replace(/\n/g, "<br>");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#2b2b2b">${body}</div>`;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function sendAppEmail(email: AppEmail): Promise<EmailResult> {
  const apiKey = Deno.env.get("LOVABLE_API_KEY");
  if (!apiKey) {
    console.warn("[appEmail] LOVABLE_API_KEY not configured — cannot send email");
    return { ok: false, reason: "email_not_configured" };
  }
  try {
    await sendLovableEmail(
      {
        to: email.to,
        from: { name: SITE_NAME, address: `noreply@${SENDER_DOMAIN}` },
        sender_domain: SENDER_DOMAIN,
        subject: email.subject,
        html: textToHtml(email.text),
        text: email.text,
        purpose: "transactional",
        label: email.label,
        idempotency_key: email.idempotencyKey ?? crypto.randomUUID(),
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
        ...(email.attachments?.length
          ? {
              attachments: email.attachments.map((a) => ({
                filename: a.filename,
                content: decodeBase64(a.content),
                content_type:
                  IMAGE_TYPES[a.filename.split(".").pop()?.toLowerCase() ?? ""] ?? null,
              })),
            }
          : {}),
        ...(email.essential ? { essential: true } : {}),
      },
      { apiKey },
    );
    return { ok: true };
  } catch (err) {
    // An address that bounced or unsubscribed earlier: expected, not a fault.
    if (err instanceof EmailAPIError) return { ok: false, reason: err.code ?? `http_${err.status}` };
    return { ok: false, reason: err instanceof Error ? err.message : "network_error" };
  }
}

setAppEmailSender(sendAppEmail);
