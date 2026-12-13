import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fetchAppleTransaction } from "@/lib/appleApi.server";
import {
  canClaimAppleTransaction,
  getServiceRoleSupabase,
  transactionToSubscriptionRow,
  type AppleEnv,
} from "@/lib/appleIap.server";

type VerifyResult = { ok: true; plan: "pro" | "free" } | { error: string };

/**
 * Called by the client (AppleIAPPlugin's native purchase flow, see
 * packages/apple-iap) right after StoreKit reports a successful purchase.
 * Deliberately takes only a transactionId, never a client-reported
 * price/plan/status — those are always re-fetched from Apple's own App
 * Store Server API and verified via SignedDataVerifier here, so a
 * compromised or buggy client can't grant itself Pro by simply lying about
 * what StoreKit returned. Mirrors handleWebhook()'s trust model in
 * src/routes/api/public/payments/webhook.ts, where Stripe's signature is
 * what's trusted, never the client.
 */
export const verifyAppleTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { transactionId: string; environment: AppleEnv }) => {
    if (!/^[0-9]+$/.test(data.transactionId)) throw new Error("Invalid transactionId");
    if (data.environment !== "sandbox" && data.environment !== "live") {
      throw new Error("Invalid environment");
    }
    return data;
  })
  .handler(async ({ data, context }): Promise<VerifyResult> => {
    const { userId } = context;
    try {
      // Apple's guidance: App Review buys with a production-signed build in
      // the sandbox, so try the reported environment first and fall back
      // to the other one instead of failing the purchase.
      const order: AppleEnv[] = data.environment === "live" ? ["live", "sandbox"] : ["sandbox", "live"];
      let tx: Awaited<ReturnType<typeof fetchAppleTransaction>> | null = null;
      let lastErr: unknown = null;
      for (const env of order) {
        try {
          tx = await fetchAppleTransaction(data.transactionId, env);
          break;
        } catch (e) {
          lastErr = e;
          console.error(`[apple-iap] verify failed in ${env}:`, e);
        }
      }
      if (!tx) throw lastErr instanceof Error ? lastErr : new Error("Could not verify purchase with Apple");

      // A purchase made in the app carries the buyer's user id as
      // appAccountToken (AppleIAPPlugin.swift's purchase() requires it).
      // Transaction ids are numeric and not secret, so a token-less
      // transaction is accepted only for an Apple offer code redemption
      // that no other account has claimed: see canClaimAppleTransaction.
      const admin = getServiceRoleSupabase();
      let existingOwnerId: string | null = null;
      if (tx.originalTransactionId) {
        const { data: existing, error: existingError } = await admin
          .from("subscriptions")
          .select("user_id")
          .eq("apple_original_transaction_id", tx.originalTransactionId)
          .maybeSingle();
        if (existingError) throw new Error(existingError.message);
        existingOwnerId = (existing as { user_id: string } | null)?.user_id ?? null;
      }
      if (!canClaimAppleTransaction(tx, userId, existingOwnerId)) {
        throw new Error("This transaction does not belong to the signed-in account");
      }

      const row = transactionToSubscriptionRow(userId, tx);
      const { error } = await admin
        .from("subscriptions")
        .upsert(row as never, { onConflict: "apple_original_transaction_id" });
      if (error) throw new Error(error.message);

      return { ok: true, plan: row.plan };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Could not verify purchase" };
    }
  });
