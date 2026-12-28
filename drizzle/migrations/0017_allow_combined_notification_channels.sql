ALTER TABLE public.product_recalls DROP CONSTRAINT IF EXISTS product_recalls_notification_channel_check;
ALTER TABLE public.product_recalls ADD CONSTRAINT product_recalls_notification_channel_check
  CHECK (notification_channel IS NULL OR notification_channel ~ '^(push|web_push|email)(\+(push|web_push|email))*$');
ALTER TABLE public.lifecycle_alerts DROP CONSTRAINT IF EXISTS lifecycle_alerts_notification_channel_check;
ALTER TABLE public.lifecycle_alerts ADD CONSTRAINT lifecycle_alerts_notification_channel_check
  CHECK (notification_channel IS NULL OR notification_channel ~ '^(push|web_push|email)(\+(push|web_push|email))*$');