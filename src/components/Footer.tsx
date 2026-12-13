import { Link } from "@tanstack/react-router";
import { Logo } from "@/components/Logo";

export function Footer() {
  return (
    <footer className="w-full border-t border-border/60 bg-background py-10">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-center justify-between gap-6 md:flex-row">
          {/* Brand mark */}
          <div className="flex items-center">
            <Logo />
          </div>

          {/* Wraps on phones — a single nowrap row ran off-screen and cut
              off "Recall Search". Dots only appear from sm: up. */}
          <nav
            aria-label="Footer"
            className="flex max-w-full flex-wrap items-center justify-center gap-x-5 gap-y-2 text-center"
          >
            {([
              { to: "/recall-search", label: "Recall Search" },
              { to: "/terms", label: "Terms & Conditions" },
              { to: "/privacy-policy", label: "Privacy Policy" },
              { to: "/support", label: "Support" },
            ] as const).map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className="font-body text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {l.label}
              </Link>
            ))}
            <p className="w-full font-body text-sm text-muted-foreground md:w-auto">
              For the little things that matter.
            </p>
          </nav>

          <p className="font-body text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} Peace of Mine.
          </p>
        </div>
      </div>
    </footer>
  );
}
