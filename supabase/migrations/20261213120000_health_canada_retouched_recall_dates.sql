-- Health Canada's feed only has "Last updated", and on 2026-12-08 Transport
-- Canada re-touched a batch of old (2024–2025) car-seat recalls, which the
-- scan saved as new recalls dated that day — so Recall Radar listed them as
-- this week's recalls. The scan no longer does that
-- (healthCanadaRecallDate in supabase/functions/_shared/allRecallSources.ts);
-- this clears the dates already saved, so the rows leave the weekly feed but
-- stay available for matching families' products.
UPDATE public.recalls
SET recall_date = NULL
WHERE source = 'health_canada'
  AND recall_date IS NOT NULL
  AND title ~* '^Transport Canada Recall\s*-\s*\d{4}'
  AND substring(title FROM '(?i)Recall\s*-\s*(\d{4})') < to_char(recall_date, 'YYYY');
