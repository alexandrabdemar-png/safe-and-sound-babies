import { logError, sanitizeError } from "@/lib/sanitize-error";
import { createFileRoute } from "@tanstack/react-router";

// App Store Server Notifications V2 (renewals, refunds, expirations) for both
// Production and Sandbox land here. See src/lib/appleWebhook.server.ts for
// the trust model: the body only tells us which subscription to re-check with
// Apple; nothing from the body itself is saved.
const MAX_BODY_BYTES = 200_000;

export const Route = createFileRoute("/api/public/payments/apple-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const text = await request.text();
          if (text.length > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
          let body: unknown;
          try {
            body = JSON.parse(text);
          } catch {
            return Response.json({ error: "invalid JSON" }, { status: 400 });
          }

          const [{ handleAppleWebhook }, { fetchAppleSubscriptionStatus }, { getServiceRoleSupabase }] =
            await Promise.all([
              import("@/lib/appleWebhook.server"),
              import("@/lib/appleApi.server"),
              import("@/lib/appleIap.server"),
            ]);
          const result = await handleAppleWebhook(body, {
            lookup: fetchAppleSubscriptionStatus,
            upsert: async (row) => {
              const { error } = await getServiceRoleSupabase()
                .from("subscriptions")
                .upsert(row as never, { onConflict: "apple_original_transaction_id" });
              if (error) throw new Error(error.message);
            },
          });
          if (result.status !== 200) logError("[apple-webhook] rejected:", result.body["error"]);
          return Response.json(result.body, { status: result.status });
        } catch (e) {
          // Real failure (Apple or the database unreachable): non-200 so Apple retries.
          logError("[apple-webhook] error:", sanitizeError(e));
          return new Response("Webhook error", { status: 500 });
        }
      },
    },
  },
});
