import { queryOptions } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { fetchRecentBabyRecalls } from '@/lib/cpscSearch';
import { mapCpscResults, mapCriticalRecalls, mapExtraResults, mergeRecallSources, classifyRecallFetchStatus, filterDismissedRecalls, keepRecentRecalls, RECALL_RADAR_DAYS, type ExtraRecallRow } from '@/lib/recallRadarMerge';
import { settleWithin } from '@/lib/promiseTimeout';

export const recallRadarQueryOptions = (userId: string) => queryOptions({
  queryKey: ['recall-radar', userId],
  staleTime: 5 * 60 * 1000,
  retry: false,
  queryFn: async () => {
    const now = new Date();
    // Only the last 30 days: the saved table keeps older notices, which
    // previously surfaced 2020–2023 recalls on Recall Radar.
    const cutoff = new Date(now.getTime() - RECALL_RADAR_DAYS * 86_400_000).toISOString().slice(0, 10);
    const [recent, stored, dismissed] = await Promise.allSettled([
      settleWithin(fetchRecentBabyRecalls(RECALL_RADAR_DAYS), 10000, 'Recent recalls'),
      settleWithin(Promise.resolve(supabase.from('recalls').select('id, source, source_id, title, description, hazard, url, recall_date, official, lot_pattern, category').gte('recall_date', cutoff).order('recall_date', { ascending: false, nullsFirst: false }).limit(150)), 10000, 'Saved recalls'),
      settleWithin(Promise.resolve(supabase.from('recall_radar_dismissals').select('recall_id').eq('user_id', userId)), 10000, 'Reviewed recalls'),
    ]);
    if (dismissed.status === 'rejected' || dismissed.value.error) throw new Error("Couldn't load your reviewed recalls. Please try again.");
    const merged = keepRecentRecalls(mergeRecallSources(
      mapCriticalRecalls(),
      recent.status === 'fulfilled' ? mapCpscResults(recent.value) : [],
      stored.status === 'fulfilled' && !stored.value.error ? mapExtraResults((stored.value.data ?? []) as ExtraRecallRow[]) : [],
    ), now);
    const status = classifyRecallFetchStatus(recent.status === 'rejected', stored.status === 'rejected' || Boolean(stored.value.error), merged.length);
    const dismissedIds = new Set(dismissed.value.data?.map(r => r.recall_id));
    return { recalls: merged, visibleRecalls: filterDismissedRecalls(merged, dismissedIds), dismissedIds, ...status };
  },
});