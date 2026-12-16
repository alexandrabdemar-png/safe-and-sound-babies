CREATE TABLE IF NOT EXISTS public.user_notification_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  recalls_enabled boolean NOT NULL DEFAULT true,
  replacement_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_notification_settings TO authenticated;
GRANT ALL ON public.user_notification_settings TO service_role;
ALTER TABLE public.user_notification_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own notification settings" ON public.user_notification_settings;
CREATE POLICY "Users manage own notification settings"
  ON public.user_notification_settings
  FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);