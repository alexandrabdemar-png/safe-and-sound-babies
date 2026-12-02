# Project rules

- Apple subscription discovery uses the local apple-iap package constants and requires a matching StoreKit product before enabling purchase; unavailable native products must never fall back to web checkout or fabricated prices.
- The iOS sync workflow runs a native purchase preflight against generated registration and dependencies because publishing hosted code cannot add a plugin to an existing iPhone binary.- Apple purchase rows are upserted on a full UNIQUE constraint on apple_original_transaction_id (never a partial index — ON CONFLICT cannot match it), and the client counts Apple rows in any environment because App Review buys in sandbox.
- Detect the iPhone app with src/lib/isNativeApp.ts (multiple signals), not window.Capacitor alone — a missing bridge previously dropped app users onto the marketing page.
- Home and Recall Radar derive pending counts and lists from the same user-scoped Query cache, including dismissals, to avoid divergent safety summaries.
- Bound browser requests and router pending screens centrally, with page-specific no-child/error handling, so stalled requests cannot strand a family on a spinner.
- All server-side Apple calls (purchase verification and the App Store notifications webhook) use the App Store Server API directly with Web Crypto (src/lib/appleApi.server.ts); @apple/app-store-server-library is uninstalled and must not be imported, even dynamically — it crashes the server runtime with "Disallowed operation called within global scope".
- The Apple webhook (src/lib/appleWebhook.server.ts) reads only originalTransactionId from the public request body, then saves what Apple's subscription-status API returns; notification type and other body fields are never trusted, because anyone can POST to that URL.
