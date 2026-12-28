import { createWorkflow } from "@lovable.dev/workflows-sdk";
import { callBackendFunction } from "@/lib/systemJobs.server";

export const replacementReminders = createWorkflow({
  id: "replacement-reminders",
  version: "v1",
  description: "Reminds parents about products that are due for replacement or about to expire.",
}).handler(async (ctx) => {
  const result = await ctx.step("send-reminders", () => callBackendFunction("scheduled-expiration-check"), {
    timeout: 180000,
    meta: {
      title: "Send replacement reminders",
      description: "Sends each parent one phone alert, or an email, about products newly due for replacement.",
    },
  });
  return { result: result.summary };
});
