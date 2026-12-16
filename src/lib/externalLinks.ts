import { openUrl } from "@/lib/browser";
import { isNativeApp } from "@/lib/isNativeApp";

/**
 * Inside the iPhone app, a plain `<a target="_blank">` asks the web view for
 * a new window, which it never opens — so the link does nothing. Reported
 * bug: a recall's "Read details" and "Verify on FDA.gov" buttons on the
 * Alerts screen didn't open anything.
 *
 * This listener catches every new-window link to an outside https page and
 * opens it with openUrl (an in-app Safari sheet on iPhone) instead, so all
 * `target="_blank"` links work without changing each one. Web browsers are
 * left alone.
 */
export function externalUrlForClick(event: MouseEvent, origin: string): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  const target = event.target as Element | null;
  const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!anchor) return null;
  if ((anchor.getAttribute("target") ?? "").toLowerCase() !== "_blank") return null;
  let url: URL;
  try {
    url = new URL(anchor.getAttribute("href") ?? "", origin);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.href;
}

export function installNativeExternalLinks(): () => void {
  if (typeof window === "undefined" || !isNativeApp()) return () => {};
  const onClick = (event: MouseEvent) => {
    const href = externalUrlForClick(event, window.location.origin);
    if (!href) return;
    event.preventDefault();
    void openUrl(href);
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
