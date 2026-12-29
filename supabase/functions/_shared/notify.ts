// Notification delivery — push (primary) with an email fallback for users
// with no registered device token. Shared by scheduled-recall-check
// (Feature 1) and scheduled-expiration-check (Feature 2) so there's exactly
// one place that knows how to actually reach a user, per "don't duplicate
// notification delivery logic, reuse it."
//
// The push half is a port of src/lib/apns.server.ts (same Web Crypto
// approach, portable to both Cloudflare Workers and Deno) — copied rather
// than imported since edge functions are a separate deploy target from the
// main app. Config is passed in explicitly (not read from Deno.env directly
// in these functions) so the signing/sending logic is unit-testable with a
// real generated test key instead of requiring real Apple credentials.
//
// The browser Web Push channel lives in ./webPush.ts (its own file — the
// RFC 8291 encryption it needs is a different algorithm from APNs' plain
// JWT-signed push, not more of the same code) and is imported here since
// this is the one place that decides, per user, which channel(s) to use.

import {
  sendWebPush,
  type VapidConfig,
  type VapidJwtCache,
  type WebPushSubscription,
} from "./webPush.ts";

export type ApnsConfig = {
  keyId: string;
  teamId: string;
  keyP8: string;
  bundleId: string;
  environment: "production" | "sandbox";
};

export type ApnsPushResult = {
  token: string;
  ok: boolean;
  status: number;
  reason?: string;
  /** true when Apple says this token is no longer valid and should be deleted */
  invalidToken: boolean;
};

