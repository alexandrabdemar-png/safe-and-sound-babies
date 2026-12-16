-- Food recalls name specific lots with a best-by date, so a recall more than
-- a year old can't apply to food a family logged recently. The scan used to
-- match them anyway (openFDA's search returns recalls back to 2012) — a
-- "Waffles" Food Log entry was flagged with a Nature's Path recall whose lots
-- expired in October 2023. The scan now skips food recalls older than 365
-- days (FOOD_RECALL_MAX_AGE_DAYS in supabase/functions/_shared/recallBatch.ts);
-- this clears the alerts it already raised. Gear alerts are untouched, the
-- recall notices themselves stay in public.recalls, and alerts a parent has
-- already marked handled are left as they are.
WITH cleared AS (
  DELETE FROM public.product_recalls pr
  USING public.products p, public.recalls r
  WHERE pr.product_id = p.id
    AND pr.recall_id = r.id
    AND pr.acknowledged = false
    AND p.product_type = 'food'
    AND r.source <> 'critical'
    AND r.recall_date IS NOT NULL
    AND r.recall_date < (now() - interval '365 days')::date
  RETURNING pr.id, pr.product_id
)
UPDATE public.products p
SET recalled = false
WHERE p.id IN (SELECT product_id FROM cleared)
  -- The outer statement still sees the deleted rows (same snapshot as the
  -- CTE), so skip them explicitly when checking for remaining alerts.
  AND NOT EXISTS (
    SELECT 1 FROM public.product_recalls pr2
    WHERE pr2.product_id = p.id
      AND pr2.id NOT IN (SELECT id FROM cleared)
  );
