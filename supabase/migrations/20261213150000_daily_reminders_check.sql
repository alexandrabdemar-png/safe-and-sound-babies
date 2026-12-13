-- reminders-health, 8:10am ET daily: every product has size-up/replacement
-- guidelines and dates, every product coming due has a replacement
-- reminder, every recall/replacement alert was delivered, and push
-- notifications are configured and reaching iPhones. Emails
-- peaceofminebaby@gmail.com when anything needs a look. Fires at both UTC
-- hours that can be 8am Eastern; the function runs only on the 8am ET one.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'reminders-health-daily') THEN
    PERFORM cron.unschedule('reminders-health-daily');
  END IF;
END $$;

SELECT cron.schedule(
  'reminders-health-daily',
  '10 12,13 * * *',
  $$SELECT private.call_edge_function('reminders-health');$$
);
