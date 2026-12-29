// Calls one of the app's own backend functions from a scheduled workflow.
export async function callBackendFunction(name: string): Promise<{ ok: true; summary: string }> {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Backend address is not configured");
  const res = await fetch(`${url}/functions/v1/${name}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${name} answered ${res.status}: ${body.slice(0, 200)}`);
  const parsed = JSON.parse(body) as { status?: string; notified?: number };
  return { ok: true, summary: parsed.status ?? `${parsed.notified ?? 0} sent` };
}
