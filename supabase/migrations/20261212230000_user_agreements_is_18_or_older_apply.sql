-- Re-applies 20260813000000_user_agreements_age_verification.sql, which never
-- reached the live database: user_agreements has no is_18_or_older column
-- (see src/integrations/supabase/types.ts), so legal-consent.tsx falls back to
-- inserting without it and the 18+ attestation is silently dropped.
-- Idempotent, so it is safe where the earlier migration did run.
ALTER TABLE public.user_agreements
  ADD COLUMN IF NOT EXISTS is_18_or_older boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.user_agreements.is_18_or_older IS
  'User checked the separate "I am 18 or older" box when accepting this terms_version.';

-- Make PostgREST see the new column immediately instead of after its next
-- schema-cache refresh.
NOTIFY pgrst, 'reload schema';
