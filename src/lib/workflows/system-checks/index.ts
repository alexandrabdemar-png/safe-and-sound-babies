import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { callBackendFunction } from "@/lib/systemJobs.server";

export const systemChecks = createWorkflow({
  id: "system-checks",
  version: "v1",
  description: "Tests recalls, the barcode scanner and reminders, and saves the results to the test log.",
}).handler(async (ctx) => {
  const [recalls, scanner, reminders] = await Promise.all([
    ctx.step("check-recalls", () => callBackendFunction("recall-audit"), {
      timeout: 180000,
      meta: { title: "Check recalls", description: "Compares saved recalls with the official sources." },
    }),
    ctx.step("check-scanner", () => callBackendFunction("scanner-health"), {
      timeout: 180000,
      meta: { title: "Check the barcode scanner", description: "Looks up a test barcode and each product database." },
    }),
    ctx.step("check-reminders", () => callBackendFunction("reminders-health"), {
      timeout: 180000,
      meta: { title: "Check reminders and push", description: "Checks that reminders and alerts are being delivered." },
    }),
  ]);
  return { recalls: recalls.summary, scanner: scanner.summary, reminders: reminders.summary };
});