function base64UrlEncode(bytes: ArrayBuffer | Uint8Array): string {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let str = "";
  for (const b of buf) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function pemToDer(pem: string): Uint8Array {
  const b64 = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const JWT_MAX_AGE_MS = 50 * 60 * 1000; // Apple recommends reusing tokens up to ~1h; refresh every 50min

type JwtCache = { token: string; issuedAt: number } | null;

async function importSigningKey(keyP8: string): Promise<CryptoKey> {
  const der = pemToDer(keyP8);
  return crypto.subtle.importKey(
    "pkcs8",
    toArrayBuffer(der),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/**
 * Builds a fresh ES256 provider JWT, or returns the cached one if it's
 * still within Apple's recommended reuse window. `cache` is passed in
 * (rather than a module-level variable) so tests can control cache state
 * and so this survives correctly across edge function cold starts either
 * way (module-level state doesn't persist across Deno isolate restarts
 * anyway — this just makes that explicit instead of implicit).
 */
export async function getProviderJwt(
  config: ApnsConfig,
  cache: JwtCache,
  now = Date.now(),
): Promise<{ token: string; cache: JwtCache }> {
  if (cache && now - cache.issuedAt < JWT_MAX_AGE_MS) {
    return { token: cache.token, cache };
  }
  const header = { alg: "ES256", kid: config.keyId };
  const payload = { iss: config.teamId, iat: Math.floor(now / 1000) };
  const encoder = new TextEncoder();
  const signingInput = `${base64UrlEncode(encoder.encode(JSON.stringify(header)))}.${base64UrlEncode(encoder.encode(JSON.stringify(payload)))}`;

  const key = await importSigningKey(config.keyP8);
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    encoder.encode(signingInput),
  );

  const token = `${signingInput}.${base64UrlEncode(signature)}`;
  return { token, cache: { token, issuedAt: now } };
}

export type PushNotification = { title: string; body: string; data?: Record<string, string> };

export async function sendApnsPush(
  fetchImpl: typeof fetch,
  config: ApnsConfig,
  deviceToken: string,
  notification: PushNotification,
  jwt: string,
): Promise<ApnsPushResult> {
  const host =
    config.environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  const body = JSON.stringify({
    aps: { alert: { title: notification.title, body: notification.body }, sound: "default" },
    ...(notification.data ?? {}),
  });

  try {
    const res = await fetchImpl(`https://${host}/3/device/${deviceToken}`, {
      method: "POST",
      headers: {
        authorization: `bearer ${jwt}`,
        "apns-topic": config.bundleId,
        "apns-push-type": "alert",
        "apns-priority": "10",
      },
      body,
    });

    if (res.ok) return { token: deviceToken, ok: true, status: res.status, invalidToken: false };

    const errBody = await res.json().catch(() => ({}) as { reason?: string });
    const reason = (errBody as { reason?: string }).reason ?? `http_${res.status}`;
    const invalidToken =
      res.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered";
    return { token: deviceToken, ok: false, status: res.status, reason, invalidToken };
  } catch (err) {
    return {
      token: deviceToken,
      ok: false,
      status: 0,
      reason: err instanceof Error ? err.message : "network_error",
      invalidToken: false,
    };
  }
}

// ── Email fallback (for users with no registered push token) ───────────────
//
// There is no existing email infrastructure anywhere in this repo — this is
// a from-scratch, minimal integration using Resend (one HTTP call, one API
// key), gated entirely by whether RESEND_API_KEY is configured. Fails open
// (logs a warning, returns ok:false) rather than throwing, consistent with
// every other external-API call in this codebase, since a parent not
// getting a recall email must never block or crash the rest of the batch.
import { getAppEmailSender } from "./emailTransport.ts";

export type EmailResult = { ok: boolean; reason?: string };

export async function sendFallbackEmail(
  fetchImpl: typeof fetch,
  apiKey: string | undefined,
  fromAddress: string,
  to: string,
  subject: string,
  bodyText: string,
  extra: { label?: string; essential?: boolean; idempotencyKey?: string } = {},
): Promise<EmailResult> {
  // The app's own email service (appEmail.ts) when the entrypoint loaded it;
  // the direct Resend call below is the older path, kept for its tests.
  const send = getAppEmailSender();
  if (send) {
    return send({
      to,
      subject,
      text: bodyText,
      label: extra.label ?? "safety-alert",
      ...(extra.essential ? { essential: true } : {}),
      ...(extra.idempotencyKey ? { idempotencyKey: extra.idempotencyKey } : {}),
    });
  }
  if (!apiKey) {
    console.warn("[notify] RESEND_API_KEY not configured — skipping email fallback for", to);
    return { ok: false, reason: "email_not_configured" };
  }
  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromAddress, to: [to], subject, text: bodyText }),
    });
    if (!res.ok) return { ok: false, reason: `http_${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : "network_error" };
  }
}

export type RecallCopyItem = {
  product_id: string;
  recall_id: string;
  name: string;
  reason: "new" | "updated";
};

/**
 * Builds the title/body for one user's batched recall notification.
 * Extracted from scheduled-recall-check/index.ts's notifyAffectedUsers so
 * it's independently unit-testable (that file has no exports at all
 * otherwise).
 *
 * Items are grouped by (product_id, recall_id) upstream, not by any
 * notion of "the same physical product" — if a user has two separate
 * `products` rows for what is, to them, the same item (added twice by
 * mistake, e.g.), both rows independently match the same recall and both
 * arrive here as separate items with the same `name`. Left as-is, that
 * would produce a title like "⚠️ 2 new safety recalls" for what is
 * actually one recall affecting one duplicated product, and a body that
 * repeats the product name twice. Collapsed here by (name, reason) —
 * case-insensitively, since display copy is what's being deduplicated —
 * purely for the purpose of building readable notification text; the
 * caller still stamps notified_at on every underlying product_recalls
 * row, duplicates included, so neither one re-triggers next run.
 */
export function buildRecallNotificationCopy(items: RecallCopyItem[]): {
  title: string;
  body: string;
} {
  const seen = new Set<string>();
  const deduped = items.filter((i) => {
    const key = `${i.reason}:${i.name.trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const newOnes = deduped.filter((i) => i.reason === "new");
  const updatedOnes = deduped.filter((i) => i.reason === "updated");

  const titleParts: string[] = [];
  if (newOnes.length === 1) titleParts.push(`⚠️ Safety Recall — ${newOnes[0].name}`);
  else if (newOnes.length > 1) titleParts.push(`⚠️ ${newOnes.length} new safety recalls`);
  if (updatedOnes.length === 1) titleParts.push(`🔄 Updated recall — ${updatedOnes[0].name}`);
  else if (updatedOnes.length > 1) titleParts.push(`🔄 ${updatedOnes.length} recalls updated`);
  const title = titleParts.join(" · ").slice(0, 180) || "⚠️ Safety Recall";

  const bodyParts: string[] = [];
  if (newOnes.length)
    bodyParts.push(`${newOnes.map((i) => i.name).join(", ")} may match an active recall. Compare your model with the notice.`);
  if (updatedOnes.length)
    bodyParts.push(
      `Recall info for ${updatedOnes.map((i) => i.name).join(", ")} was updated — please review the changes.`,
    );
  const body = bodyParts.join(" ").slice(0, 300) + " Tap to review.";

  return { title, body };
}

/** Email version of the recall alert: "Tap to review" becomes a link. */
export function recallEmailBody(pushBody: string): string {
  return `${pushBody.replace(/\s*Tap to review\.$/, "")}

See the recall details and what to do next:
https://peaceofminebaby.com/alerts

You can turn recall alerts off in Profile → Notification Settings.`;
}

/** Same user, same recalls, same recall text → same key, in any order. */
export async function recallEmailKey(
  userId: string,
  items: Array<{ product_id: string; recall_id: string; contentHash?: string | null }>,
): Promise<string> {
  const parts = items.map((i) => `${i.product_id}:${i.recall_id}:${i.contentHash ?? ""}`).sort();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode([userId, ...parts].join("|")),
  );
  return `recall-${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export type NotifyTarget = {
  userId: string;
  email: string | null;
  apnsDeviceToken: string | null;
  /** Browser Web Push subscriptions (0 or more — a user can have several devices/browsers). */
  webPushSubscriptions?: WebPushSubscription[];
};

export type NotifyResult = {
  userId: string;
  ok: boolean;
  /** "+"-joined list of channels that actually delivered (e.g. "push+web_push"), or null if none did. */
  channel: string | null;
  /** True when the APNs token is dead and profiles.apns_device_token should be cleared. */
  invalidApnsToken?: boolean;
  /** Endpoints the push service says are gone — caller should delete these web_push_subscriptions rows. */
  invalidWebPushEndpoints?: string[];
  /** Per-channel failure reasons, for logging. */
  failures?: string[];
};

export type NotifyEmailOptions = {
  /** Email the user even when a push was delivered. Used for recalls. */
  always?: boolean;
  /** Email text, when it should differ from the push text. */
  body?: string;
  /** Stops a retry of the same alert from emailing twice. */
  idempotencyKey?: string;
};

/**
 * Sends one notification to one user across every channel they have
 * registered — native push (APNs) AND every browser Web Push subscription
 * are attempted independently, since they reach different devices. Email is
 * sent as well when `emailOptions.always` is set (safety recalls); otherwise
 * it is the fallback, sent only when no push was delivered (reminders).
 */
export async function notifyUser(
  fetchImpl: typeof fetch,
  target: NotifyTarget,
  notification: PushNotification,
  apnsConfig: ApnsConfig | null,
  apnsJwt: string | null,
  vapidConfig: VapidConfig | null,
  vapidJwtCache: VapidJwtCache,
  resendApiKey: string | undefined,
  fromAddress: string,
  emailOptions: NotifyEmailOptions = {},
): Promise<NotifyResult> {
  const succeeded: string[] = [];
  let invalidApnsToken = false;
  const invalidWebPushEndpoints: string[] = [];
  const failures: string[] = [];

  if (target.apnsDeviceToken && apnsConfig && apnsJwt) {
    const result = await sendApnsPush(
      fetchImpl,
      apnsConfig,
      target.apnsDeviceToken,
      notification,
      apnsJwt,
    );
    if (result.ok) succeeded.push("push");
    else {
      if (result.invalidToken) invalidApnsToken = true;
      failures.push(`apns:${result.status} ${result.reason ?? "unknown"}`);
    }
  }

  const webPushSubscriptions = target.webPushSubscriptions ?? [];
  if (webPushSubscriptions.length && vapidConfig) {
    let anyWebPushOk = false;
    for (const subscription of webPushSubscriptions) {
      const result = await sendWebPush(
        fetchImpl,
        subscription,
        vapidConfig,
        { title: notification.title, body: notification.body, data: notification.data },
        vapidJwtCache,
      );
      if (result.ok) anyWebPushOk = true;
      else {
        if (result.invalidSubscription) invalidWebPushEndpoints.push(subscription.endpoint);
        failures.push("web_push:failed");
      }
    }
    if (anyWebPushOk) succeeded.push("web_push");
  }

  if (target.apnsDeviceToken && !(apnsConfig && apnsJwt)) failures.push("apns:not_configured");

  // Safety alerts must reach the parent: if no push channel delivered (for
  // any reason, transient or permanent), fall back to email. Any delivered
  // channel stamps notified_at, so this cannot double-notify on the next run.
  if ((emailOptions.always || succeeded.length === 0) && target.email) {
    const emailResult = await sendFallbackEmail(
      fetchImpl,
      resendApiKey,
      fromAddress,
      target.email,
      notification.title,
      emailOptions.body ?? notification.body,
      emailOptions.idempotencyKey ? { idempotencyKey: emailOptions.idempotencyKey } : {},
    );
    if (emailResult.ok) succeeded.push("email");
    else failures.push(`email:${emailResult.reason ?? "unknown"}`);
  }

  return {
    userId: target.userId,
    ok: succeeded.length > 0,
    channel: succeeded.length ? succeeded.join("+") : null,
    ...(invalidApnsToken ? { invalidApnsToken: true } : {}),
    ...(invalidWebPushEndpoints.length ? { invalidWebPushEndpoints } : {}),
    ...(failures.length ? { failures } : {}),
  };
}
