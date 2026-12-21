import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { useDeepLinks } from "@/hooks/useDeepLinks";
import { useAuthAutoRefresh } from "@/hooks/useAuthAutoRefresh";
import { startAuthEventDiagnostics } from "@/lib/authDiagnostics";
import { supabase } from "@/integrations/supabase/client";
import { PageReliability } from '@/components/PageReliability';
import { LaunchSplash, NATIVE_APP_DETECT_SCRIPT } from '@/components/LaunchSplash';
import { installNativeExternalLinks } from '@/lib/externalLinks';
import { installDynamicType } from '@/lib/dynamicType';

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Peace of Mine — Baby Safety Tracking" },
      { name: "description", content: "Stay on top of safety — track recalls, milestones, and product safety for your baby." },
      { name: "author", content: "Peace of Mine" },
      { name: "theme-color", content: "#FAF8F5" },
      // PWA / Apple
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Peace of Mine" },
      { name: "mobile-web-app-capable", content: "yes" },
      // Open Graph
      { property: "og:title", content: "Peace of Mine — Baby Safety Tracking" },
      { property: "og:description", content: "Stay on top of safety — track recalls, milestones, and product safety for your baby." },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Peace of Mine" },
      // Twitter / X
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@PeaceOfMineApp" },
      { name: "twitter:title", content: "Peace of Mine — Baby Safety Tracking" },
      { name: "twitter:description", content: "Stay on top of safety — track recalls, milestones, and product safety for your baby." },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;1,500;1,600&family=Inter:wght@400;500;600&display=swap" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "apple-touch-icon", href: "/app-icons/icon-180x180.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/app-icons/icon-180x180.png" },
      { rel: "apple-touch-icon", sizes: "120x120", href: "/app-icons/icon-120x120.png" },
      { rel: "apple-touch-icon", sizes: "80x80", href: "/app-icons/icon-80x80.png" },
      { rel: "apple-touch-icon", sizes: "60x60", href: "/app-icons/icon-60x60.png" },
      { rel: "apple-touch-startup-image", href: "/splash.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: NATIVE_APP_DETECT_SCRIPT }} />
      </head>
      <body>
        {/* One ink treatment for all hand-drawn art; leave photos and the launch logo alone. */}
        <svg width="0" height="0" aria-hidden="true" className="pointer-events-none absolute">
          <defs>
            <filter id="product-blue-ink" colorInterpolationFilters="sRGB">
              <feColorMatrix type="saturate" values="0" />
              <feComponentTransfer>
                <feFuncR type="linear" slope="2.4" intercept="-1.4" />
                <feFuncG type="linear" slope="2.4" intercept="-1.4" />
                <feFuncB type="linear" slope="2.4" intercept="-1.4" />
                <feFuncA type="gamma" amplitude="1" exponent="0.55" offset="0" />
              </feComponentTransfer>
              <feColorMatrix type="matrix" values="0.635 0 0 0 0.365  0.537 0 0 0 0.463  0.443 0 0 0 0.557  0 0 0 1 0" />
            </filter>
            {/* Gentler blue-ink lift for shaded food, toy, and miscellaneous art so fills stay airy instead of dark. */}
            <filter id="product-blue-ink-soft" colorInterpolationFilters="sRGB">
              <feColorMatrix type="saturate" values="0" />
              <feComponentTransfer>
                <feFuncR type="linear" slope="1.6" intercept="-0.6" />
                <feFuncG type="linear" slope="1.6" intercept="-0.6" />
                <feFuncB type="linear" slope="1.6" intercept="-0.6" />
              </feComponentTransfer>
              <feColorMatrix type="matrix" values="0.655 0 0 0 0.345  0.545 0 0 0 0.455  0.435 0 0 0 0.565  0 0 0 1 0" />
            </filter>
          </defs>
        </svg>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useDeepLinks();
  useAuthAutoRefresh();
  useEffect(() => {
    startAuthEventDiagnostics(supabase);
  }, []);
  // Outside links (recall notices, agency sites) open in an in-app Safari
  // sheet on iPhone; a bare target="_blank" does nothing there.
  useEffect(() => installNativeExternalLinks(), []);
  useEffect(() => installDynamicType(), []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <PageReliability><Outlet /></PageReliability>
      <LaunchSplash />
      <Toaster />
    </QueryClientProvider>
  );
}
