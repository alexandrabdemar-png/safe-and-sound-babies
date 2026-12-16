// Shared, framework-agnostic logic for submit-feedback/index.ts — split out
// so it's independently unit-testable without spinning up the Deno.serve
// handler, matching the pattern already used by caregiverInvite.ts.
//
// Modeled on how established consumer apps run in-app "Report a problem":
//   - a short category choice up front, so the inbox can be triaged at a glance
//   - device/app details attached automatically (with the user's OK), so we
//     don't have to email back asking "which phone? which version?"
//   - optional screenshots, because a picture of a broken screen beats a
//     paragraph describing it
//   - the email's Reply-To is the parent's own address, so answering them is
//     one tap on "Reply" in the support inbox.

/** Canonical categories the current app sends. */
export const FEEDBACK_CATEGORIES = ["bug", "safety_data", "idea", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: "Something isn't working",
  safety_data: "Wrong recall or product info",
  idea: "Idea or feature request",
  other: "Something else",
};

/**
 * Older app builds (already installed on phones) send a free-text `type`
 * instead of `category`. "Something isn't working" was what the profile form
 * actually sent, but the server only accepted "Bug report", so every problem
 * report from those builds was rejected — accept all of them now.
 */
const LEGACY_TYPES: Record<string, FeedbackCategory> = {
  "Bug report": "bug",
  "Something isn't working": "bug",
  "Feature request": "idea",
  "General feedback": "other",
};

/** Kept for older callers/tests: is this a type string we know how to handle? */
export function isValidFeedbackType(type: unknown): boolean {
  return typeof type === "string" && type in LEGACY_TYPES;
}

export function resolveFeedbackCategory(body: {
  category?: unknown;
  type?: unknown;
}): FeedbackCategory | null {
  if (
    typeof body.category === "string" &&
    (FEEDBACK_CATEGORIES as readonly string[]).includes(body.category)
  ) {
    return body.category as FeedbackCategory;
  }
  if (typeof body.type === "string" && body.type in LEGACY_TYPES) return LEGACY_TYPES[body.type];
  return null;
}

// ── Device/app context ─────────────────────────────────────────────────────

/** Fields the client may send, each trimmed to a sane length. Anything else is dropped. */
const CONTEXT_FIELDS: Record<string, string> = {
  platform: "Platform",
  screen: "Where they were",
  userAgent: "Device / browser",
  display: "Screen size",
  language: "Language",
  timeZone: "Time zone",
  online: "Online",
  plan: "Plan",
};
const MAX_CONTEXT_VALUE = 400;

export type FeedbackContext = Partial<Record<keyof typeof CONTEXT_FIELDS, string>>;

export function sanitizeContext(raw: unknown): FeedbackContext {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: FeedbackContext = {};
  for (const key of Object.keys(CONTEXT_FIELDS)) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      const s = String(v)
        .replace(/[\r\n]+/g, " ")
        .trim()
        .slice(0, MAX_CONTEXT_VALUE);
      if (s) out[key] = s;
    }
  }
  return out;
}

// ── Screenshots ─────────────────────────────────────────────────────────────

export const MAX_SCREENSHOTS = 3;
/** Per image, after the client has resized/compressed it. */
export const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type FeedbackAttachment = { filename: string; content: string };

/**
 * Validates `[{ dataUrl }]` (or bare data-URL strings) and turns them into
 * Resend attachments. Returns an error string for the user if anything is off.
 */
export function parseScreenshots(
  raw: unknown,
): { attachments: FeedbackAttachment[] } | { error: string } {
  if (raw == null) return { attachments: [] };
  if (!Array.isArray(raw)) return { error: "Invalid screenshots" };
  if (raw.length > MAX_SCREENSHOTS)
    return { error: `You can attach up to ${MAX_SCREENSHOTS} screenshots` };
  const attachments: FeedbackAttachment[] = [];
  for (const [i, item] of raw.entries()) {
    const dataUrl = typeof item === "string" ? item : (item as { dataUrl?: unknown })?.dataUrl;
    if (typeof dataUrl !== "string") return { error: "Invalid screenshot" };
    const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m || !ALLOWED_IMAGE_TYPES[m[1]])
      return { error: "Screenshots must be JPEG, PNG, or WebP images" };
    const base64 = m[2];
    const approxBytes = Math.floor((base64.length * 3) / 4);
    if (approxBytes > MAX_SCREENSHOT_BYTES) return { error: "One of the screenshots is too large" };
    attachments.push({
      filename: `screenshot-${i + 1}.${ALLOWED_IMAGE_TYPES[m[1]]}`,
      content: base64,
    });
  }
  return { attachments };
}

