// Supabase Edge Function: reminders-health
//
// Daily 8am ET check that every product families added has its size-up and
// replacement guidelines and dates, that every product coming due has a
// replacement reminder, that every recall / replacement alert was delivered,
// and that push notifications are configured and reaching iPhones. Logic:
// _shared/remindersHealth.ts. Saved to recall_health_checks (trigger
// "reminders_check") and emailed to the team when anything needs a look.
import "../_shared/appEmail.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { evaluateRemindersHealth, type HealthProduct } from "../_shared/remindersHealth.ts";
import { hasAnyProSubscription, type SubscriptionRow } from "../_shared/subscription.ts";
import { PAYWALL_DISABLED } from "../_shared/paywallConfig.ts";
import { emailCheckAlert } from "../_shared/checkAlert.ts";
import { easternHour } from "../_shared/easternTime.ts";

const PAGE = 1000;

// deno-lint-ignore no-explicit-any
async function all<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

Deno.serve(async (req) => {
  if (req.method === "POST" && easternHour(new Date()) !== 8) {
    return new Response(JSON.stringify({ skipped: true }), { headers: { "Content-Type": "application/json" } });
  }
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();

  try {
    type P = {
      id: string; user_id: string; name: string; child_id: string | null; product_type: string | null;
      expiration_date: string | null; replace_at: string | null; predicted_replacement_date: string | null;
      added_at: string | null; recalled: boolean;
    };
    const products = await all<P>((a, b) =>
      supabase
        .from("products")
        .select("id, user_id, name, child_id, product_type, recalled, expiration_date, replace_at, predicted_replacement_date, added_at")
        .range(a, b),
    );
    const guidelines = await all<{ product_id: string; replacement_interval_months: number | null }>((a, b) =>
      supabase.from("product_guidelines").select("product_id, replacement_interval_months").range(a, b),
    );
    const subs = await all<SubscriptionRow & { user_id: string }>((a, b) =>
      supabase.from("subscriptions").select("user_id, plan, status, current_period_end").range(a, b),
    );
    const done = await all<{ rule_id: string }>((a, b) =>
      supabase.from("insight_dismissals").select("rule_id").like("rule_id", "replace:%").eq("action", "done").range(a, b),
    );
    const lifecycle = await all<{ product_id: string; urgency: string; user_id: string; created_at: string; notified_at: string | null; notification_channel: string | null }>((a, b) =>
      supabase.from("lifecycle_alerts").select("product_id, urgency, user_id, created_at, notified_at, notification_channel").range(a, b),
    );
    const recallMatches = await all<{ user_id: string; created_at: string; notified_at: string | null; notification_channel: string | null }>((a, b) =>
      supabase.from("product_recalls").select("user_id, created_at, notified_at, notification_channel").eq("not_applicable", false).gte("created_at", weekAgo).range(a, b),
    );
    const settings = await all<{ user_id: string; recalls_enabled: boolean; replacement_enabled: boolean }>((a, b) =>
      supabase.from("user_notification_settings").select("user_id, recalls_enabled, replacement_enabled").range(a, b),
    );
    const devices = await all<{ user_id: string }>((a, b) =>
      supabase.from("profiles").select("user_id").not("apns_device_token", "is", null).range(a, b),
    );

    const subsByUser = new Map<string, SubscriptionRow[]>();
    for (const s of subs) subsByUser.set(s.user_id, [...(subsByUser.get(s.user_id) ?? []), s]);
    const isPro = (uid: string) => PAYWALL_DISABLED || hasAnyProSubscription(subsByUser.get(uid) ?? []);
    const intervalByProduct = new Map(guidelines.map((g) => [g.product_id, g.replacement_interval_months]));
    const doneIds = new Set(done.map((d) => d.rule_id.slice("replace:".length)));

    const healthProducts: HealthProduct[] = products.map((p) => ({
      id: p.id,
      user_id: p.user_id,
      name: p.name,
      child_id: p.child_id,
      product_type: (p.product_type ?? "other") as HealthProduct["product_type"],
      raw_product_type: p.product_type,
      expiration_date: p.expiration_date,
      replace_at: p.replace_at,
      predicted_replacement_date: p.predicted_replacement_date,
      added_at: p.added_at,
      is_pro_owner: isPro(p.user_id),
      has_guideline: intervalByProduct.has(p.id),
      guideline_interval_months: intervalByProduct.get(p.id) ?? null,
      // Recalled products get their recall alert instead of a replacement reminder.
      marked_done: doneIds.has(p.id) || p.recalled,
    }));

    const result = evaluateRemindersHealth({
      now,
      products: healthProducts,
      lifecycleKeys: new Set(lifecycle.map((l) => `${l.product_id}:${l.urgency}`)),
      recentAlerts: [
        ...recallMatches.map((r) => ({ kind: "recall" as const, ...r })),
        ...lifecycle
          .filter((l) => l.created_at >= weekAgo)
          .map((l) => ({ kind: "replacement" as const, user_id: l.user_id, created_at: l.created_at, notified_at: l.notified_at, notification_channel: l.notification_channel })),
      ],
      recallsOff: new Set(settings.filter((s) => s.recalls_enabled === false).map((s) => s.user_id)),
      replacementsOff: new Set(settings.filter((s) => s.replacement_enabled === false).map((s) => s.user_id)),
      usersWithDevice: new Set(devices.map((d) => d.user_id)),
      apnsConfigured: Boolean(
        Deno.env.get("APNS_KEY_ID") && Deno.env.get("APNS_TEAM_ID") &&
          (Deno.env.get("APNS_KEY_P8") ?? Deno.env.get("APNS_PRIVATE_KEY")),
      ),
    });

    const { error } = await supabase.from("recall_health_checks").insert({
      status: result.status,
      trigger: "reminders_check",
      checks: result.checks,
    });
    if (error) console.warn("[reminders-health] could not save result:", error.message);
    if (result.status !== "pass") await emailCheckAlert("Reminders & push", result.status, result.checks);

    return new Response(JSON.stringify(result, null, 2), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await emailCheckAlert("Reminders & push", "fail", [
      { key: "run", label: "The reminders check itself ran", status: "fail", detail: message.slice(0, 300) },
    ]);
    return new Response(JSON.stringify({ status: "fail", error: message }), { status: 500 });
  }
});
