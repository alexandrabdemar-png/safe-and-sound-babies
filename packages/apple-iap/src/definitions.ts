import type { PluginListenerHandle } from "@capacitor/core";

/**
 * Must exactly match the two auto-renewable subscription product ids
 * created in App Store Connect (Monetization → Subscriptions), both inside
 * the same subscription group — StoreKit looks products up by this string.
 * getProduct()/purchase() default to the monthly id but accept either via
 * their optional productId parameter (see pricing.tsx's monthly/yearly
 * toggle).
 */
export const APPLE_PRO_MONTHLY_PRODUCT_ID = "monthlyplan";
export const APPLE_PRO_ANNUAL_PRODUCT_ID = "annualplan";

export type AppleIAPEnvironment = "sandbox" | "live";

export type AppleProduct = {
  id: string;
  displayName: string;
  description: string;
  /** Numeric price, e.g. 3.33 — for display fallback only; prefer displayPrice. */
  price: number;
  /** Apple's own locale-formatted price string, e.g. "$3.33". */
  displayPrice: string;
  /**
   * The product's introductory offer as configured in App Store Connect,
   * and whether the current Apple ID can still redeem it. Absent when no
   * offer is configured, or on app builds older than November 2026 (whose
   * native plugin doesn't report it) — the UI then advertises no trial.
   */
  introOffer?: AppleIntroOffer;
};

export type AppleIntroOffer = {
  paymentMode: "freeTrial" | "payAsYouGo" | "payUpFront" | "other";
  periodValue: number;
  periodUnit: "day" | "week" | "month" | "year";
  periodCount: number;
  displayPrice: string;
  eligible: boolean;
};

export type AppleTransactionResult = {
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  environment: AppleIAPEnvironment;
};

export interface AppleIAPPlugin {
  /** Fetches App Store Connect metadata (price, display name) for a Pro
   * subscription product — monthly by default, or whichever productId is
   * passed. Rejects if StoreKit can't reach the App Store or the product
   * isn't found (e.g. it hasn't been created yet, or isn't in the "Ready
   * to Submit"/approved state App Store Connect requires before it's
   * purchasable, even in sandbox). */
  getProduct(options?: { productId?: string }): Promise<AppleProduct>;

  /**
   * Starts a StoreKit purchase sheet for the Pro subscription.
   * appAccountToken must be the signed-in Supabase user's own id (a UUID) —
   * StoreKit attaches it to the transaction and Apple echoes it back on
   * every future transaction/notification for this subscription, which is
   * how the server (verifyAppleTransaction, apple-webhook) knows which
   * account to credit without trusting anything else the client reports.
   * Resolves once StoreKit finishes the transaction locally; the caller
   * still needs to report transactionId+environment to the server
   * (verifyAppleTransaction) before treating the purchase as confirmed,
   * since server-side re-verification against Apple is what actually
   * grants the entitlement.
   */
  purchase(options: { appAccountToken: string; productId?: string }): Promise<AppleTransactionResult>;

  /** Re-syncs with the App Store and returns every currently-entitled
   * transaction for the signed-in Apple ID — used by "Restore purchases"
   * and to recover a purchase that succeeded but never made it to the
   * server (e.g. the app was killed mid-purchase). */
  restorePurchases(): Promise<{ transactions: AppleTransactionResult[] }>;

  /** Opens Apple's "Redeem Code" sheet for an offer code created in App
   * Store Connect, then resolves with every currently-entitled
   * transaction (reported to the server like restorePurchases). Apple
   * handles the code itself. App builds from before December 2026 don't
   * have this method and reject with code "UNIMPLEMENTED". */
  presentCodeRedemption(): Promise<{ transactions: AppleTransactionResult[] }>;

  /** Fires for a transaction StoreKit becomes aware of outside a direct
   * purchase() call — most importantly renewals, but also a purchase
   * resolved after being pending (e.g. Ask to Buy approval) or one made on
   * another of the user's devices. The listener should report
   * transactionId+environment to verifyAppleTransaction the same way a
   * fresh purchase() result is reported. */
  addListener(
    eventName: "transactionUpdate",
    listenerFunc: (data: AppleTransactionResult) => void,
  ): Promise<PluginListenerHandle>;

  removeAllListeners(): Promise<void>;
}
