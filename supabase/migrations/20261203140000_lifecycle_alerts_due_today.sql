-- Expiration/replacement notifications now also cover replacement dates
-- (pacifiers, bottles, …) and send a reminder ON the due date itself, not
-- only before it and after it has passed. Allow the new 'today' urgency.
ALTER TABLE public.lifecycle_alerts
  DROP CONSTRAINT IF EXISTS lifecycle_alerts_urgency_check;
ALTER TABLE public.lifecycle_alerts
  ADD CONSTRAINT lifecycle_alerts_urgency_check
  CHECK (urgency IN ('expired', 'today', '7', '30', '90'));
