CREATE TABLE public.feedback (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID,
 type TEXT NOT NULL,
 message TEXT NOT NULL,
 app_version TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 category TEXT,
 context JSONB NOT NULL DEFAULT '{}'::jsonb,
 ok_to_contact BOOLEAN NOT NULL DEFAULT true,
 screenshot_count INTEGER NOT NULL DEFAULT 0,
 emailed BOOLEAN,
 CONSTRAINT feedback_category_check CHECK (category IS NULL OR category IN ('bug', 'safety_data', 'idea', 'other'))
);
GRANT INSERT ON public.feedback TO authenticated;
GRANT ALL ON public.feedback TO service_role;
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can submit feedback" ON public.feedback FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE INDEX feedback_user_created_idx ON public.feedback (user_id, created_at DESC);
COMMENT ON TABLE public.feedback IS 'Private support mailbox: submit-feedback saves messages and email delivery outcomes; screenshots are emailed only.';
NOTIFY pgrst, 'reload schema';