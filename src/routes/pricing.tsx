import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Loader2, RotateCcw, Sparkles, Ticket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { PaymentTestModeBanner } from '@/components/PaymentTestModeBanner';
import { StripeEmbeddedCheckout } from '@/components/StripeEmbeddedCheckout';
import { useSubscription } from '@/hooks/useSubscription';
import { useIsNativeIOS } from '@/hooks/useIsNativeIOS';
import { createPortalSession } from '@/utils/payments.functions';
import { verifyAppleTransaction } from '@/utils/appleIap.functions';
import { getStripeEnvironment } from '@/lib/stripe';
import { isPreviewHost } from '@/lib/previewHost';
import { openUrl } from '@/lib/browser';
import { toast } from 'sonner';
import type { AppleProduct, AppleTransactionResult } from 'apple-iap';
import { appleProductIdForPeriod, appleTrialLabel, loadAppleProduct } from '@/lib/appleProducts';

export const Route = createFileRoute('/pricing')({
  ssr: false,
  component: PricingPage,
  head: () => ({ meta: [
    { title: 'Pro Subscriptions — Peace of Mine' },
    { name: 'description', content: 'Choose a monthly or annual Peace of Mine Pro subscription and manage your purchases.' },
    { property: 'og:title', content: 'Pro Subscriptions — Peace of Mine' },
    { property: 'og:description', content: 'Monthly and annual subscriptions for Peace of Mine Pro.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  validateSearch: (s: Record<string, unknown>): { checkout?: string } => ({
    checkout: typeof s.checkout === 'string' ? s.checkout : undefined,
  }),
});

const FREE_FEATURES = [
  'Product recall alerts (with push notifications)',
  'Replacement reminders',
  'Track unlimited baby products',
  'Manual product entry',
  'All safety notifications',
  'Milestone logging with the key safety step for each one',
];

const NEW_PRO_FEATURE = 'Identify gear from a photo — no barcode needed';

const PRO_FEATURES = [
  NEW_PRO_FEATURE,
  'Full safety checklist for every milestone',
  'Custom reminder timing',
  'Share access with a co-parent or caregiver',
  'Barcode scanner for instant product entry',
  'Receipt import from a photo',
  'Multi-child support',
  'Export & backup your data',
];

function PricingPage() {
  const navigate = useNavigate();
  const { isPro, subscription, loading } = useSubscription();
  const { checkout } = Route.useSearch();
  const isNativeIOS = useIsNativeIOS();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  // Pricing is public (outside /_authenticated) so prospective parents can
  // compare plans before creating an account. null = still checking.
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) setSignedIn(!!data.session);
    }).catch(() => { if (!cancelled) setSignedIn(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(!!session);
    });
    return () => { cancelled = true; sub.subscription.unsubscribe(); };
  }, []);
  const [userEmail, setUserEmail] = useState<string | undefined>();
  const [userId, setUserId] = useState<string | undefined>();
  const [portalLoading, setPortalLoading] = useState(false);
  const [applePurchasing, setApplePurchasing] = useState(false);
  const [appleRestoring, setAppleRestoring] = useState(false);
  const [appleRedeeming, setAppleRedeeming] = useState(false);
  const [appleProduct, setAppleProduct] = useState<AppleProduct | null>(null);
  const [appleProductError, setAppleProductError] = useState<string | null>(null);
  const [appleLoadAttempt, setAppleLoadAttempt] = useState(0);
  // Both billing periods are offered on iOS and web.
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const isYearly = billingPeriod === 'yearly';
  const appleProductId = appleProductIdForPeriod(billingPeriod);
  const appleProductReady = appleProduct?.id === appleProductId;
  const priceLabel = isNativeIOS !== false
    ? appleProductReady ? appleProduct?.displayPrice : '—'
    : isYearly
      ? '$34.99'
      : '$3.39';
  const periodLabel = isYearly ? 'per year' : 'per month';
  const renewalWord = isYearly ? 'year' : 'month';
  // Web (Stripe) checkout always adds a 7-day trial. In the App Store app
  // a trial is only shown when StoreKit reports an introductory offer this
  // Apple ID is eligible for, so the paywall matches Apple's purchase
  // sheet (Guideline 3.1.2). Null means: advertise no trial.
  const trialLabel: string | null = isNativeIOS === false
    ? '7-day'
    : appleProductReady
      ? appleTrialLabel(appleProduct)
      : null;


  useEffect(() => {
    if (checkout === 'success') {
      toast.success('Payment received — unlocking Pro features…');
      setCheckoutOpen(false);
    }
  }, [checkout]);

  // A native price must come from StoreKit, never from the web fallback.
  useEffect(() => {
    if (!isNativeIOS) return;
    setAppleProduct(null);
    setAppleProductError(null);
    let cancelled = false;
    (async () => {
      try {
        const { AppleIAP } = await import('apple-iap');
        const { Capacitor } = await import('@capacitor/core');
        const product = await loadAppleProduct(appleProductId, Capacitor.isPluginAvailable('AppleIAP'), (options) => AppleIAP.getProduct(options));
        if (!cancelled) setAppleProduct(product);
      } catch (error) {
        if (!cancelled) setAppleProductError(error instanceof Error ? error.message : 'Could not load this subscription from the App Store. Please try again.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isNativeIOS, appleProductId, appleLoadAttempt]);

  const handleAppleUpgrade = async () => {
    if (!appleProductReady) return;
    setApplePurchasing(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        toast.error('Please sign in to upgrade');
        return;
      }
      const { AppleIAP } = await import('apple-iap');
      const result = await AppleIAP.purchase({ appAccountToken: data.user.id, productId: appleProductId });
      const verified = await verifyAppleTransaction({
        data: { transactionId: result.transactionId, environment: result.environment },
      });
      if ('error' in verified) {
        console.error('[apple-iap] verification error', verified.error);
        toast.info("Your purchase went through. We're finishing setup — if Pro isn't active in a moment, tap Restore purchases.");
        return;
      }
      window.dispatchEvent(new Event('subscription-changed'));
      if (verified.plan === 'pro') {
        toast.success('Purchase complete — Pro unlocked!');
      } else {
        toast.error("Purchase went through but Pro isn't active yet — try Restore purchases below.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Purchase failed';
      const code = (err as { code?: string } | null)?.code;
      // userCancelled is Apple's own purchase-sheet dismissal, not a real
      // error — don't show a scary toast for someone just backing out.
      if (code === 'userCancelled' || message === 'Purchase cancelled') return;
      // Ask to Buy / bank approval: Apple will finish it later and the
      // server notification (apple-webhook) unlocks Pro when it does.
      if (code === 'pending' || /pending/i.test(message)) {
        toast.info('Your purchase is waiting for approval. Pro will unlock automatically once Apple completes it.');
        return;
      }
      toast.error(message);
    } finally {
      setApplePurchasing(false);
    }
  };

  // Reports App Store transactions to the server, which attaches them to
  // the signed-in account (an offer code redemption carries no account
  // token, so this is how a redeemed code reaches the right account).
  const claimAppleTransactions = async (transactions: AppleTransactionResult[]) => {
    let restored = 0;
    let otherAccount = false;
    let lastError: string | null = null;
    for (const tx of transactions) {
      const verified = await verifyAppleTransaction({
        data: { transactionId: tx.transactionId, environment: tx.environment },
      });
      if ('error' in verified) {
        if (/does not belong/i.test(verified.error)) otherAccount = true;
        else lastError = verified.error;
        continue;
      }
      if (verified.plan === 'pro') restored += 1;
    }
    window.dispatchEvent(new Event('subscription-changed'));
    return { restored, otherAccount, lastError };
  };

  // Offer codes made in App Store Connect are entered in Apple's own
  // sheet (Guideline 3.1.1) — the app never reads or checks the code.
  const handleAppleRedeemCode = async () => {
    setAppleRedeeming(true);
    let removeListener: (() => void) | null = null;
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        toast.error('Please sign in first, then redeem your code');
        return;
      }
      const { AppleIAP } = await import('apple-iap');
      // A redemption can reach StoreKit a moment after the sheet closes;
      // catch it here so Pro still unlocks without another tap.
      let unlockedLate = false;
      const handle = await AppleIAP.addListener('transactionUpdate', async (tx) => {
        if (unlockedLate) return;
        const outcome = await claimAppleTransactions([tx]);
        if (outcome.restored > 0) {
          unlockedLate = true;
          toast.success('Code redeemed — Pro is active.');
        }
      });
      removeListener = () => { void handle.remove(); };
      const { transactions } = await AppleIAP.presentCodeRedemption();
      const outcome = await claimAppleTransactions(transactions);
      if (outcome.restored > 0) {
        unlockedLate = true;
        toast.success('Code redeemed — Pro is active.');
      } else if (outcome.otherAccount) {
        toast.error('This Apple ID’s subscription belongs to a different Peace of Mine account. Sign in with that account to use it.');
      } else {
        // Keep listening briefly in case Apple finishes the redemption
        // just after the sheet closes.
        const late = removeListener;
        removeListener = null;
        setTimeout(() => late?.(), 30_000);
      }
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'UNIMPLEMENTED' || /not implemented/i.test(err instanceof Error ? err.message : '')) {
        // App builds from before this feature have no code sheet.
        toast.info('Update Peace of Mine to redeem a code here. Or open the App Store, tap your photo, choose "Redeem Gift Card or Code", then come back and tap Restore purchases.', { duration: 10_000 });
        return;
      }
      toast.error(err instanceof Error ? err.message : 'Could not open the code sheet');
    } finally {
      removeListener?.();
      setAppleRedeeming(false);
    }
  };

  const handleAppleRestore = async () => {
    setAppleRestoring(true);
    try {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        toast.error('Please sign in first');
        return;
      }
      const { AppleIAP } = await import('apple-iap');
      const { transactions } = await AppleIAP.restorePurchases();
      if (transactions.length === 0) {
        toast('No previous purchases found for this Apple ID.');
        return;
      }
      const { restored, otherAccount, lastError } = await claimAppleTransactions(transactions);
      if (restored > 0) toast.success('Purchases restored — Pro is active.');
      else if (otherAccount) toast.error('This Apple ID’s subscription belongs to a different Peace of Mine account. Sign in with that account to use it.');
      else if (lastError) throw new Error(lastError);
      else toast('No active subscription found for this Apple ID.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not restore purchases');
    } finally {
      setAppleRestoring(false);
    }
  };

  const handleUpgrade = async () => {
    if (isNativeIOS === null) return;
    if (isNativeIOS) {
      await handleAppleUpgrade();
      return;
    }
    // Never send a real customer into Stripe test mode: a published web build
    // that still carries a pk_test_ key can't take payments. The previews
    // (Lovable editor / localhost) keep test checkout for QA.
    if (webCheckoutInTestMode) {
      toast.info('Web checkout is opening soon. You can subscribe today in the Peace of Mine iPhone app.');
      return;
    }
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      navigate({ to: '/auth', search: { mode: 'signup' } });
      return;
    }
    setUserEmail(data.user.email);
    setUserId(data.user.id);
    setCheckoutOpen(true);
  };

  const webCheckoutInTestMode =
    isNativeIOS === false &&
    typeof window !== 'undefined' &&
    !isPreviewHost(window.location.hostname) &&
    !String(import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN ?? '').startsWith('pk_live_');

  const handleManage = async () => {
    // An Apple-originated subscription is managed through the App Store,
    // not Stripe's billing portal — Stripe has no record of it at all.
    if (subscription?.payment_provider === 'apple') {
      await openUrl('https://apps.apple.com/account/subscriptions');
      return;
    }
    if (isNativeIOS !== false) {
      toast.info("This plan was purchased outside the App Store, so it can't be changed from this app. Your Pro access still works here.");
      return;
    }
    setPortalLoading(true);
    try {
      const result = await createPortalSession({
        data: {
          returnUrl: window.location.href,
          environment: getStripeEnvironment(),
        },
      });
      if ('error' in result) throw new Error(result.error);
      await openUrl(result.url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open billing portal');
    } finally {
      setPortalLoading(false);
    }
  };

  if (checkoutOpen && isNativeIOS === false) {
    return (
      <div className="min-h-screen bg-background">
        <PaymentTestModeBanner />
        <div className="max-w-2xl mx-auto p-4">
          <Button variant="ghost" onClick={() => setCheckoutOpen(false)} className="mb-4">
            <ArrowLeft className="h-4 w-4 mr-2" /> Back to pricing
          </Button>
          <StripeEmbeddedCheckout
            priceId={isYearly ? 'pro_yearly' : 'pro_monthly'}
            customerEmail={userEmail}
            userId={userId}
            returnUrl={`${window.location.origin}/pricing?checkout=success`}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <PaymentTestModeBanner />
      <header className="max-w-2xl mx-auto p-4 flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => navigate({ to: signedIn ? '/home' : '/' })}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <h1 className="text-lg font-semibold">Plans</h1>
      </header>

      <div className="max-w-2xl mx-auto px-4 space-y-6">
        <div className="text-center space-y-2 pt-4">
          <h2 className="text-3xl font-bold">Safety is free</h2>
          <p className="text-muted-foreground">
            Recall alerts and replacement reminders stay free of charge. Pro unlocks convenience features.
          </p>
          <p className="font-body text-xs text-muted-foreground/70">
            Safety guidelines based on AAP recommendations.
          </p>
        </div>

        <div role="radiogroup" aria-label="Billing period" className="grid grid-cols-2 gap-3">
          {(['monthly', 'yearly'] as const).map((period) => {
            const selected = billingPeriod === period;
            const webPrice = period === 'yearly' ? '$34.99 / year' : '$3.39 / month';
            const shownPrice = isNativeIOS === false
              ? webPrice
              : selected && appleProductReady
                ? `${appleProduct?.displayPrice} / ${period === 'yearly' ? 'year' : 'month'}`
                : period === 'yearly' ? 'Billed yearly' : 'Billed monthly';
            return (
              <button
                key={period}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={applePurchasing}
                onClick={() => setBillingPeriod(period)}
                className={`min-w-0 rounded-2xl border-2 bg-card p-4 text-left transition ${
                  selected ? 'border-primary shadow-sm' : 'border-border'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold text-foreground">
                    {period === 'monthly' ? 'Monthly' : 'Annual'}
                  </span>
                  {period === 'yearly' && isNativeIOS === false && (
                    <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">Save 14%</span>
                  )}
                </div>
                <div className="mt-1 text-sm text-muted-foreground">{shownPrice}</div>
              </button>
            );
          })}
        </div>

        {/* Free plan */}
        <div className="rounded-2xl border bg-card p-6 space-y-4">
          <div className="flex items-baseline justify-between">
            <div>
              <h3 className="text-xl font-semibold">Free</h3>
              <p className="text-sm text-muted-foreground">Core safety features</p>
            </div>
            <div className="text-2xl font-bold">$0</div>
          </div>
          <ul className="space-y-2">
            {FREE_FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-2 text-sm">
                <Check className="h-4 w-4 text-green-600 mt-0.5 shrink-0" />
                <span>{f}</span>
              </li>
            ))}
          </ul>
          {!isPro && signedIn && (
            <div className="text-sm text-muted-foreground border-t pt-3">You're on this plan.</div>
          )}
        </div>

        {/* Pro plan */}
        <div className="rounded-2xl border-2 border-primary bg-card p-6 space-y-4 relative">
          <div className="absolute -top-3 left-6 bg-primary text-primary-foreground text-xs font-semibold px-3 py-1 rounded-full flex items-center gap-1">
            <Sparkles className="h-3 w-3" /> Pro
          </div>
          <div className="flex items-baseline justify-between pt-2">
            <div>
              <h3 className="text-xl font-semibold">Pro</h3>
              <p className="text-sm text-muted-foreground">AI-assisted guidance & extended features</p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold">{priceLabel}</div>
              <div className="text-xs text-muted-foreground">{periodLabel}</div>
              {isYearly && isNativeIOS === false && (
                <div className="text-xs text-muted-foreground">
                  about $2.92/month — save 14%
                </div>
              )}
              {trialLabel && (
                <div className="text-xs text-primary font-medium">{trialLabel} free trial</div>
              )}
            </div>

          </div>
          <ul className="space-y-2">
            {PRO_FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-2 text-sm">
                <Check className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                <span className={f === NEW_PRO_FEATURE ? 'font-semibold' : undefined}>
                  {f}
                  {f === NEW_PRO_FEATURE && (
                    <span className="ml-1.5 rounded-full bg-primary px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-primary-foreground">
                      New
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {loading ? (
            <Button disabled className="w-full"><Loader2 className="h-4 w-4 animate-spin" /></Button>
          ) : isPro ? (
            <div className="space-y-2">
              <div className="text-sm text-center text-green-700 font-medium">
                You're on Pro
                {subscription?.cancel_at_period_end && subscription.current_period_end && (
                  <span className="block text-xs text-muted-foreground font-normal">
                    Cancels {new Date(subscription.current_period_end).toLocaleDateString()}
                  </span>
                )}
              </div>
              <Button onClick={handleManage} variant="outline" className="w-full" disabled={portalLoading}>
                {portalLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Manage subscription'}
              </Button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Button onClick={handleUpgrade} className="w-full" disabled={applePurchasing || isNativeIOS === null || (isNativeIOS && !appleProductReady)}>
                {applePurchasing || isNativeIOS === null || (isNativeIOS && !appleProductReady && !appleProductError) ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  appleProductError ? 'Subscription unavailable'
                    : signedIn === false && isNativeIOS === false ? 'Create an account to start your free trial'
                    : trialLabel ? 'Start free trial' : 'Subscribe'
                )}
              </Button>
              {isNativeIOS && appleProductError && (
                <div role="alert" className="space-y-2 py-2 text-center">
                  <p className="text-sm text-destructive">{appleProductError}</p>
                  <Button variant="outline" size="sm" onClick={() => setAppleLoadAttempt((attempt) => attempt + 1)}>Retry App Store</Button>
                </div>
              )}
              <p className="text-xs text-center text-muted-foreground">
                {trialLabel ? `${trialLabel} free trial, then ` : ''}{priceLabel}/{renewalWord}. Cancel anytime.
              </p>

              {isNativeIOS && (
                <Button
                  onClick={handleAppleRestore}
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs text-muted-foreground"
                  disabled={appleRestoring}
                >
                  {appleRestoring ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <>
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Restore purchases
                    </>
                  )}
                </Button>
              )}

              {isNativeIOS && (
                <Button
                  onClick={handleAppleRedeemCode}
                  variant="ghost"
                  size="sm"
                  className="w-full text-xs text-muted-foreground"
                  disabled={appleRedeeming}
                >
                  {appleRedeeming ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <>
                      <Ticket className="mr-1.5 h-3.5 w-3.5" /> Redeem a code
                    </>
                  )}
                </Button>
              )}
            </div>
          )}
        </div>

        <p className="text-xs text-center text-muted-foreground">
          Your subscription helps keep recall alerts free for every parent.
        </p>

        {/* Apple/App-review requirement: price, billing period, renewal
            terms, and Terms/Privacy links on or adjacent to the purchase
            screen. Was previously missing entirely — see COMPLIANCE_REPORT.md §5/§7. */}
        <p className="text-xs text-center text-muted-foreground">
          <strong>Peace of Mine Pro — {isYearly ? 'Annual (1 year)' : 'Monthly (1 month)'}</strong>:{' '}
          {priceLabel}/{renewalWord}{trialLabel ? ` after a ${trialLabel} free trial` : ''}. Your subscription renews
          automatically each {renewalWord} until you cancel{isNativeIOS ? ' (at least 24 hours before the end of the current period)' : ''}; cancel anytime from{' '}
          {isNativeIOS ? 'Settings → Apple ID → Subscriptions' : isPro ? '"Manage subscription" above' : 'your account settings'}
          {trialLabel ? ' — no charge if you cancel before the trial ends' : ''}.{' '}
          {isNativeIOS
            ? 'Payment is charged to your Apple ID account and managed entirely through the App Store.'
            : null}{' '}
          By subscribing you agree to our{' '}
          <Link to="/terms" className="underline hover:text-foreground">
            Terms of Service
          </Link>
          ,{' '}
          <a
            href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-foreground"
          >
            Terms of Use (EULA)
          </a>{' '}
          and{' '}
          <Link to="/privacy-policy" className="underline hover:text-foreground">
            Privacy Policy
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
