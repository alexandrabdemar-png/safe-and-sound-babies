import { AppLockSetting } from "@/components/AppLock";
import { logError } from "@/lib/sanitize-error";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { BottomNav } from "@/components/BottomNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  LogOut, User as UserIcon, Sparkles, Loader2, Plus, Trash2,
  Download, CreditCard, Shield, Share2, Gift, Copy, Check, HelpCircle, MessageSquare,
  FileText, KeyRound,
} from "lucide-react";
import { BellIcon } from "@/components/BellIcon";

import { useSubscription } from "@/hooks/useSubscription";
import { useProGate } from "@/hooks/useProGate";
import { useActiveChild, setActiveChildId } from "@/hooks/useActiveChild";
import { createPortalSession } from "@/utils/payments.functions";
import { isNativeApp } from "@/lib/isNativeApp";
import { exportUserData } from "@/utils/export.functions";
import { addChild } from "@/lib/children.functions";
import { deleteMyAccount } from "@/utils/deleteAccount.functions";
import { getStripeEnvironment } from "@/lib/stripe";
import { openUrl } from "@/lib/browser";
import { APP_VERSION, APP_STORE_URL } from "@/lib/constants";
import { shareLink as openShareSheet } from "@/lib/nativeFeatures";
import { extractFunctionsErrorMessage } from "@/lib/functionsError";
import { DevRoleSwitcher } from "@/components/DevRoleSwitcher";
import { amICatalogAdmin } from "@/lib/catalogModeration.functions";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { settleWithin } from '@/lib/promiseTimeout';




