import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const mocks = vi.hoisted(() => ({ rows: [] as unknown[], dismissals: [] as { recall_id: string }[], recent: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  const chain = { select: () => chain, gte: () => chain, order: () => chain, limit: () => chain, eq: () => chain, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: table === 'recalls' ? mocks.rows : mocks.dismissals, error: null }).then(resolve) };
  return chain;
} } }));
vi.mock('@/lib/cpscSearch', () => ({ fetchRecentBabyRecalls: async () => mocks.recent }));
vi.mock('@/lib/recallCheck', () => ({ CRITICAL_RECALLS: [] }));
import { recallRadarQueryOptions } from './recallRadarQuery';

describe('one shared Recall Radar result', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-20T12:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });
  it('counts exactly the deduplicated, unreviewed list including stored recalls', async () => {
    mocks.recent = [{ RecallID: '1', RecallHeading: 'Baby seat recall', RecallDate: '2026-11-07', URL: 'https://cpsc.gov/Recalls' }];
    mocks.rows = [
      { id: '1', source: 'cpsc', title: 'Baby seat recall', recall_date: '2026-11-07', official: true },
      { id: '2', source: 'fda', title: 'Infant formula recall', recall_date: '2026-11-06', official: true },
    ];
    mocks.dismissals = [{ recall_id: 'cpsc-1' }];
    const options = recallRadarQueryOptions('family-a');
    const fn = options.queryFn;
    if (typeof fn !== 'function') throw new Error('Missing recall query');
    const result = await fn({} as Parameters<typeof fn>[0]);
    expect(result.recalls).toHaveLength(2);
    expect(result.visibleRecalls).toHaveLength(1);
    expect(result.visibleRecalls.map(r => r.title)).toEqual(['Infant formula recall']);
  });
  it('leaves out recalls older than 30 days, like a 2023 notice still in the table', async () => {
    mocks.recent = [];
    mocks.rows = [
      { id: '3', source: 'cpsc', title: 'Fresh stroller recall', recall_date: '2026-11-15', official: true },
      { id: '4', source: 'cpsc', title: 'Rock n Play reannouncement', recall_date: '2023-01-08', official: true },
      { id: '5', source: 'cpsc', title: 'Undated notice', recall_date: null, official: true },
    ];
    mocks.dismissals = [];
    const fn = recallRadarQueryOptions('family-a').queryFn;
    if (typeof fn !== 'function') throw new Error('Missing recall query');
    const result = await fn({} as Parameters<typeof fn>[0]);
    expect(result.recalls.map(r => r.title)).toEqual(['Fresh stroller recall']);
  });
  it('isolates cached recall decisions by family', () => {
    expect(recallRadarQueryOptions('family-a').queryKey).toEqual(['recall-radar', 'family-a']);
    expect(recallRadarQueryOptions('family-b').queryKey).toEqual(['recall-radar', 'family-b']);
  });
});