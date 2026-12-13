/**
 * App launch screen (iPhone/iPad app only).
 *
 * On a cold start the native shell loads "/", and the old sequence was:
 * server-rendered marketing page → spinner → "Loading…" → Home's own
 * spinner → Home. That flicker read as glitchy. Now an inline <head> script
 * marks <html> with LAUNCH_CLASS before first paint, which shows the
 * branded launch screen (logo + hand-drawn icons, see AppLaunchScreen.tsx)
 * on top of everything until the first real screen is ready:
 *   - Home calls dismissLaunchScreen() once its data has loaded;
 *   - any other first screen (sign-in, onboarding, terms) dismisses it as
 *     soon as its route resolves (__root.tsx);
 *   - a failsafe in the inline script removes it after FAILSAFE_MS no matter
 *     what, so a stalled request can never hide an error/retry screen.
 *
 * The toggle lives on a class (not React state) so the server-rendered HTML
 * and hydration agree and the screen never flashes off and on again.
 */
export const LAUNCH_CLASS = "pom-launch";
export const LAUNCH_OUT_CLASS = "pom-launch-out";
export const LAUNCH_ELEMENT_ID = "pom-launch";
const FAILSAFE_MS = 12000;
const FADE_MS = 320;

/**
 * Runs in <head> before anything paints. Mirrors the cheap signals from
 * src/lib/isNativeApp.ts that are available this early: the app's
 * user-agent marker, or the Capacitor iOS bridge (injected at document
 * start, so it is present even on builds without the marker).
 */
export const launchScreenInlineScript = `(function(){try{
var ua=navigator.userAgent||"";
var mh=window.webkit&&window.webkit.messageHandlers;
var app=ua.indexOf("PeaceOfMineApp")!==-1||!!(mh&&mh.bridge);
if(!app||location.pathname!=="/")return;
var h=document.documentElement;h.classList.add("${LAUNCH_CLASS}");
window.__pomLaunchDismiss=function(){
if(!h.classList.contains("${LAUNCH_CLASS}")||h.classList.contains("${LAUNCH_OUT_CLASS}"))return;
h.classList.add("${LAUNCH_OUT_CLASS}");
setTimeout(function(){h.classList.remove("${LAUNCH_CLASS}","${LAUNCH_OUT_CLASS}");},${FADE_MS});};
setTimeout(window.__pomLaunchDismiss,${FAILSAFE_MS});
}catch(e){}})();`;

export function isLaunchScreenShowing(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains(LAUNCH_CLASS);
}

/** Fades the launch screen out. Safe to call any number of times, anywhere. */
export function dismissLaunchScreen(): void {
  if (typeof window === "undefined") return;
  const fn = (window as unknown as { __pomLaunchDismiss?: () => void }).__pomLaunchDismiss;
  if (fn) fn();
  else document.documentElement.classList.remove(LAUNCH_CLASS, LAUNCH_OUT_CLASS);
}
