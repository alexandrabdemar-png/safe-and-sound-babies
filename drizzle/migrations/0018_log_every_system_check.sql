ALTER TABLE public.recall_health_checks DROP CONSTRAINT IF EXISTS recall_health_checks_trigger_check;
ALTER TABLE public.recall_health_checks ADD CONSTRAINT recall_health_checks_trigger_check
  CHECK (trigger IN ('schedule','manual','independent_audit','scanner_check','reminders_check','feature_test','product_finder'));