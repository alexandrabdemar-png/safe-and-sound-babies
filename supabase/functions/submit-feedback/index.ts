// Supabase Edge Function: submit-feedback
//
// POST {
//   category: "bug" | "safety_data" | "idea" | "other",   // or legacy `type` from older builds
//   message: string,
//   appVersion?: string,
//   okToContact?: boolean,          // default true — sets the email's Reply-To to the parent
//   context?: { platform, screen, userAgent, display, language, timeZone, online, plan },
//   screenshots?: [{ dataUrl: "data:image/jpeg;base64,..." }]   // up to 3
// } → { ok: true }
//
// The real implementation of the in-app "Send feedback" sheet
// (src/components/FeedbackSheet.tsx). Saves to public.feedback and emails a
// copy to SUPPORT_EMAIL (src/lib/constants.ts) with screenshots attached and
// Reply-To set to the parent, so answering is one tap on "Reply". If that
// send fails, a plain-text owner notification is sent instead; screenshots
// are not included in that fallback.
//
// Screenshots are emailed only — never stored in the database or storage —
// so the support inbox is the single copy (see privacy policy, Section 1).
//
// Runs as an edge function (rather than a TanStack server function) for the
// same reason as send-caregiver-invite: support-email settings and the
// owner-notification key live here, not in the main app's hosting environment.
//
// verify_jwt is enabled for this function (see supabase/config.toml).
import "../_shared/appEmail.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { notifyOwner } from "npm:@lovable.dev/email-js@0.17.0";
import {
  buildFeedbackEmail,
  parseScreenshots,
  resolveFeedbackCategory,
  sanitizeContext,
  sendFeedbackEmail,
} from "../_shared/feedback.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Keep in sync with SUPPORT_EMAIL in src/lib/constants.ts.
const FEEDBACK_RECIPIENT = "peaceofminebaby@gmail.com";
const MAX_MESSAGE_LENGTH = 5000;
/** Per signed-in user, per rolling hour — enough for a frustrated parent, not for a script. */
const MAX_PER_HOUR = 10;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== "object") throw new Error("not an object");
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const category = resolveFeedbackCategory(body);
  if (!category) return json({ error: "Please choose what your feedback is about" }, 400);
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return json({ error: "Please write a short message" }, 400);
  if (message.length > MAX_MESSAGE_LENGTH) return json({ error: "Message is too long" }, 400);
  const appVersion = typeof body.appVersion === "string" ? body.appVersion.slice(0, 40) : null;
  const okToContact = body.okToContact !== false;
  const context = sanitizeContext(body.context);
  const shots = parseScreenshots(body.screenshots);
  if ("error" in shots) return json({ error: shots.error }, 400);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  const { data: userData } = await supabase.auth.getUser(jwt);
  const userId = userData.user?.id ?? null;
  const userEmail = userData.user?.email ?? null;

  if (userId) {
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await supabase
      .from("feedback")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", since);
    if ((count ?? 0) >= MAX_PER_HOUR) {
      return json(
        { error: "Thanks for all the feedback! Please wait a little before sending more." },
        429,
      );
    }
  }

  const { data: row, error: insertErr } = await supabase
    .from("feedback")
    .insert({
      user_id: userId,
      type: category, // legacy column, kept populated for older queries
      category,
      message,
      app_version: appVersion,
      context,
      ok_to_contact: okToContact,
      screenshot_count: shots.attachments.length,
    })
    .select("id")
    .single();
  if (insertErr) return json({ error: insertErr.message }, 500);

  // Best-effort: the feedback is already saved above regardless of whether
  // this email goes through, so a Resend hiccup shouldn't turn an
  // already-successful submission into an error for the parent. `emailed`
  // records the outcome so undelivered feedback can be found in the table.
  const { subject, text } = buildFeedbackEmail({
    category,
    message,
    appVersion,
    userEmail,
    okToContact,
    context,
    screenshotCount: shots.attachments.length,
  });
  const emailResult = await sendFeedbackEmail(fetch, Deno.env.get("LOVABLE_API_KEY"), {
    from: Deno.env.get("NOTIFY_FROM_EMAIL") ?? "noreply@peace-of-mine.app",
    to: FEEDBACK_RECIPIENT,
    replyTo: okToContact ? userEmail : null,
    subject,
    text,
    attachments: shots.attachments,
    idempotencyKey: `feedback-support-${row.id}`,
  });
  if (!emailResult.ok) {
    console.warn("[submit-feedback] email delivery failed:", emailResult.reason);
  }

  let emailed = emailResult.ok;
  if (!emailed) {
    const ownerText = shots.attachments.length
      ? buildFeedbackEmail(
          {
            category,
            message,
            appVersion,
            userEmail,
            okToContact,
            context,
            screenshotCount: shots.attachments.length,
          },
          { screenshotsAttached: false },
        ).text
      : text;
    const ownerResult = await notifyOwner(
      {
        subject,
        text: ownerText,
        ...(okToContact && userEmail ? { replyTo: userEmail } : {}),
      },
      {
        apiKey: Deno.env.get("LOVABLE_API_KEY"),
        idempotencyKey: `feedback-${row.id}`,
      },
    );
    // This project has no email-event log tool; this result is the delivery proof.
    console.log("owner notification", JSON.stringify(ownerResult));
    emailed = ownerResult.sent;
  }

  await supabase.from("feedback").update({ emailed }).eq("id", row.id);

  return json({ ok: true });
});
