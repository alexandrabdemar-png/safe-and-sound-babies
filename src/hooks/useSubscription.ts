import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getStripeEnvironment } from '@/lib/stripe';
import { computeIsPro } from '@/lib/isPro';
import { pickSubscription } from '@/lib/pickSubscription';
import type { SubscriptionRow } from '@/lib/pickSubscription';
import { PAYWALL_DISABLED } from '@/lib/paywallConfig';
import { settleWithin } from '@/lib/promiseTimeout';

export type { SubscriptionRow };



export function useSubscription() {
  // VITE_FORCE_PRO=true in .env.local bypasses the paywall for local dev;
  // PAYWALL_DISABLED (src/lib/paywallConfig.ts) bypasses it app-wide.
  if (import.meta.env.VITE_FORCE_PRO === 'true' || PAYWALL_DISABLED) {
    return {
      subscription: {
        plan: 'pro',
        status: 'active',
        price_id: null,
        current_period_end: null,
        cancel_at_period_end: false,
        stripe_customer_id: null,
        payment_provider: 'stripe',
      } as SubscriptionRow,
      isPro: true,
      loading: false,
    };
  }

  const [subscription, setSubscription] = useState<SubscriptionRow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let env: 'sandbox' | 'live' | null = null;
    try { env = getStripeEnvironment(); } catch { env = null; }
    let userIdLocal: string | null = null;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    async function refetch() {
      if (!userIdLocal) return;
      const { data, error } = await supabase
        .from('subscriptions')
        .select(
          'plan,status,price_id,current_period_end,cancel_at_period_end,stripe_customer_id,payment_provider,environment',
        )
        .eq('user_id', userIdLocal)
        .order('created_at', { ascending: false });
      if (cancelled) return;
      if (error) {
        // Never downgrade a paying customer because of a transient/schema
        // query failure — keep whatever we already know and surface the error.
        console.error('[useSubscription] subscription lookup failed', error.message);
        return;
      }
      setSubscription(pickSubscription((data ?? []) as (SubscriptionRow & { environment: string })[], env));
    }


    async function load() {
      const { data: userData } = await settleWithin(supabase.auth.getUser(), 10000, 'Subscription sign-in');
      userIdLocal = userData.user?.id ?? null;
      if (!userIdLocal) {
        if (!cancelled) { setSubscription(null); setLoading(false); }
        return;
      }
      await refetch();
      if (!cancelled) setLoading(false);

      // Unique suffix: reusing a channel name returns the already-subscribed
      // channel, and adding listeners to it throws "cannot add
      // postgres_changes callbacks ... after subscribe()".
      channel = supabase
        .channel(`subscriptions:${userIdLocal}:${Math.random().toString(36).slice(2)}`)

        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'subscriptions',
          filter: `user_id=eq.${userIdLocal}`,
        }, () => { refetch(); })
        .subscribe();
      window.addEventListener('subscription-changed', onChanged);
    }
    const onChanged = () => { refetch(); };
    load().catch((error) => {
      console.error('[useSubscription] could not load plan', error instanceof Error ? error.message : 'Request failed');
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
      window.removeEventListener('subscription-changed', onChanged);
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  return { subscription, isPro: computeIsPro(subscription), loading };
}
