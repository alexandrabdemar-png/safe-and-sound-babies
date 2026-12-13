-- Scheduled system checks (both email peaceofminebaby@gmail.com on a
-- failure and save every run to recall_health_checks for the admin page):
--
--   recall-audit   8am + 7pm ET — re-reads CPSC/FDA/extra sources and checks
--                  every recall published today/yesterday is saved and every
--                  matched family was notified.
--   scanner-health 8am ET       — test barcode end to end + each product
--                  database answering + paid fallback keys present.
--
-- pg_cron runs in UTC, so each job fires at both UTC hours that can be the
-- target Eastern hour (EST = UTC-5, EDT = UTC-4); the functions run only on
-- the call that lands on the Eastern hour, so the times hold across DST.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'recall-audit-twice-daily') THEN
    PERFORM cron.unschedule('recall-audit-twice-daily');
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'scanner-health-daily') THEN
    PERFORM cron.unschedule('scanner-health-daily');
  END IF;
END $$;

SELECT cron.schedule(
  'recall-audit-twice-daily',
  '5 12,13,23,0 * * *',
  $$SELECT private.call_edge_function('recall-audit');$$
);

SELECT cron.schedule(
  'scanner-health-daily',
  '0 12,13 * * *',
  $$SELECT private.call_edge_function('scanner-health');$$
);
