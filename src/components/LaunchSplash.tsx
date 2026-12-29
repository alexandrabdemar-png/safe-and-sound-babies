import { useEffect, useLayoutEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import "@fontsource/marcellus/400.css";
import logoHands from "@/assets/logo-hands.webp";
import { isNativeApp } from "@/lib/isNativeApp";
import { markLaunchReady, onLaunchReady } from "@/lib/launchReady";

/** Set on <html> before first paint; CSS shows the splash only when present. */
export const NATIVE_APP_ATTR = "data-native-app";

/**
 * Runs in <head>, before the page paints, so the iPhone app never flashes
 * the website underneath the opening logo.
 */
export const NATIVE_APP_DETECT_SCRIPT = `try{var c=window.Capacitor;var h=window.webkit&&window.webkit.messageHandlers;if(/PeaceOfMineApp/.test(navigator.userAgent)||(h&&"bridge" in h)||(c&&c.isNativePlatform&&c.isNativePlatform()))document.documentElement.setAttribute("${NATIVE_APP_ATTR}","")}catch(e){}`;

/** Longest the logo may cover the app, however slow the first screen is. */
const MAX_SPLASH_MS = 8000;
const FADE_MS = 250;

async function hideNativeLaunchScreen() {
  try {
    // Missing in App Store builds from before the plugin was added.
    const { SplashScreen } = await import("@capacitor/splash-screen");
    await SplashScreen.hide({ fadeOutDuration: 200 });
  } catch {
    // older build: iOS already dismissed its own launch screen
  }
}

/**
 * The opening cover inside the iPhone app: a plain screen in the native
 * launch image's background color, shown after iOS drops that image. It
 * keeps the website landing page out of sight until the first screen has
 * loaded. Hidden by CSS everywhere except the iPhone app.
 */
export function LaunchSplash() {
  const [phase, setPhase] = useState<"showing" | "fading" | "gone">("showing");
  const settledPath = useRouterState({
    select: (s) => (s.status === "idle" ? s.location.pathname : null),
  });

  useLayoutEffect(() => {
    if (!isNativeApp()) {
      setPhase("gone");
      return;
    }
    document.documentElement.setAttribute(NATIVE_APP_ATTR, "");
    // Swap the native launch screen for this one once the artwork is ready.
    const img = new Image();
    img.onload = img.onerror = () => void hideNativeLaunchScreen();
    img.src = logoHands;
    const timer = setTimeout(markLaunchReady, MAX_SPLASH_MS);
    const off = onLaunchReady(() => setPhase((p) => (p === "showing" ? "fading" : p)));
    return () => {
      clearTimeout(timer);
      off();
    };
  }, []);

  // "/" only forwards to Home or sign-in, and Home reports for itself when
  // its content is in; any other settled screen is ready to show.
  useEffect(() => {
    if (settledPath && settledPath !== "/" && settledPath !== "/home") markLaunchReady();
  }, [settledPath]);

  useEffect(() => {
    if (phase !== "fading") return;
    const timer = setTimeout(() => setPhase("gone"), FADE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  // A plain cover in the launch image's background color: no second logo, but
  // it must stay. The server sends the website's landing page for "/", so
  // without a cover the iPhone app opens on the website until the scripts run.
  if (phase === "gone") return null;
  return (
    <div
      className="launch-splash"
      data-fading={phase === "fading" ? "" : undefined}
      role="status"
      aria-label="Opening Peace of Mine"
    />
  );
}
