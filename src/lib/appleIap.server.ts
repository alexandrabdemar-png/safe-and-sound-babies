import { createClient } from "@supabase/supabase-js";

// The fields this app reads from an Apple transaction. Declared here instead
// of imported from @apple/app-store-server-library: that library crashes the
// server runtime ("Disallowed operation called within global scope"), so it
// is not installed and nothing may import it. Apple is called directly with
// Web Crypto in appleApi.server.ts.
export type AppleTransaction = {
  originalTransactionId?: string;
  transactionId?: string;
  productId?: string;
  bundleId?: string;
  appAccountToken?: string;
  /** 1 intro, 2 promotional, 3 offer code, 4 win-back. */
  offerType?: number;
  expiresDate?: number;
  revocationDate?: number;
  environment?: string;
};

// subscriptions' RLS only grants `authenticated` a SELECT policy (writes
// are service_role-only, see 20260610120000_rls_audit_and_fixes.sql) —
// the same reason the Stripe webhook handler
// (src/routes/api/public/payments/webhook.ts) uses its own service-role
// client rather than the per-request, user-scoped one requireSupabaseAuth
// provides. Both the Apple purchase-verification endpoint and the Apple
// webhook need to write regardless of which user (or no user, for the
// webhook) is making the request, so both use this instead.
let _supabase: ReturnType<typeof createClient> | null = null;
export function getServiceRoleSupabase() {
  if (!_supabase) {
    _supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  }
  return _supabase;
}

// Mirrors StripeEnv (src/lib/stripe.server.ts) — the app already has one
// sandbox/live vocabulary for payments; Apple gets the same one rather
// than introducing a second. A subscriptions row's own `environment`
// column is what useSubscription()/computeIsPro() filter on, so an
// Apple-originated row must be tagged the same way a Stripe one would be
// for the same build.
export type AppleEnv = "sandbox" | "live";

export type AppleSubscriptionRow = {
  user_id: string;
  payment_provider: "apple";
  apple_original_transaction_id: string;
  apple_transaction_id: string;
  product_id: string;
  plan: "pro" | "free";
  status: string;
  current_period_end: string | null;
  environment: AppleEnv;
  cancel_at_period_end: boolean;
  updated_at: string;
};

/**
 * Single source of truth for turning a verified, decoded Apple transaction
 * into the row shape the rest of the app already reads
 * (computeIsPro/useSubscription in src/lib/isPro.ts and
 * src/hooks/useSubscription.ts) — mirrors what
 * handleSubscriptionUpdated() does for Stripe in
 * src/routes/api/public/payments/webhook.ts. Never trust a
 * client-reported plan/status directly: this only ever runs on a
 * transaction returned by Apple's App Store Server API itself (see
 * appleApi.server.ts), never on data a client or webhook body supplied.
 */
export function transactionToSubscriptionRow(
  userId: string,
  tx: AppleTransaction,
  opts: { revoked?: boolean } = {},
): AppleSubscriptionRow {
  if (!tx.originalTransactionId) throw new Error("Apple transaction missing originalTransactionId");
  if (!tx.transactionId) throw new Error("Apple transaction missing transactionId");
  if (!tx.productId) throw new Error("Apple transaction missing productId");

  const expiresAt = tx.expiresDate ? new Date(tx.expiresDate) : null;
  const stillInPeriod = !!expiresAt && expiresAt.getTime() > Date.now();
  const revoked = !!opts.revoked || !!tx.revocationDate;
  const plan: "pro" | "free" = !revoked && stillInPeriod ? "pro" : "free";
  // "Sandbox" is the literal value Apple sends for sandbox transactions.
  const environment: AppleEnv = tx.environment === "Sandbox" ? "sandbox" : "live";

  return {
    user_id: userId,
    payment_provider: "apple",
    apple_original_transaction_id: tx.originalTransactionId,
    apple_transaction_id: tx.transactionId,
    product_id: tx.productId,
    plan,
    status: revoked ? "canceled" : stillInPeriod ? "active" : "expired",
    current_period_end: expiresAt ? expiresAt.toISOString() : null,
    environment,
    cancel_at_period_end: revoked,
    updated_at: new Date().toISOString(),
  };
}

/** Apple's offerType for a subscription started with an offer code. */
export const APPLE_OFFER_TYPE_CODE = 3;

/**
 * Decides whether the signed-in user may attach this Apple transaction to
 * their account. A purchase made in the app carries the buyer's user id as
 * appAccountToken and must match. A transaction with no token is accepted
 * only when it was started with an Apple offer code (redeemed in the App
 * Store, so the app never got to attach a token) and no other account has
 * claimed that subscription, or when this user already owns the row (a
 * later renewal of a subscription they claimed).
 */
export function canClaimAppleTransaction(
  tx: Pick<AppleTransaction, "appAccountToken" | "offerType">,
  userId: string,
  existingOwnerId: string | null,
): boolean {
  if (existingOwnerId && existingOwnerId !== userId) return false;
  if (tx.appAccountToken) return tx.appAccountToken === userId;
  if (existingOwnerId === userId) return true;
  return tx.offerType === APPLE_OFFER_TYPE_CODE;
}
