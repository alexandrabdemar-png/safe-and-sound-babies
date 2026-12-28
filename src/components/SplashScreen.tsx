/**
 * SplashScreen — shown during app load / auth transitions.
 *
 * The same hands-and-name artwork as the iPhone opening screen.
 */
import openingLogo from "@/assets/borderless-opening-clean.png.asset.json";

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
        gap: "16px",
      }}
    >
      <img src={openingLogo.url} alt="" width={644} height={708} fetchPriority="high" style={{ width: "24vmax", height: "24vmax", objectFit: "contain" }} />
    </div>
  );
}
