import { useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { Home, Package, Plus, BarChart2, User } from "lucide-react";
import { BellIcon } from "@/components/BellIcon";
import { cn } from "@/lib/utils";
import { useUnackedRecalls } from "@/hooks/useUnackedRecalls";
import { AddSheet } from "@/components/AddSheet";

const tabs = [
  { to: "/home", label: "Home", icon: Home },
  { to: "/tracking", label: "Track", icon: BarChart2 },
  { to: "/alerts", label: "Alerts", icon: BellIcon },
] as const;

const rightTabs = [
  { to: "/products", label: "Products", icon: Package },
  { to: "/profile", label: "Profile", icon: User },
] as const;

export function BottomNav() {
  const { pathname } = useLocation();
  const unackedRecalls = useUnackedRecalls();
  const [addOpen, setAddOpen] = useState(false);

  return (
    <>
      <AddSheet open={addOpen} onOpenChange={setAddOpen} />
      <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white"
      style={{ boxShadow: "0 -2px 16px rgba(0,0,0,0.06)" }}
    >
      {/* Three columns — left tabs | FAB | right tabs — so the "+" sits at
          the true center even though there are 3 tabs on the left and 2 on
          the right (a single flex row of 6 pushed it off-center). */}
      <div className="mx-auto grid max-w-md grid-cols-[1fr_auto_1fr] items-end px-2 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-2 sm:px-4">
        <div className="flex items-end">
        {tabs.map((t) => (
          <TabItem
            key={t.to}
            {...t}
            active={
              t.to === "/tracking"
                ? pathname === "/tracking" || pathname === "/first-foods"
                : pathname === t.to
            }
            badge={t.to === "/alerts" ? unackedRecalls : 0}
          />
        ))}
        </div>

        {/* Center Add FAB — opens the quick-add sheet */}
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="relative flex w-16 flex-col items-center gap-0.5 py-1"
          aria-label="Add"
          aria-haspopup="dialog"
          aria-expanded={addOpen}
        >
          <div
            className="-mt-8 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white ring-4 ring-white transition-transform duration-150 hover:scale-105 active:scale-95"
            style={{ boxShadow: "0 4px 16px rgba(44,95,90,0.35)" }}
          >
            <Plus className="h-6 w-6" strokeWidth={2.5} />
          </div>
          <span className="font-body text-[10px] font-medium tracking-[0.04em] text-muted-foreground">
            Add
          </span>
        </button>

        <div className="flex items-end">
        {rightTabs.map((t) => (
          <TabItem
            key={t.to}
            {...t}
            active={t.to === "/profile" ? pathname.startsWith("/profile") : pathname === t.to}
          />
        ))}
        </div>
        </div>
      </nav>
    </>
  );
}

function TabItem({
  to,
  label,
  icon: Icon,
  active,
  badge = 0,
}: {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  badge?: number;
}) {
  return (
    <Link
      to={to}
      className={cn(
        "relative flex flex-1 flex-col items-center gap-0.5 py-1 transition-colors duration-150",
        active ? "text-primary" : "text-muted-foreground hover:text-foreground/70",
      )}
    >
      <div className="relative">
        <Icon className="h-5 w-5" />
        {badge > 0 && (
          <span
            aria-label={`${badge} unread recall${badge === 1 ? "" : "s"}`}
            className="absolute -right-2 -top-1.5 inline-flex min-h-[16px] min-w-[16px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground"
          >
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </div>
      <span
        className={cn(
          "font-body text-[10px] font-medium tracking-[0.04em]",
          active ? "text-primary" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
    </Link>
  );
}
