/**
 * SplashScreen — shown during app load / auth transitions.
 *
 * Neutral transition after the installed iPhone launch image; no second logo.
 */

interface SplashScreenProps {
  className?: string;
}

export function SplashScreen({ className }: SplashScreenProps) {
  return (
    <div
      className={className}
      role="status"
      aria-label="Opening Peace of Mine"
      style={{
        minHeight: "100dvh",
        backgroundColor: "#f7f4ef",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "1.5vmax",
      }}
    >
    </div>
  );
}