// ── Email ───────────────────────────────────────────────────────────────────

export type FeedbackEmailInput = {
  category: FeedbackCategory;
  message: string;
  appVersion: string | null;
  userEmail: string | null;
  okToContact: boolean;
  context: FeedbackContext;
  screenshotCount: number;
};

const SUBJECT_PREFIX: Record<FeedbackCategory, string> = {
  bug: "Problem",
  safety_data: "Safety data",
  idea: "Idea",
  other: "Feedback",
};

export function buildFeedbackEmail(
  input: FeedbackEmailInput,
  options: { screenshotsAttached?: boolean } = {},
): { subject: string; text: string } {
  const { category, message, appVersion, userEmail, okToContact, context, screenshotCount } = input;
  const firstLine = message.split("\n")[0].trim();
  const snippet = firstLine.length > 60 ? `${firstLine.slice(0, 57)}…` : firstLine;
  const subject = `[Peace of Mine] ${SUBJECT_PREFIX[category]}: ${snippet}`;

  const lines = [
    `Category: ${FEEDBACK_CATEGORY_LABELS[category]}`,
    `From: ${userEmail ?? "unknown / not signed in"}`,
    `OK to reply: ${okToContact && userEmail ? "Yes — just hit Reply" : "No, they'd rather not be contacted"}`,
    `App version: ${appVersion ?? "unknown"}`,
    "",
    "── Message ──",
    message,
    "",
  ];
  const contextKeys = Object.keys(CONTEXT_FIELDS).filter((k) => context[k]);
  if (contextKeys.length) {
    lines.push("── Device & app details ──");
    for (const k of contextKeys) lines.push(`${CONTEXT_FIELDS[k]}: ${context[k]}`);
  } else {
    lines.push("(They chose not to include device details.)");
  }
  if (screenshotCount > 0) {
    const count = `${screenshotCount} screenshot${screenshotCount === 1 ? "" : "s"}`;
    lines.push(
      "",
      options.screenshotsAttached === false
        ? `${count} submitted with the feedback; screenshots are not included in this plain-text notification.`
        : `${count} attached.`,
    );
  }
  return { subject, text: lines.join("\n") };
}

import { getAppEmailSender } from "./emailTransport.ts";

export type EmailResult = { ok: boolean; reason?: string };

/**
 * Same Resend call as notify.ts's sendFallbackEmail, plus Reply-To and
 * attachments, which feedback needs and the alert emails don't.
 */
export async function sendFeedbackEmail(
  fetchImpl: typeof fetch,
  apiKey: string | undefined,
  opts: {
    from: string;
    to: string;
    replyTo: string | null;
    subject: string;
    text: string;
    attachments: FeedbackAttachment[];
    idempotencyKey?: string;
  },
): Promise<EmailResult> {
  // The app's own email service (appEmail.ts) when the entrypoint loaded it.
  const send = getAppEmailSender();
  if (send) {
    return send({
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      label: "feedback",
      replyTo: opts.replyTo,
      attachments: opts.attachments,
      ...(opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : {}),
    });
  }
  if (!apiKey) {
    console.warn("[feedback] RESEND_API_KEY not configured — cannot email feedback");
    return { ok: false, reason: "email_not_configured" };
  }
  const payload: Record<string, unknown> = {
    from: opts.from,
    to: [opts.to],
    subject: opts.subject,
    text: opts.text,
  };
  if (opts.replyTo) payload.reply_to = opts.replyTo;
  if (opts.attachments.length) payload.attachments = opts.attachments;
  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : "network_error" };
  }
}
