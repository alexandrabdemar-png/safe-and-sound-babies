import { decodeJwsPayload, type AppleSubscriptionStatus } from "./appleApi.server";
import { transactionToSubscriptionRow, type AppleEnv, type AppleSubscriptionRow } from "./appleIap.server";

// App Store Server Notifications V2 handler.
//
// The URL is public, so the notification body is treated as a hint only: it
// is decoded just far enough to learn which subscription changed, then Apple
// is asked directly (App Store Server API, authenticated with our own key)
// for that subscription's real state. Only Apple's answer is saved. A forged
// body can therefore at most trigger a refresh of true data — it can neither
// grant nor remove Pro, and its claimed notification type is never trusted.

export type AppleWebhookDeps = {
  /** Apple's answer for this subscription in one environment; null = not found there. */
  lookup: (originalTransactionId: string, env: AppleEnv) => Promise<AppleSubscriptionStatus | null>;
  upsert: (row: AppleSubscriptionRow) => Promise<void>;
  log?: (line: string) => void;
};

export type AppleWebhookResult = { status: number; body: Record<string, unknown> };

const reject = (reason: string): AppleWebhookResult => ({ status: 400, body: { error: reason } });
const done = (extra: Record<string, unknown> = {}): AppleWebhookResult => ({
  status: 200,
  body: { received: true, ...extra },
});

// Apple status 2 = expired, 5 = revoked (refunded or family sharing removed).
const ENDED_STATUSES = new Set([2, 5]);

export async function handleAppleWebhook(body: unknown, deps: AppleWebhookDeps): Promise<AppleWebhookResult> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const signedPayload = (body as { signedPayload?: unknown } | null)?.signedPayload;
  if (typeof signedPayload !== "string") return reject("missing signedPayload");

  let type = "UNKNOWN";
  let originalTransactionId: string | undefined;
  try {
    const notification = decodeJwsPayload<{
      notificationType?: unknown;
      data?: { signedTransactionInfo?: unknown } | null;
    }>(signedPayload);
    if (!notification || typeof notification !== "object") return reject("malformed payload");
    // Logged only, restricted to Apple's naming shape so it cannot inject log text.
    if (typeof notification.notificationType === "string" && /^[A-Z_]{1,40}$/.test(notification.notificationType)) {
      type = notification.notificationType;
    }
    const signedTx = notification.data?.signedTransactionInfo;
    if (typeof signedTx !== "string") {
      // TEST and other notifications without a transaction: nothing to save.
      log(`[apple-webhook] ok type=${type} (no transaction, nothing saved)`);
      return done({ ignored: "no transaction" });
    }
    const hinted = decodeJwsPayload<{ originalTransactionId?: unknown }>(signedTx);
    if (typeof hinted?.originalTransactionId === "string") originalTransactionId = hinted.originalTransactionId;
  } catch {
    return reject("malformed payload");
  }
  if (!originalTransactionId || !/^[0-9]{1,32}$/.test(originalTransactionId)) {
    return reject("malformed transaction");
  }

  // Production first, then sandbox (TestFlight and App Review use sandbox).
  let found: AppleSubscriptionStatus | null = null;
  let lookupError: unknown = null;
  for (const env of ["live", "sandbox"] as const) {
    try {
      found = await deps.lookup(originalTransactionId, env);
      if (found) break;
    } catch (e) {
      lookupError = e;
    }
  }
  if (!found) {
    // A lookup that failed (rather than "not found") is worth Apple retrying.
    if (lookupError) throw lookupError;
    return reject("unknown transaction");
  }

  const { tx, status } = found;
  if (tx.originalTransactionId !== originalTransactionId) return reject("transaction mismatch");
  if (!tx.appAccountToken) {
    // Every purchase made through this app carries the buyer's user id.
    log(`[apple-webhook] ok type=${type} (no appAccountToken, nothing saved)`);
    return done({ ignored: "no appAccountToken" });
  }

  const row = transactionToSubscriptionRow(tx.appAccountToken, tx, { revoked: ENDED_STATUSES.has(status) });
  await deps.upsert(row);
  log(`[apple-webhook] ok type=${type} env=${row.environment} plan=${row.plan} status=${row.status} saved`);
  return done();
}
