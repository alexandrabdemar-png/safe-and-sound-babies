import { useEffect, useState } from "react";
import { ShieldAlert, Sparkles, Package, ClipboardList, ScanBarcode, Utensils, Milk, HeartPulse, Users, Gift, MessageCircle, Sun } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

const PAGES = [
  {
    title: "A little more peace of mind",
    subtitle: "Start with Home, Products, and Alerts for your family's safety picture.",
    features: [
      { icon: ShieldAlert, title: "Recall Radar & alerts", body: "Review recent official baby-product recalls and matches for the products you've saved." },
      { icon: Package, title: "Your products, together", body: "Keep gear, sizes, purchase details, and replacement or expiration dates in one place." },
      { icon: ScanBarcode, title: "Find a product your way", body: "Scan or type a barcode, search by name, or take a photo. Scanning and photo tools require Pro." },
      { icon: Sun, title: "Tips & replacement guidance", body: "Find daily safety tips on Home, plus personalized replacement guidance with Pro." },
    ],
  },
  {
    title: "The everyday, remembered",
    subtitle: "Open Track for foods, bottles, moments, and safety checklists. Use + for a quick entry.",
    features: [
      { icon: Utensils, title: "First Foods", body: "Log foods, allergens, and reaction notes. Scan packaged foods and explore their ingredients with Pro." },
      { icon: Milk, title: "Bottle tracking", body: "Track storage and freshness, with custom bottle reminders available in Pro." },
      { icon: Sparkles, title: "Moments & milestones", body: "Remember firsts and everyday moments, and find guidance connected to milestones you've logged." },
      { icon: ClipboardList, title: "Safety checklists", body: "Keep homecoming, home-safety, and travel preparations organized at your own pace." },
    ],
  },
  {
    title: "Support for your whole family",
    subtitle: "Your profile brings family settings, notifications, and help together.",
    features: [
      { icon: HeartPulse, title: "Emergency information", body: "Keep important allergy, medication, and emergency contact details handy." },
      { icon: Gift, title: "Before you buy or reuse", body: "Use the registry and hand-me-down checks to review gear before adding it to your family." },
      { icon: Users, title: "Care together with Pro", body: "Add multiple children, share access with caregivers, import receipts, and export your saved records." },
      { icon: MessageCircle, title: "Settings & support", body: "Manage notification preferences, find help, and send us feedback or an idea." },
    ],
  },
];

export function WelcomeIntroModal({ open, onDismiss }: { open: boolean; onDismiss: () => void }) {
  const [step, setStep] = useState(0);
  useEffect(() => { if (!open) setStep(0); }, [open]);
  const page = PAGES[step] ?? PAGES[0]!;
  const last = step === PAGES.length - 1;

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onDismiss(); }}>
      <DialogContent className="max-w-md rounded-3xl p-5 sm:p-6">
        <DialogHeader>
          <p className="text-xs font-medium uppercase tracking-widest text-primary">Welcome to Peace of Mine</p>
          <DialogTitle className="pr-6 font-display text-2xl leading-tight">{page.title}</DialogTitle>
          <DialogDescription className="font-body text-sm">{page.subtitle}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-4 py-2">
          {page.features.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary"><Icon className="h-4 w-4" /></span>
              <div className="min-w-0">
                <p className="font-body text-sm font-semibold text-foreground">{title}</p>
                <p className="mt-1 font-body text-xs leading-relaxed text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ul>
        <p role="status" className="text-center text-xs text-muted-foreground">{step + 1} of {PAGES.length}</p>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" className="min-h-11 rounded-full" onClick={() => { if (step > 0) setStep(step - 1); else onDismiss(); }}>{step > 0 ? "Back" : "Skip overview"}</Button>
          <Button className="min-h-11 rounded-full" onClick={() => { if (last) onDismiss(); else setStep(step + 1); }}>{last ? "Start exploring" : "Next"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
