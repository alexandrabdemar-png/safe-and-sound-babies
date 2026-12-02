CREATE OR REPLACE FUNCTION private.recall_health_devices_check()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_phones int;
  v_browsers int := 0;
BEGIN
  SELECT count(*) INTO v_phones FROM public.profiles
  WHERE apns_device_token IS NOT NULL AND apns_device_token <> '';
  IF to_regclass('public.web_push_subscriptions') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.web_push_subscriptions' INTO v_browsers;
  END IF;
  RETURN jsonb_build_object(
    'key', 'phones',
    'label', 'Devices are registered for push notifications',
    'status', CASE WHEN v_phones + v_browsers > 0 THEN 'pass' ELSE 'fail' END,
    'detail', format('%s iPhone(s) and %s browser(s) are registered to receive push notifications.', v_phones, v_browsers)
  );
END;
$fn$;
REVOKE ALL ON FUNCTION private.recall_health_devices_check() FROM PUBLIC, anon, authenticated;