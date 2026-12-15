/**
 * Lets the first screen tell the opening logo screen (LaunchSplash) that it
 * has finished loading, so the logo stays up until there is something to see.
 */
const EVENT = "pom:launch-ready";
let ready = false;

export function markLaunchReady(): void {
  if (ready || typeof window === "undefined") return;
  ready = true;
  window.dispatchEvent(new Event(EVENT));
}

export function onLaunchReady(callback: () => void): () => void {
  if (ready) {
    callback();
    return () => {};
  }
  window.addEventListener(EVENT, callback, { once: true });
  return () => window.removeEventListener(EVENT, callback);
}
