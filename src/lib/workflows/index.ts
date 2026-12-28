import { daily, defineSchedule, registerWorkflows, weekly } from "@lovable.dev/workflows-sdk";
import { newProducts } from "./new-products";
import { replacementReminders } from "./replacement-reminders";
import { systemChecks } from "./system-checks";

const timeZone = "America/New_York";

export default registerWorkflows({
  workflows: [newProducts, systemChecks, replacementReminders],
  triggers: [
    defineSchedule({ id: "new-products-weekly", workflow: newProducts, cadence: weekly({ on: ["mon"], at: [6] }), timeZone, input: {} }),
    defineSchedule({ id: "system-checks-twice-daily", workflow: systemChecks, cadence: daily({ at: [8, 20] }), timeZone, input: {} }),
    defineSchedule({ id: "replacement-reminders-daily", workflow: replacementReminders, cadence: daily({ at: [10] }), timeZone, input: {} }),
  ],
});
