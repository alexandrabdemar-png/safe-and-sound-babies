// The one list of what Peace of Mine Pro unlocks. Every screen that
// describes Pro reads from here so the app never promises something the
// plan does not gate (or forgets something it does).
export const NEW_PRO_FEATURE = "Identify gear from a photo — no barcode needed";

export const PRO_FEATURES = [
  NEW_PRO_FEATURE,
  "Barcode scanner for products and packaged foods",
  "Full ingredient lists from scanned food packages",
  "Receipt import from a photo",
  "AI replacement and safety guidance for each product",
  "Full safety checklist for every milestone",
  "Custom bottle reminder timing",
  "Share access with a co-parent or caregiver",
  "Multiple children",
  "Export & backup your data",
] as const;

export const FREE_FEATURES = [
  "Product recall alerts (with push notifications)",
  "Replacement reminders",
  "Track unlimited baby products",
  "Manual product entry",
  "All safety notifications",
  "Milestone logging with the key safety step for each one",
] as const;

/** One sentence for FAQs and prompts. */
export const PRO_SUMMARY =
  "Pro adds the barcode and food-package scanner, photo identification, receipt import, AI replacement guidance for each product, the full safety checklist for every milestone, custom bottle reminders, caregiver sharing, multiple children, and data export.";
