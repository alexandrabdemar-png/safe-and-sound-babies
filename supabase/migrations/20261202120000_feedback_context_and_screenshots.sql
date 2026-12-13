-- In-app feedback v2 (src/components/FeedbackSheet.tsx → submit-feedback).
--
-- Adds the structured fields the new sheet sends so feedback can be triaged
-- from the table as well as the inbox:
--   category          bug | safety_data | idea | other
--   context           device/app details the parent agreed to include
--   ok_to_contact     whether the parent is happy for us to reply
--   screenshot_count  how many screenshots were emailed (the images
--                     themselves are emailed only, never stored)
--   emailed           whether the copy to the support inbox went through,
--                     so undelivered feedback can be found here
--
-- `type` stays for older rows/queries; new rows get the category in it too.
ALTER TABLE public.feedback
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS context JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ok_to_contact BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS screenshot_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS emailed BOOLEAN;

UPDATE public.feedback
SET category = CASE type
  WHEN 'Bug report' THEN 'bug'
  WHEN 'Something isn''t working' THEN 'bug'
  WHEN 'Feature request' THEN 'idea'
  ELSE 'other'
END
WHERE category IS NULL;

ALTER TABLE public.feedback
  ADD CONSTRAINT feedback_category_check
  CHECK (category IS NULL OR category IN ('bug', 'safety_data', 'idea', 'other'));

-- Backs submit-feedback's per-user hourly limit.
CREATE INDEX IF NOT EXISTS feedback_user_created_idx
  ON public.feedback (user_id, created_at DESC);