export const Route = createFileRoute("/_authenticated/profile")({
  ssr: false,
  component: ProfilePage,
  head: () => ({ meta: [
      { name: "description", content: "Profile in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:title", content: "Profile \u2014 Peace of Mine" },
      { property: "og:description", content: "Profile in Peace of Mine: baby safety, saved products, and family tracking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },{ title: "Profile — Peace of Mine" }] }),
});

function ProfilePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState<string | null>(null);
  const checkCatalogAdmin = useServerFn(amICatalogAdmin);
  const catalogAdmin = useQuery({
    queryKey: ["catalog-admin"],
    queryFn: () => checkCatalogAdmin(),
    staleTime: 5 * 60 * 1000,
  });

  const { isPro, subscription, loading: subLoading } = useSubscription();
  const { requirePro } = useProGate();
  const { children, refresh: refreshChildren } = useActiveChild();
  const [newChildName, setNewChildName] = useState("");
  const [addingChild, setAddingChild] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
  }, []);

  async function signOut() {
    try {
      await queryClient.cancelQueries();
      queryClient.clear();
      const { error } = await settleWithin(supabase.auth.signOut({ scope: 'local' }), 10000, 'Sign-out');
      if (error) throw error;
      toast.success("Signed out");
      navigate({ to: "/auth", replace: true });
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not sign out. Please try again.'); }
  }

  async function handleManage() {
    // App Store subscriptions are managed by Apple — open Apple's own
    // subscription management (works on iPhone, iPad and the web).
    if (subscription?.payment_provider === 'apple') {
      await openUrl('https://apps.apple.com/account/subscriptions');
      return;
    }
    // A web (Stripe) plan can't be changed from inside the App Store app
    // (Guideline 3.1.1) — access still works here.
    if (isNativeApp()) {
      toast.info("This plan was purchased outside the App Store, so it can't be changed in this app. Your Pro access still works here.");
      return;
    }
    setPortalLoading(true);
    try {
      const result = await createPortalSession({
        data: { returnUrl: window.location.href, environment: getStripeEnvironment() },
      });
      if ('error' in result) throw new Error(result.error);
      await openUrl(result.url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open billing portal');
    } finally { setPortalLoading(false); }
  }

  async function handleAddChild(e: React.FormEvent) {
    e.preventDefault();
    if (!newChildName.trim()) return;
    if (children.length >= 1 && !requirePro('Multi-child support', 'Free plan tracks one child. Upgrade to Pro to add siblings.')) {
      return;
    }
    setAddingChild(true);
    try {
      // The requirePro() check above is just a fast client-side UX gate —
      // addChild() re-checks Pro status server-side (see its own comment)
      // so this can't be bypassed by calling it directly.
      await addChild({ data: { name: newChildName.trim() } });
      setNewChildName("");
      await refreshChildren();
      toast.success('Child added');
    } catch (err) {
      logError("children insert error:", err);
      toast.error(err instanceof Error ? err.message : 'Could not add child');
    } finally {
      setAddingChild(false);
    }
  }

  async function handleDeleteChild(id: string) {
    if (children.length <= 1) {
      toast.error('You need at least one child');
      return;
    }
    if (!confirm('Remove this child and all their data?')) return;
    const { error } = await supabase.from('children').delete().eq('id', id);
    if (error) { toast.error(error.message); return; }
    setActiveChildId(null);
    await refreshChildren();
    toast.success('Removed');
  }

  async function handleDeleteAccount() {
    if (!deleteConfirm) { setDeleteConfirm(true); return; }
    setDeleting(true);
    try {
      // Server function cancels any Stripe subscription and deletes the
      // auth user; every public table cascades via ON DELETE CASCADE from
      // auth.users, so this removes children, emergency info, share links,
      // caregiver access, profiles (apns token), etc. in one go.
      const result = await deleteMyAccount();
      await supabase.auth.signOut();
      navigate({ to: "/auth" });
      if (result.stripeErrors && result.stripeErrors.length > 0) {
        toast.warning("Account deleted, but we couldn't cancel your subscription automatically. Please contact support.");
      } else {
        toast.success("Account deleted. We're sorry to see you go.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete account");
      setDeleting(false);
      setDeleteConfirm(false);
    }
  }


  async function handleExport() {
    if (!requirePro('Export your data', "Download a personal backup of everything you've saved — your children's profiles, tracked products, and logged moments — as a single file you can keep for your own records or use if you ever move your data elsewhere.")) return;
    setExporting(true);
    try {
      const data = await exportUserData();
      const json = JSON.stringify(data, null, 2);

      // A plain blob: URL handed to an anchor's .click() is unreliable in
      // Capacitor's native WebView (iOS in particular — programmatic file
      // downloads there are largely a no-op with no error, which matches
      // "export doesn't work": nothing throws, nothing happens). Detect the
      // native app and route through the same Capacitor Browser opener
      // already used for the Stripe portal link (src/lib/browser.ts),
      // using a self-contained data: URI since blob: URLs from this
      // WebView's own origin can't be resolved by the native browser sheet
      // it opens. The user can save/share the JSON from there.
      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const dataUri = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
        await openUrl(dataUri);
      } else {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `safesound-export-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed');
    } finally { setExporting(false); }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background pb-28">
      <header className="px-5 pt-10 pb-6 sm:px-6">
        <div className="mx-auto max-w-md">
          <h1 className="font-display text-3xl font-semibold tracking-tight">Profile</h1>
          <p className="mt-1 font-body text-sm text-muted-foreground">{email ?? ""}</p>
        </div>
      </header>

      <div className="mx-auto w-full max-w-md flex-1 px-5 sm:px-6 space-y-4">
        <DevRoleSwitcher />

        {/* Subscription card */}

        <section className="rounded-3xl border border-border/60 bg-card p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <p className="font-display text-base font-semibold">
                  {subLoading ? '…' : isPro ? 'Peace of Mine Pro' : 'Free plan'}
                </p>
                {isPro && subscription?.current_period_end && (
                  <p className="font-body text-xs text-muted-foreground">
                    {subscription.cancel_at_period_end ? 'Ends' : 'Renews'}{' '}
                    {new Date(subscription.current_period_end).toLocaleDateString()}
                  </p>
                )}
              </div>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            {isPro ? (
              <Button onClick={handleManage} variant="outline" className="flex-1 rounded-full" disabled={portalLoading}>
                {portalLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <><CreditCard className="h-4 w-4 mr-2" /> Manage</>}
              </Button>
            ) : (
              <Button asChild className="flex-1 rounded-full">
                <Link to="/pricing">Upgrade to Pro</Link>
              </Button>
            )}
          </div>
        </section>

        {/* Children */}
        <section className="rounded-3xl border border-border/60 bg-card p-5">
          <h2 className="font-display text-base font-semibold mb-3">Children</h2>
          <ul className="space-y-2 mb-4">
            {children.map((c) => (
              <ChildRow key={c.id} child={c} onRemove={() => handleDeleteChild(c.id)} disableRemove={children.length <= 1} />
            ))}
          </ul>
          <form onSubmit={handleAddChild} className="space-y-2">
            <Input
              placeholder="Name"
              value={newChildName}
              onChange={(e) => setNewChildName(e.target.value)}
              className="h-10 rounded-xl"
            />
            <Button type="submit" disabled={addingChild || !newChildName.trim()} className="w-full rounded-full">
              {addingChild ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Plus className="h-4 w-4 mr-2" /> Add child</>}
            </Button>
            {!isPro && children.length >= 1 && (
              <p className="text-xs text-muted-foreground text-center">Pro unlocks multiple children.</p>
            )}
          </form>
        </section>


        {/* Refer a friend */}
        <ReferFriendSection />

        {/* Co-parent invite section */}
        <CoParentInvite children={children} />

        {/* Tools */}
        <section className="rounded-3xl border border-border/60 bg-card p-5 space-y-2">
          <div>
            <Button onClick={handleExport} variant="ghost" className="w-full justify-start rounded-xl" disabled={exporting}>
              {exporting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}
              Export my data
              {!isPro && (
                <span className="ml-auto rounded-full bg-primary/15 px-2 py-0.5 font-body text-[10px] font-semibold uppercase tracking-wide text-primary">
                  Pro
                </span>
              )}
            </Button>
            <p className="px-3 pt-0.5 font-body text-xs leading-relaxed text-muted-foreground">
              A personal backup of everything you've saved — your children's profiles, tracked
              products, and logged moments — as one file you keep for yourself. Handy for your own
              records, or if you ever want to move your data elsewhere.
            </p>
          </div>
          <Button asChild variant="ghost" className="w-full justify-start rounded-xl">
            <Link to="/profile/notification-settings"><BellIcon className="h-4 w-4 mr-2" /> Notification Settings</Link>
          </Button>
          <Button
            variant="ghost"
            className="w-full justify-start rounded-xl"
            onClick={() => {
              // A dedicated flag, not just "safesound.homeProfileSetup":
              // Home's own load effect re-derives that value from whether
              // a home_profile row exists at all, which — without this
              // separate signal — would immediately override "pending"
              // back to "done" the moment it saw the (still-unedited) row,
              // before the user got a chance to change anything.
              try { localStorage.setItem("safesound.homeProfileEditing", "1"); } catch {}
              navigate({ to: "/home" });
            }}
          >
            <Gift className="h-4 w-4 mr-2" /> Edit home profile
          </Button>
          <Button asChild variant="ghost" className="w-full justify-start rounded-xl">
            <Link to="/profile/privacy-policy"><Shield className="h-4 w-4 mr-2" /> Privacy Policy</Link>
          </Button>
          <Button asChild variant="ghost" className="w-full justify-start rounded-xl">
            <Link to="/terms"><FileText className="h-4 w-4 mr-2" /> Terms of Service</Link>
          </Button>
          <Button asChild variant="ghost" className="w-full justify-start rounded-xl">
            <Link to="/profile/support"><HelpCircle className="h-4 w-4 mr-2" /> Help & Support</Link>
          </Button>
          {catalogAdmin.data?.isAdmin && (
            <Button asChild variant="ghost" className="w-full justify-start rounded-xl">
              <Link to="/profile/catalog-moderation">
                <Shield className="h-4 w-4 mr-2" /> Catalog moderation
              </Link>
            </Button>
          )}
          {catalogAdmin.data?.isAdmin && (
            <Button asChild variant="ghost" className="w-full justify-start rounded-xl">
              <Link to="/profile/recall-health">
                <Shield className="h-4 w-4 mr-2" /> Recall system check
              </Link>
            </Button>
          )}

        </section>

        {/* Account */}
        <section className="rounded-3xl border border-border/60 bg-card p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sand/50 text-accent">
              <UserIcon className="h-4 w-4" />
            </div>
            <div>
              <p className="font-display text-base font-semibold">Account</p>
              <p className="font-body text-xs text-muted-foreground">{email ?? ""}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-2">
            <Button asChild variant="outline" className="w-full rounded-full">
              <Link to="/profile/privacy-promise">
                <Shield className="mr-2 h-4 w-4" /> Privacy Promise
              </Link>
            </Button>
            <Button onClick={signOut} variant="outline" className="w-full rounded-full">
              <LogOut className="mr-2 h-4 w-4" /> Sign out
            </Button>
          </div>
        </section>

        {/* Change password */}
        <ChangePasswordSection />
        <AppLockSetting />


        {/* Share */}
        <ShareSection />

        {/* Feedback */}
        <FeedbackSection />

        {/* Delete account */}
        <section className="rounded-3xl border border-destructive/30 bg-card p-5 mb-6">
          {!deleteConfirm ? (
            <Button
              onClick={handleDeleteAccount}
              variant="ghost"
              className="w-full justify-start rounded-xl text-destructive hover:bg-destructive/5 hover:text-destructive"
            >
              <Trash2 className="h-4 w-4 mr-2" /> Delete my account
            </Button>
          ) : (
            <div className="space-y-3">
              <div className="rounded-2xl bg-destructive/8 border border-destructive/20 px-4 py-3">
                <p className="font-body text-sm font-semibold text-destructive mb-1">Are you sure?</p>
                <p className="font-body text-xs text-muted-foreground leading-relaxed">
                  This will permanently delete your account and all data — children, products, moments, and safety alerts. This cannot be undone.
                </p>
                {subscription?.payment_provider === 'apple' && isPro && (
                  <p className="mt-2 font-body text-xs text-muted-foreground leading-relaxed">
                    Your Pro subscription is billed by Apple and is <strong>not</strong> cancelled by deleting your account.{' '}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => { void openUrl('https://apps.apple.com/account/subscriptions'); }}
                    >
                      Cancel it in your App Store subscriptions
                    </button>{' '}
                    first to stop future charges.
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1 rounded-full"
                  onClick={() => setDeleteConfirm(false)}
                  disabled={deleting}
                >
                  Cancel
                </Button>
                <Button
                  className="flex-1 rounded-full bg-destructive hover:bg-destructive/90 text-white"
                  onClick={handleDeleteAccount}
                  disabled={deleting}
                >
                  {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Yes, delete everything"}
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>

      <p className="mt-2 mb-6 text-center font-body text-xs text-muted-foreground/50">
        Version {APP_VERSION}
      </p>

      <BottomNav />
    </div>
  );
}

/**
 * Signed-in password change. Lovable Cloud may require current_password for
 * signed-in updates (the recovery/reset screen is exempt), so we collect it
 * and send it alongside the new password.
 */
function ChangePasswordSection() {
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error("Choose a password with at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Those passwords don't match.");
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
        // current_password is accepted by Lovable Cloud auth for signed-in changes
        current_password: currentPassword,
      });
      if (error) throw error;
      toast.success("Password updated.");
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setOpen(false);
    } catch (err) {
      logError("profile.changePassword", err);
      toast.error(err instanceof Error ? err.message : "Couldn't update your password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-3xl border border-border/60 bg-card p-5">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sand/50 text-accent">
          <KeyRound className="h-4 w-4" />
        </div>
        <div>
          <p className="font-display text-base font-semibold">Password</p>
          <p className="font-body text-xs text-muted-foreground">
            Change the password you use to sign in
          </p>
        </div>
      </div>
      {!open ? (
        <Button
          onClick={() => setOpen(true)}
          variant="outline"
          className="mt-4 w-full rounded-full"
        >
          Change password
        </Button>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 space-y-2">
          <Input
            type="password"
            autoComplete="current-password"
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <Input
            type="password"
            autoComplete="new-password"
            placeholder="New password (8+ characters)"
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Input
            type="password"
            autoComplete="new-password"
            placeholder="Confirm new password"
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={saving} className="flex-1 rounded-full">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="rounded-full"
              onClick={() => { setOpen(false); setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}


function ChildRow({
  child,
  onRemove,
  disableRemove,
}: {
  child: { id: string; name: string };
  onRemove: () => void;
  disableRemove: boolean;
}) {
  return (
    <li className="rounded-2xl bg-muted/40 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-body text-sm font-medium">{child.name}</p>
        <Button variant="ghost" size="icon" onClick={onRemove} disabled={disableRemove}>
          <Trash2 className="h-4 w-4 text-muted-foreground" />
        </Button>
      </div>
    </li>
  );
}

function ReferFriendSection() {
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      const user = data.user;
      if (!user) return;
      let referralCode: string = user.user_metadata?.referral_code ?? "";
      if (!referralCode) {
        referralCode = user.id.replace(/-/g, "").slice(0, 8).toUpperCase();
        await supabase.auth.updateUser({ data: { referral_code: referralCode } });
      }
      setCode(referralCode);
    })();
  }, []);

  const referralUrl = code ? `${typeof window !== "undefined" ? window.location.origin : ""}/auth?ref=${code}` : "";

  function copyLink() {
    if (!referralUrl) return;
    const done = () => {
      setCopied(true);
      toast.success("Referral link copied", { description: referralUrl });
      setTimeout(() => setCopied(false), 2500);
    };
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(referralUrl).then(done).catch(() => {
        toast("Copy this link", { description: referralUrl });
      });
    } else {
      toast("Copy this link", { description: referralUrl });
    }
  }

  async function shareLink() {
    if (!referralUrl) return;
    // Web Share is only available on (mostly mobile) browsers and requires a
    // user gesture; on desktop it's absent or throws, so always fall back to
    // copying the link and telling the user what happened.
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Peace of Mine — baby safety app",
          text: "I've been using Peace of Mine to track recalls and safety milestones for my baby. Try it free:",
          url: referralUrl,
        });
        return;
      } catch (err) {
        // User cancelled the native sheet — don't nag them with a fallback.
        if ((err as DOMException)?.name === "AbortError") return;
      }
    }
    copyLink();
  }


  return (
    <section className="rounded-3xl border border-border/60 bg-card p-5">
      <div className="flex items-center gap-3 mb-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-amber-600">
          <Gift className="h-4 w-4" />
        </div>
        <div>
          <p className="font-display text-base font-semibold">Share Peace of Mine</p>
          <p className="font-body text-xs text-muted-foreground">Help another family stay on top of recalls</p>
        </div>
      </div>
      <p className="mb-4 font-body text-xs text-muted-foreground leading-relaxed">
        Send your link to another parent or caregiver. Recall alerts and replacement reminders are free for every family.
      </p>
      {code ? (
        <div className="space-y-3">
          <div className="rounded-2xl border border-border/60 bg-muted/30 px-4 py-3">
            <p className="font-body text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">Your referral code</p>
            <p className="font-display text-2xl font-semibold tracking-widest text-foreground">{code}</p>
          </div>
          <div className="flex gap-2">
            <Button onClick={copyLink} variant="outline" className="flex-1 rounded-full font-body text-xs">
              {copied ? <><Check className="mr-1.5 h-3.5 w-3.5 text-primary" /> Copied!</> : <><Copy className="mr-1.5 h-3.5 w-3.5" /> Copy link</>}
            </Button>
            <Button onClick={shareLink} className="flex-1 rounded-full font-body text-xs">
              <Share2 className="mr-1.5 h-3.5 w-3.5" /> Share
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex justify-center py-4">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      )}
    </section>
  );
}

function CoParentInvite({ children }: { children: { id: string; name: string }[] }) {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const { requirePro } = useProGate();

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    if (children.length === 0) {
      toast.error("Add a child before sharing access");
      return;
    }
    if (
      !requirePro(
        "Caregiver sharing",
        "Invite a co-parent, grandparent, or nanny to view and edit your child's profile, products, milestones, and alerts.",
      )
    ) {
      return;
    }
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-caregiver-invite", {
        body: { childIds: children.map((c) => c.id), email: email.trim(), role: "editor" },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setSent(true);
    } catch (err) {
      toast.error(await extractFunctionsErrorMessage(err, "Could not send invite"));
    } finally {
      setSending(false);
    }
  }

  const childNames = children.map((c) => c.name).join(" & ");

  return (
    <section className="rounded-3xl border border-border/60 bg-card p-5">
      <div className="flex items-center gap-3 mb-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sand/50 text-accent">
          <Share2 className="h-4 w-4" />
        </div>
        <div>
          <p className="font-display text-base font-semibold">Share access with a co-parent or caregiver</p>
          <p className="font-body text-xs text-muted-foreground">Works for partners, grandparents, nannies, or any caregiver</p>
        </div>
      </div>
      <p className="mb-3 font-body text-xs text-muted-foreground leading-relaxed">
        Enter their email and they'll receive an invite link giving them access to view and edit{childNames ? ` ${childNames}'s` : ""} child profiles, products, milestones, and alerts.
      </p>
      {sent ? (
        <div className="rounded-2xl bg-primary/10 px-4 py-3">
          <p className="font-body text-sm text-foreground">
            Invite sent to <span className="font-semibold">{email}</span>. Once they open the link and sign in, they'll have access right away.
          </p>
          <p className="mt-1 font-body text-xs text-muted-foreground">
            The invite link expires in 7 days.
          </p>
          <button
            type="button"
            onClick={() => { setSent(false); setEmail(""); }}
            className="mt-2 font-body text-xs font-semibold text-primary underline underline-offset-2"
          >
            Invite another caregiver
          </button>
        </div>
      ) : (
        <form onSubmit={handleInvite} className="space-y-2">
          <Input
            type="email"
            placeholder="Co-parent or caregiver's email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-10 rounded-xl"
          />
          <Button type="submit" disabled={sending || !email.trim()} className="w-full rounded-full">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Share2 className="mr-2 h-4 w-4" /> Send access invite</>}
          </Button>
        </form>
      )}
      <Link
        to="/profile/caregivers"
        className="mt-3 block font-body text-xs font-semibold text-primary underline underline-offset-2"
      >
        Manage who has access
      </Link>
    </section>

  );
}

function ShareSection() {
  const [copied, setCopied] = useState(false);
  const shareMessage = "I've been using Peace of Mine to track baby safety recalls and milestones — it's really helpful for new parents. Download it on the App Store:";

  async function handleShare() {
    // Always share the public App Store listing — never the website or a
    // TestFlight beta link. Uses the native iPhone share sheet in the app.
    const shared = await openShareSheet({ title: "Peace of Mine", text: shareMessage, url: APP_STORE_URL });
    if (shared) return;
    navigator.clipboard.writeText(APP_STORE_URL).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      toast.success("App Store link copied");
    }).catch(() => toast("Share: " + APP_STORE_URL));
  }

  return (
    <section className="rounded-3xl border border-border/60 bg-card p-5">
      <div className="flex items-center gap-3 mb-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Share2 className="h-4 w-4" />
        </div>
        <div>
          <p className="font-display text-base font-semibold">Share Peace of Mine</p>
          <p className="font-body text-xs text-muted-foreground">Help other parents find us</p>
        </div>
      </div>
      <Button onClick={handleShare} className="w-full rounded-full">
        {copied ? <><Check className="mr-2 h-4 w-4" /> Copied!</> : <><Share2 className="mr-2 h-4 w-4" /> Share Peace of Mine</>}
      </Button>
    </section>
  );
}

const FEEDBACK_TYPES = ["Something isn't working", "Feature request", "General feedback"] as const;
type FeedbackType = (typeof FEEDBACK_TYPES)[number];

function FeedbackSection() {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<FeedbackType>("General feedback");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim()) return;
    setSubmitting(true);
    try {
      const { error } = await supabase.functions.invoke("submit-feedback", {
        body: { type, message: message.trim(), appVersion: APP_VERSION },
      });
      if (error) throw error;
      setDone(true);
      setMessage("");
    } catch (err) {
      toast.error(await extractFunctionsErrorMessage(err, "Could not send feedback — please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-3xl border border-border/60 bg-card p-5">
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); setDone(false); }}
        className="flex w-full items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <MessageSquare className="h-4 w-4" />
          </div>
          <div className="text-left">
            <p className="font-display text-base font-semibold">Share feedback</p>
            <p className="font-body text-xs text-muted-foreground">Help us improve Peace of Mine</p>
          </div>
        </div>
        <span className="text-muted-foreground text-lg leading-none">{open ? "−" : "+"}</span>
      </button>

      {open && (
        <div className="mt-4">
          {done ? (
            <div className="rounded-2xl bg-primary/8 border border-primary/20 px-4 py-4 text-center">
              <p className="font-display text-base font-semibold text-primary mb-1">Thank you — we read every message.</p>
              <p className="font-body text-xs text-muted-foreground">Your feedback helps make Peace of Mine better for every family.</p>
              <button type="button" onClick={() => { setDone(false); setOpen(false); }} className="mt-3 font-body text-xs font-medium text-primary underline underline-offset-2">
                Close
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block font-body text-xs font-medium text-muted-foreground mb-1.5">What type of feedback?</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as FeedbackType)}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 font-body text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40"
                >
                  {FEEDBACK_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-body text-xs font-medium text-muted-foreground mb-1.5">Your message</label>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Tell us what's on your mind…"
                  rows={4}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2.5 font-body text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/40 resize-none"
                />
              </div>
              <Button type="submit" disabled={submitting || !message.trim()} className="w-full rounded-full">
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send feedback"}
              </Button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

