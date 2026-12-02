import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getStripeEnvironment } from '@/lib/stripe';
import { computeIsPro } from '@/lib/isPro';
import { pickSubscription } from '@/lib/pickSubscription';
import type { SubscriptionRow } from '@/lib/pickSubscription';
import { PAYWALL_DISABLED } from '@/lib/paywallConfig';
import { settleWithin } from '@/lib/promiseTimeout';

export type { SubscriptionRow };

// Retry a failed or timed-out plan lookup instead of leaving a paying
// family on the free tier until the next app launch.
const RETRY_DELAYS_MS = [1000, 3000, 8000];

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
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    function clearRetry() {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    }

    function scheduleRetry() {
      clearRetry();
      if (cancelled || attempt >= RETRY_DELAYS_MS.length) return;
      const delay = RETRY_DELAYS_MS[attempt++];
      retryTimer = setTimeout(() => { void refetch(); }, delay);
    }

    async function refetch(): Promise<void> {
      const userId = userIdLocal;
      if (!userId) return;
      try {
        const { data, error } = await settleWithin(
          Promise.resolve(
            supabase
              .from('subscriptions')
              .select(
                'plan,status,price_id,current_period_end,cancel_at_period_end,stripe_customer_id,payment_provider,environment',
              )
              .eq('user_id', userId)
              .order('created_at', { ascending: false }),
          ),
          10000,
          'Subscription lookup',
        );
        if (cancelled || userId !== userIdLocal) return;
        if (error) throw new Error(error.message);
        attempt = 0;
        clearRetry();
        setSubscription(pickSubscription((data ?? []) as (SubscriptionRow & { environment: string })[], env));
      } catch (err) {
        // Never downgrade a paying customer because of a transient/schema
        // query failure — keep whatever we already know and try again.
        console.error('[useSubscription] subscription lookup failed', err instanceof Error ? err.message : err);
        scheduleRetry();
      } finally {
        if (!cancelled && userId === userIdLocal) setLoading(false);
      }
    }

    function unsubscribeChannel() {
      if (channel) { supabase.removeChannel(channel); channel = null; }
    }

    // Point the hook at whichever user is signed in now. On iPhone the
    // saved sign-in is often restored a few seconds *after* screens have
    // mounted (see nativeSessionBackup.ts), and people also sign in while
    // the app is already open — so this runs on every auth change, not
    // just once on mount. Previously it only ran on mount, so anyone whose
    // session arrived late was shown as Free until they relaunched.
    async function setUser(nextUserId: string | null) {
      if (cancelled) return;
      if (nextUserId === userIdLocal) {
        // Same user (e.g. token refresh / app resumed): just re-check.
        if (nextUserId) void refetch();
        return;
      }
      userIdLocal = nextUserId;
      attempt = 0;
      clearRetry();
      unsubscribeChannel();
      setSubscription(null);
      if (!nextUserId) { setLoading(false); return; }
      setLoading(true);
      await refetch();
      if (cancelled || userIdLocal !== nextUserId) return;
      // Unique suffix: reusing a channel name returns the already-subscribed
      // channel, and adding listeners to it throws "cannot add
      // postgres_changes callbacks ... after subscribe()".
      channel = supabase
        .channel(`subscriptions:${nextUserId}:${Math.random().toString(36).slice(2)}`)
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'subscriptions',
          filter: `user_id=eq.${nextUserId}`,
        }, () => { void refetch(); })
        .subscribe();
    }

    const onChanged = () => { void refetch(); };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refetch();
    };
    window.addEventListener('subscription-changed', onChanged);
    document.addEventListener('visibilitychange', onVisible);

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') { void setUser(null); return; }
      if (
        event === 'INITIAL_SESSION' || event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED'
      ) {
        // Defer: calling Supabase from inside this callback can deadlock
        // its auth lock.
        const id = session?.user?.id ?? null;
        setTimeout(() => {
          // INITIAL_SESSION with no session isn't a sign-out — the native
          // restore may still be on its way. Only clear on SIGNED_OUT.
          if (id || event !== 'INITIAL_SESSION') void setUser(id);
          else if (!userIdLocal && !cancelled) setLoading(false);
        }, 0);
      }
    });

    // Session is read from local storage (no network), so a slow
    // connection can't time this out the way getUser() used to.
    settleWithin(supabase.auth.getSession(), 10000, 'Subscription sign-in')
      .then(({ data }) => {
        const id = data.session?.user?.id ?? null;
        if (id) void setUser(id);
        else if (!userIdLocal && !cancelled) setLoading(false);
      })
      .catch((error) => {
        console.error('[useSubscription] could not load plan', error instanceof Error ? error.message : 'Request failed');
        if (!cancelled && !userIdLocal) setLoading(false);
      });

    return () => {
      cancelled = true;
      clearRetry();
      authSub.subscription.unsubscribe();
      window.removeEventListener('subscription-changed', onChanged);
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribeChannel();
    };
  }, []);

  return { subscription, isPro: computeIsPro(subscription), loading };
}
