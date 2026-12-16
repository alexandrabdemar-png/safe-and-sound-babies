// Supabase Edge Function: scanner-health
//
// Daily barcode-scanner check, run at 8am ET by pg_cron (see
// migrations/20261213130000_daily_system_checks.sql). Logic and what it checks:
// _shared/scannerHealth.ts. Saves each run to `recall_health_checks`
// (trigger "scanner_check") so it appears on the admin System check page,
// and emails the team when anything fails or warns.
import "../_shared/appEmail.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { runScannerHealth } from "../_shared/scannerHealth.ts";
import { emailCheckAlert } from "../_shared/checkAlert.ts";
import { easternHour } from "../_shared/easternTime.ts";

Deno.serve(async (req) => {
  // Called by pg_cron (POST) at both UTC hours that can be 8am Eastern; only
  // the one that is 8am ET runs. A manual GET always runs.
  if (req.method === "POST" && easternHour(new Date()) !== 8) {
    return new Response(JSON.stringify({ skipped: true }), { headers: { "Content-Type": "application/json" } });
  }
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const result = await runScannerHealth(fetch, {
    goUpcApiKey: Deno.env.get("GO_UPC_API_KEY") || undefined,
    barcodeLookupApiKey: Deno.env.get("BARCODE_LOOKUP_API_KEY") || undefined,
  });

  const { error } = await supabase.from("recall_health_checks").insert({
    status: result.status,
    trigger: "scanner_check",
    checks: result.checks,
  });
  if (error) console.warn("[scanner-health] could not save result:", error.message);

  if (result.status !== "pass") await emailCheckAlert("Barcode scanner", result.status, result.checks);

  return new Response(JSON.stringify(result, null, 2), {
    headers: { "Content-Type": "application/json" },
  });
});
