import { isNativeApp } from "@/lib/isNativeApp";
import { APP_STORE_REVIEW_URL } from "@/lib/constants";

/** Hand review links to the App Store rather than an in-app browser sheet. */
export function openAppStoreReview(): void {
  if (isNativeApp()) {
    window.location.href = APP_STORE_REVIEW_URL.replace("https://", "itms-apps://");
    return;
  }
  window.open(APP_STORE_REVIEW_URL, "_blank", "noopener,noreferrer");
}

/**
 * Opens a URL in an in-app browser when running inside Capacitor (iOS/Android),
 * falling back to window.open for web browsers.
 */
export async function openUrl(url: string): Promise<void> {
  try {
    // Dynamically import Capacitor Browser plugin — only available in native builds.
    // The import will fail gracefully in web environments.
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url, presentationStyle: "popover" });
  } catch {
    // Web fallback
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Opens Apple's "Subscriptions" screen. Inside the iPhone app the App Store
 * link goes straight to the system (an in-app browser sheet just spins on
 * that address and never hands over to the App Store).
 */
export function openAppleSubscriptions(): void {
  if (isNativeApp()) {
    window.location.href = "itms-apps://apps.apple.com/account/subscriptions";
    return;
  }
  window.open("https://apps.apple.com/account/subscriptions", "_blank", "noopener,noreferrer");
}
