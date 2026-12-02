CREATE TABLE public.recall_health_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checked_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN ('pass', 'warn', 'fail')),
  trigger text NOT NULL DEFAULT 'schedule' CHECK (trigger IN ('schedule', 'manual')),
  checks jsonb NOT NULL
);
CREATE INDEX recall_health_checks_checked_at_idx ON public.recall_health_checks (checked_at DESC);

GRANT SELECT ON public.recall_health_checks TO authenticated;
GRANT ALL ON public.recall_health_checks TO service_role;

ALTER TABLE public.recall_health_checks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read recall health checks"
ON public.recall_health_checks FOR SELECT TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE OR REPLACE FUNCTION private.run_recall_health_check(p_trigger text DEFAULT 'schedule')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_checks jsonb := '[]'::jsonb;
  v_status text;
  v_id uuid;
  v_last_scan timestamptz;
  v_products int;
  v_records int;
  v_bad_sources text;
  v_core_down boolean;
  v_weekly int;
  v_undelivered int;
  v_undelivered_families int;
  v_delivered_24h int;
  v_phones int;
BEGIN
  -- 1. Did a recall scan finish recently? (They run every 30 minutes.)
  SELECT finished_at, products_checked, records_fetched
    INTO v_last_scan, v_products, v_records
  FROM public.recall_scan_runs
  WHERE status IN ('success', 'partial') AND finished_at IS NOT NULL
  ORDER BY finished_at DESC
  LIMIT 1;

  v_checks := v_checks || jsonb_build_object(
    'key', 'scan',
    'label', 'Recall scan is running',
    'status', CASE WHEN v_last_scan IS NOT NULL AND v_last_scan > now() - interval '90 minutes' THEN 'pass' ELSE 'fail' END,
    'detail', CASE
      WHEN v_last_scan IS NULL THEN 'No recall scan has ever finished.'
      ELSE format('Last finished scan was %s minutes ago: %s products checked against %s recall notices.',
                  round(extract(epoch FROM now() - v_last_scan) / 60), coalesce(v_products, 0), coalesce(v_records, 0))
    END
  );

  -- 2. Did every recall source answer in the last day?
  SELECT string_agg(source, ', ' ORDER BY source),
         coalesce(bool_or(source IN ('cpsc', 'fda')), false)
    INTO v_bad_sources, v_core_down
  FROM public.recall_source_status
  WHERE source <> '__pipeline__'
    AND (last_success_at IS NULL OR last_success_at < now() - interval '24 hours');

  v_checks := v_checks || jsonb_build_object(
    'key', 'sources',
    'label', 'Recall sources are answering',
    'status', CASE WHEN v_bad_sources IS NULL THEN 'pass' WHEN v_core_down THEN 'fail' ELSE 'warn' END,
    'detail', CASE WHEN v_bad_sources IS NULL
      THEN 'Every recall source answered in the last 24 hours.'
      ELSE 'No successful answer in the last 24 hours from: ' || v_bad_sources || '.' END
  );

  -- 3. Are this week's recalls saved for Recall Radar?
  SELECT count(*) INTO v_weekly
  FROM public.recalls
  WHERE recall_date >= current_date - 7;

  v_checks := v_checks || jsonb_build_object(
    'key', 'weekly',
    'label', 'This week''s recalls are in Recall Radar',
    'status', CASE WHEN v_weekly > 0 THEN 'pass' ELSE 'warn' END,
    'detail', format('%s recalls from the past 7 days are saved for every family''s Recall Radar.', v_weekly)
  );

  -- 4. Was every matched recall delivered to the family?
  SELECT count(*), count(DISTINCT user_id)
    INTO v_undelivered, v_undelivered_families
  FROM public.product_recalls
  WHERE notified_at IS NULL AND acknowledged = false AND created_at < now() - interval '1 hour';

  SELECT count(*) INTO v_delivered_24h
  FROM public.product_recalls
  WHERE notified_at > now() - interval '24 hours';

  v_checks := v_checks || jsonb_build_object(
    'key', 'delivery',
    'label', 'Recall alerts are being delivered',
    'status', CASE WHEN v_undelivered = 0 THEN 'pass' ELSE 'fail' END,
    'detail', CASE WHEN v_undelivered = 0
      THEN format('No undelivered recall alerts. %s delivered in the last 24 hours.', v_delivered_24h)
      ELSE format('%s recall match(es) for %s family(ies) were never delivered by push or email. %s delivered in the last 24 hours.',
                  v_undelivered, v_undelivered_families, v_delivered_24h) END
  );

  -- 5. Can any phone receive a push notification?
  SELECT count(*) INTO v_phones
  FROM public.profiles
  WHERE apns_device_token IS NOT NULL AND apns_device_token <> '';

  v_checks := v_checks || jsonb_build_object(
    'key', 'phones',
    'label', 'Phones are registered for push notifications',
    'status', CASE WHEN v_phones > 0 THEN 'pass' ELSE 'fail' END,
    'detail', format('%s iPhone(s) registered to receive push notifications.', v_phones)
  );

  SELECT CASE
    WHEN bool_or(c->>'status' = 'fail') THEN 'fail'
    WHEN bool_or(c->>'status' = 'warn') THEN 'warn'
    ELSE 'pass' END
    INTO v_status
  FROM jsonb_array_elements(v_checks) c;

  INSERT INTO public.recall_health_checks (status, trigger, checks)
  VALUES (v_status, CASE WHEN p_trigger = 'manual' THEN 'manual' ELSE 'schedule' END, v_checks)
  RETURNING id INTO v_id;

  DELETE FROM public.recall_health_checks WHERE checked_at < now() - interval '90 days';

  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION private.run_recall_health_check(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.run_recall_health_check_now()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Only admins can run the recall system check';
  END IF;
  RETURN private.run_recall_health_check('manual');
END;
$fn$;

REVOKE ALL ON FUNCTION public.run_recall_health_check_now() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_recall_health_check_now() TO authenticated, service_role;