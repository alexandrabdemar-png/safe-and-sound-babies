/**
 * SplashScreen — shown during app load / auth transitions.
 *
 * The same hands-and-name artwork as the iPhone opening screen.
 */
import logoHands from "@/assets/logo-hands.webp";
import "@fontsource/marcellus/400.css";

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
      <img src={logoHands} alt="" width={768} height={768} fetchPriority="high" style={{ width: "21vmax", height: "21vmax", objectFit: "contain" }} />
      <p className="launch-splash-name" style={{ fontSize: "3.4vmax" }}>Peace of <i>Mine</i></p>
    </div>
  );
}
