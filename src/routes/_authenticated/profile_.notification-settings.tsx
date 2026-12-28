import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ChevronLeft, Package, PauseCircle, Globe, Smartphone } from "lucide-react";
import { BellIcon } from "@/components/BellIcon";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import {
  getWebPushSubscriptionStatus,
  isWebPushSupported,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from "@/lib/webPush";
import { sendTestPushNotification } from "@/lib/pushTest.functions";
import { settleWithin } from "@/lib/promiseTimeout";

export const Route = createFileRoute(
  "/_authenticated/profile_/notification-settings",
)({
  ssr: false,
  component: NotificationSettingsPage,
  head: () => ({ meta: [
      { name: "description", content: "Notification Settings in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:title", content: "Notification Settings \u2014 Peace of Mine" },
      { property: "og:description", content: "Notification Settings in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },{ title: "Notification Settings — Peace of Mine" }] }),
});

type AlertSettings = {
  recalls_enabled: boolean;
  replacement_enabled: boolean;
};

type NotifPrefs = {
  expiry_advance_days: number;
  paused_until: string | null;
};

const ADVANCE_OPTIONS = [7, 14, 30] as const;
const PAUSE_OPTIONS = [
  { label: "1 week", days: 7 },
  { label: "2 weeks", days: 14 },
] as const;

function NotificationSettingsPage() {
  const navigate = useNavigate();
  const [alertSettings, setAlertSettings] = useState<AlertSettings>({
    recalls_enabled: true,
    replacement_enabled: true,
  });
  const [prefs, setPrefs] = useState<NotifPrefs>({
    expiry_advance_days: 30,
    paused_until: null,
  });
  const [loading, setLoading] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [webPushSubscribed, setWebPushSubscribed] = useState(false);
  const [webPushBusy, setWebPushBusy] = useState(false);
  const [isNative, setIsNative] = useState(false);
  const [nativeTokenRegistered, setNativeTokenRegistered] = useState(false);
  const [sendingTestPush, setSendingTestPush] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let uid: string | null = null;
      // The saved choices come first and always end the loading state: a
      // slow or failing device check below must never leave the buttons
      // greyed out (it did on iPhone, where the browser-push check throws).
      try {
        const { data: { session } } = await settleWithin(supabase.auth.getSession(), 10000, "Sign-in check");
        uid = session?.user?.id ?? null;
        if (!uid || cancelled) return;
        setUserId(uid);

        const [alertRes, prefRes] = await settleWithin(
          Promise.all([
            (supabase as any)
              .from("user_notification_settings")
              .select("recalls_enabled, replacement_enabled")
              .eq("user_id", uid)
              .maybeSingle(),
            (supabase as any)
              .from("notification_preferences")
              .select("expiry_advance_days, paused_until")
              .eq("user_id", uid)
              .maybeSingle(),
          ]),
          10000,
          "Notification settings",
        );
        if (cancelled) return;
        if (alertRes.data) setAlertSettings(alertRes.data as AlertSettings);
        if (prefRes.data) setPrefs(prefRes.data as NotifPrefs);
        if (alertRes.error || prefRes.error) toast.error("Couldn't load your saved settings. Showing the defaults.");
      } catch {
        if (!cancelled) toast.error("Couldn't load your saved settings. Showing the defaults.");
      } finally {
        if (!cancelled) setLoading(false);
      }
      if (!uid || cancelled) return;

      try {
        if (isWebPushSupported()) {
          const subscribed = await settleWithin(getWebPushSubscriptionStatus(), 5000, "Browser notification check");
          if (!cancelled) setWebPushSubscribed(subscribed);
        }
      } catch {
        // Unknown — leave the "Enable" button showing.
      }

      try {
        const { Capacitor } = await import("@capacitor/core");
        if (Capacitor.isNativePlatform()) {
          if (!cancelled) setIsNative(true);
          const { data: profileData } = await (supabase as any)
            .from("profiles")
            .select("apns_device_token")
            .eq("user_id", uid)
            .maybeSingle();
          if (!cancelled) setNativeTokenRegistered(Boolean(profileData?.apns_device_token));
        }
      } catch {
        // Capacitor not available — web build, nothing to check
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function sendTestPush() {
    setSendingTestPush(true);
    try {
      const result = await sendTestPushNotification();
      if (result.ok) {
        toast.success("Test notification sent — it should arrive any second.");
      } else if (result.reason === "no_token") {
        toast.error(
          "No device is registered for push yet. Fully close and reopen the app, then make sure you allowed notifications when asked.",
        );
      } else {
        toast.error(`Apple rejected the test push: ${result.reason}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send the test notification.");
    } finally {
      setSendingTestPush(false);
    }
  }

  async function toggleWebPush() {
    setWebPushBusy(true);
    if (webPushSubscribed) {
      await unsubscribeFromWebPush();
      setWebPushSubscribed(false);
    } else {
      const result = await subscribeToWebPush();
      if (result.ok) {
        setWebPushSubscribed(true);
        toast.success("Browser notifications enabled");
      } else {
        const messages: Record<string, string> = {
          unsupported: "This browser doesn't support push notifications.",
          not_configured: "Browser notifications aren't set up yet.",
          not_signed_in: "Please sign in again to enable browser notifications.",
          permission_denied: "Notification permission was denied — check your browser settings.",
          save_failed: "Couldn't save your subscription. Please try again.",
        };
        toast.error(messages[result.reason] ?? "Couldn't enable browser notifications.");
      }
    }
    setWebPushBusy(false);
  }

  async function toggleAlert(field: keyof AlertSettings) {
    if (!userId) return;
    const next = { ...alertSettings, [field]: !alertSettings[field] };
    setAlertSettings(next);
    const { error } = await (supabase as any)
      .from("user_notification_settings")
      .upsert({ user_id: userId, ...next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) {
      toast.error("Could not save setting");
      setAlertSettings(alertSettings);
    }
  }

  async function savePrefs(next: NotifPrefs) {
    if (!userId) return;
    const previous = prefs;
    setSavingPrefs(true);
    setPrefs(next);
    const { error } = await (supabase as any)
      .from("notification_preferences")
      .upsert({ user_id: userId, ...next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    setSavingPrefs(false);
    if (error) {
      setPrefs(previous);
      toast.error("Could not save preferences");
    } else {
      toast.success("Preferences saved");
    }
  }

  function pauseAlerts(days: number) {
    const until = new Date();
    until.setDate(until.getDate() + days);
    savePrefs({ ...prefs, paused_until: until.toISOString() });
  }

  function resumeAlerts() {
    savePrefs({ ...prefs, paused_until: null });
  }

  const isPaused = prefs.paused_until && new Date(prefs.paused_until) > new Date();
  const pausedUntilLabel = isPaused
    ? new Date(prefs.paused_until!).toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : null;

  return (
    <div role="main" className="flex min-h-screen flex-col bg-background">
      <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-border/60 bg-background/95 px-4 py-3 backdrop-blur">
        <button
          type="button"
          aria-label="Back to Profile"
          onClick={() => navigate({ to: "/profile" })}
          className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <BellIcon className="h-5 w-5 text-accent" />
        <h1 className="font-display text-base font-semibold">Notification Settings</h1>
      </div>

      <div className="mx-auto w-full max-w-lg px-4 py-6 space-y-6">
        <p className="font-body text-sm text-muted-foreground px-1">
          Gentle, timely nudges — only when something needs your attention.
        </p>

        <div>
          <SectionLabel>Push notifications</SectionLabel>
          <div className="rounded-3xl border border-border/60 bg-card divide-y divide-border/40">
            <SettingRow
              label="Safety recalls"
              description="A push alert and an email when a product you've logged is recalled."
              checked={alertSettings.recalls_enabled}
              onToggle={() => toggleAlert("recalls_enabled")}
              disabled={loading}
            />
            {isWebPushSupported() && (
              <div className="flex items-center gap-4 px-5 py-4">
                <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="flex-1">
                  <p className="font-body text-sm font-medium text-foreground">
                    Browser notifications
                  </p>
                  <p className="font-body text-xs text-muted-foreground mt-0.5">
                    {webPushSubscribed
                      ? "Enabled for this browser."
                      : "Get recall alerts here even when the app tab is closed."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleWebPush}
                  disabled={loading || webPushBusy}
                  className={`rounded-full border px-4 py-1.5 font-body text-xs font-medium transition-colors disabled:opacity-50 ${
                    webPushSubscribed
                      ? "border-border/60 text-muted-foreground hover:border-destructive/60 hover:text-destructive"
                      : "border-primary bg-primary text-primary-foreground"
                  }`}
                >
                  {webPushSubscribed ? "Turn off" : "Enable"}
                </button>
              </div>
            )}
          </div>
        </div>

        {isNative && (
          <div>
            <SectionLabel>Test push notifications</SectionLabel>
            <div className="rounded-3xl border border-border/60 bg-card p-5 space-y-3">
              <div className="flex items-start gap-3">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                <div className="flex-1">
                  <p className="font-body text-sm font-medium text-foreground">
                    {loading
                      ? "Checking this device…"
                      : nativeTokenRegistered
                        ? "This device is registered for push."
                        : "This device isn't registered for push yet."}
                  </p>
                  <p className="font-body text-xs text-muted-foreground mt-0.5">
                    Send yourself a test notification to confirm it actually arrives, instead of
                    waiting for a real recall or reminder.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={sendTestPush}
                disabled={loading || sendingTestPush}
                className="w-full rounded-full border border-primary bg-primary py-2 font-body text-xs font-medium text-primary-foreground transition-colors disabled:opacity-50"
              >
                {sendingTestPush ? "Sending…" : "Send test notification"}
              </button>
            </div>
          </div>
        )}

        <div>
          <SectionLabel>Replacement notifications</SectionLabel>
          <div className="rounded-3xl border border-border/60 bg-card divide-y divide-border/40">
            <SettingRow
              label="Replacement reminders"
              description="In-app reminders and push notifications when a saved product approaches its replacement or expiration date. Push notifications require permission on your device."
              checked={alertSettings.replacement_enabled}
              onToggle={() => toggleAlert("replacement_enabled")}
              disabled={loading}
            />
          </div>
        </div>

        <div>
          <SectionLabel>Notification preferences</SectionLabel>
          <div className="rounded-3xl border border-border/60 bg-card divide-y divide-border/40">

            <div className="px-5 py-4">
              <div className="flex items-center gap-2 mb-1">
                <Package className="h-3.5 w-3.5 text-muted-foreground" />
                <p className="font-body text-sm font-medium">Product reminders — how far ahead</p>
              </div>
              <p className="font-body text-xs text-muted-foreground mb-3">
                How many days before a replacement date to show the reminder.
              </p>
              <div className="flex gap-2">
                {ADVANCE_OPTIONS.map((days) => (
                  <button
                    key={days}
                    type="button"
                    disabled={loading || savingPrefs}
                    aria-pressed={prefs.expiry_advance_days === days}
                            onClick={() => savePrefs({ ...prefs, expiry_advance_days: days })}
                    className={`flex-1 rounded-full border py-2 font-body text-xs font-medium transition-colors ${
                      prefs.expiry_advance_days === days
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/60 bg-background text-muted-foreground hover:border-primary/60"
                    }`}
                  >
                    {days} days
                  </button>
                ))}
              </div>
            </div>

            <div className="px-5 py-4">
              <div className="flex items-center gap-2 mb-1">
                <PauseCircle className="h-3.5 w-3.5 text-muted-foreground" />
                <p className="font-body text-sm font-medium">Pause non-recall alerts</p>
              </div>
              <p className="font-body text-xs text-muted-foreground mb-3">
                Temporarily hide the daily safety tip and product reminders. This toggle doesn't
                apply to recall alerts — those stay on.
              </p>
              {isPaused ? (
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="rounded-full bg-amber-100 border border-amber-200 px-3 py-1.5 font-body text-xs font-semibold text-amber-800">
                    Paused until {pausedUntilLabel}
                  </span>
                  <button
                    type="button"
                    onClick={resumeAlerts}
                    disabled={savingPrefs}
                    className="rounded-full border border-border/60 px-3 py-1.5 font-body text-xs text-muted-foreground hover:border-primary/60 disabled:opacity-50"
                  >
                    Resume now
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  {PAUSE_OPTIONS.map((opt) => (
                    <button
                      key={opt.days}
                      type="button"
                      disabled={loading || savingPrefs}
                      onClick={() => pauseAlerts(opt.days)}
                      className="rounded-full border border-border/60 bg-background px-4 py-1.5 font-body text-xs text-muted-foreground hover:border-primary/60 disabled:opacity-50"
                    >
                      Pause {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-body text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1 mb-2">
      {children}
    </p>
  );
}

function SettingRow({
  label,
  description,
  checked,
  onToggle,
  disabled,
}: {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-4 px-5 py-4">
      <div className="flex-1">
        <p className="font-body text-sm font-medium text-foreground">{label}</p>
        <p className="font-body text-xs text-muted-foreground mt-0.5">{description}</p>
      </div>
      <Switch aria-label={label} checked={checked} onCheckedChange={onToggle} disabled={disabled} />
    </div>
  );
}
