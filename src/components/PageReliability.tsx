import { useEffect, useState, type ReactNode } from 'react';
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { settleWithin } from '@/lib/promiseTimeout';
import { isSlowRequestUrl, SLOW_REQUEST_TIMEOUT_MS } from '@/integrations/supabase/authFetch';
import { INLINE_SPINNER_ATTR, isBackgroundRequest } from '@/lib/backgroundRequest';

export function PageLoadError({ reset }: Partial<ErrorComponentProps>) {
  const router = useRouter();
  return <div role="alert" className="mx-auto max-w-md px-6 py-16 text-center">
    <h1 className="font-display text-xl">This page couldn't load</h1>
    <p className="mt-3 text-sm text-muted-foreground">Check your connection and try again. Your saved information hasn't changed.</p>
    <Button className="mt-5" onClick={() => { void router.invalidate(); reset?.(); }}>Try again</Button>
  </div>;
}

export function PagePending() {
  const [expired, setExpired] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setExpired(true), 15000); return () => clearTimeout(timer); }, []);
  return expired ? <PageLoadError /> : <p className="p-8 text-center text-muted-foreground" role="status">Loading…</p>;
}

/** Bounds every browser fetch, including server functions and third-party reads. */
export function PageReliability({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const original = window.fetch;
    let pageGeneration = 0;
    const bounded: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const auth = url.includes('/auth/v1/');
      const generation = pageGeneration;
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const slow = isSlowRequestUrl(url);
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      // Only plain page reads may replace the screen; uploads, saves, backend
      // functions and background reads (search-as-you-type) surface errors
      // inline so unsaved form state is never lost.
      const pageRead = !auth && !slow && !isBackgroundRequest(signal) && (method === 'GET' || method === 'HEAD');
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal?.aborted) abort();
      signal?.addEventListener('abort', abort, { once: true });
      try {
        // Image analysis legitimately takes longer than small page reads.
        const ms = auth ? 10000 : slow ? SLOW_REQUEST_TIMEOUT_MS : /receipt|image|ai-advice/.test(url) ? 60000 : 15000;
        const response = await settleWithin(original.call(window, input, { ...init, signal: controller.signal }), ms, 'Request');
        if (pageRead && response.status >= 500 && generation === pageGeneration) setFailed(true);
        return response;
      } catch (error) {
        if (error instanceof Error && /timed out/i.test(error.message)) {
          abort();
          if (pageRead && generation === pageGeneration) setFailed(true);
        }
        throw error;
      } finally { signal?.removeEventListener('abort', abort); }
    };
    window.fetch = bounded;
    let timer: ReturnType<typeof setTimeout>;
    const startWatchdog = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const text = document.body.innerText;
        const spinner = document.querySelector(`main .animate-spin:not([${INLINE_SPINNER_ATTR}]), [role="status"] .animate-spin:not([${INLINE_SPINNER_ATTR}])`);
        if (/(^|\n)\s*Loading(?:…|\.\.\.|\s)/i.test(text) || (spinner && !document.querySelector('main h1, main h2'))) setFailed(true);
      }, 20000);
    };
    startWatchdog();
    const unsub = router.subscribe('onResolved', () => { pageGeneration++; setFailed(false); startWatchdog(); });
    return () => { window.fetch = original; unsub(); clearTimeout(timer); };
  }, [router]);
  if (failed) return <div role="alert" className="mx-auto max-w-md px-6 py-16 text-center">
    <h1 className="font-display text-xl">This page took too long to load</h1>
    <p className="mt-3 text-sm text-muted-foreground">Check your connection, then try again.</p>
    <Button className="mt-5" onClick={() => window.location.reload()}>Try again</Button>
  </div>;
  return children;
}