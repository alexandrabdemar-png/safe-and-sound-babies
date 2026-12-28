import { ensureNativeSessionRestored } from "@/lib/nativeSessionBackup";
import { settleWithin } from '@/lib/promiseTimeout';
import { isNativeApp } from "@/lib/isNativeApp";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { supabase } from "@/integrations/supabase/client";
import "@fontsource/cormorant-garamond/400.css";
import "@fontsource/cormorant-garamond/400-italic.css";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant/300.css";
import "@fontsource/cormorant/300-italic.css";
import catCarseatAsset from "@/assets/refined-hd-carseat.png.asset.json";
import catPacifierAsset from "@/assets/refined-hd-pacifier.png.asset.json";
import catFormulaAsset from "@/assets/refined-hd-formula.png.asset.json";
import catBouncerAsset from "@/assets/refined-hd-bouncer.png.asset.json";
import catBlocksAsset from "@/assets/refined-hd-blocks.png.asset.json";
import catCribAsset from "@/assets/refined-hd-crib.png.asset.json";
import catStrollerAsset from "@/assets/refined-hd-stroller.png.asset.json";
import catPacknplayAsset from "@/assets/refined-hd-packnplay.png.asset.json";
import catSwaddleAsset from "@/assets/refined-hd-swaddle.png.asset.json";
import catCarrierAsset from "@/assets/refined-hd-carrier.png.asset.json";
import catBreastmilkAsset from "@/assets/refined-hd-breastmilk.png.asset.json";
import catBabyfoodAsset from "@/assets/refined-hd-babyfood.png.asset.json";


const catCarseat = catCarseatAsset.url;
const catPacifier = catPacifierAsset.url;
const catFormula = catFormulaAsset.url;
const catBouncer = catBouncerAsset.url;
const catBlocks = catBlocksAsset.url;
const catCrib = catCribAsset.url;
const catStroller = catStrollerAsset.url;
const catPacknplay = catPacknplayAsset.url;
const catSwaddle = catSwaddleAsset.url;
const catCarrier = catCarrierAsset.url;
const catBreastmilk = catBreastmilkAsset.url;
const catBabyfood = catBabyfoodAsset.url;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Peace of Mine — Baby Safety Tracking" },
      {
        name: "description",
        content:
          "Stay on top of safety milestones. Track car seats, pacifiers, cribs, and more with timely reminders.",
      },
      { property: "og:title", content: "Peace of Mine — Baby Safety Tracking" },
      {
        property: "og:description",
        content:
          "Stay on top of safety milestones. Track car seats, pacifiers, cribs, and more with timely reminders.",
      },
      { property: "og:url", content: "https://peaceofminebaby.com/" },
    ],
    links: [{ rel: "canonical", href: "https://peaceofminebaby.com/" }],
    scripts: [{
      type: "application/ld+json",
      children: JSON.stringify([
        {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "Peace of Mine",
          url: "https://peaceofminebaby.com/",
          description: "Baby safety tracking — recalls, milestones, and product safety reminders for parents.",
        },
        {
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Peace of Mine",
          url: "https://peaceofminebaby.com/",
          logo: "https://peaceofminebaby.com/app-icon-1024.png",
        },
      ]),
    }],
  }),
  component: Index,
});

const categories = [
  { name: "Car Seats", image: catCarseat },
  { name: "Cribs", image: catCrib },
  { name: "Strollers", image: catStroller },
  { name: "Carriers", image: catCarrier },
  { name: "Pack 'n Plays", image: catPacknplay },
  { name: "Swaddles", image: catSwaddle },
  { name: "Pacifiers", image: catPacifier, scale: "scale-[0.78]" },
  { name: "Formula", image: catFormula },
  { name: "Breast Milk", image: catBreastmilk },
  { name: "Baby Food", image: catBabyfood },
  { name: "Activity Gear", image: catBouncer },
  { name: "Toys", image: catBlocks },
];


function Index() {
  const navigate = useNavigate();
  // Inside the iPhone app, never show the marketing page: show a plain
  // splash, then go straight to Home (signed in) or the sign-in screen.
  const [nativeSplash, setNativeSplash] = useState(false);
  useLayoutEffect(() => {
    if (!isNativeApp()) return;
    setNativeSplash(true);
    settleWithin(ensureNativeSessionRestored()
      .then(() => supabase.auth.getSession()), 10000, 'App sign-in')
      .then(({ data }) => navigate({ to: data.session ? "/home" : "/auth", replace: true }))
      .catch(() => navigate({ to: "/auth", replace: true }));
  }, [navigate]);

  // Google/Apple sign-in redirects back to this bare origin once Google or
  // Apple's own auth server has finished (the OAuth broker doesn't route
  // through /auth/callback the way email/magic-link sign-in does) — without
  // this, a successful sign-in just silently lands here with no visible
  // change, since this marketing page has no other reason to check auth
  // state. /home re-routes on to /onboarding itself for a brand-new user,
  // so sending everyone here to /home first is safe either way.
  useEffect(() => {
    ensureNativeSessionRestored().then(() => supabase.auth.getSession()).then(({ data }) => {
      if (data.session) navigate({ to: "/home" });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) navigate({ to: "/home" });
    });
    return () => sub.subscription.unsubscribe();
  }, [navigate]);

  if (nativeSplash) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />

      {/* Hero Section */}
      <section className="relative w-full overflow-hidden px-4 pb-16 pt-12 sm:px-6 lg:px-8 lg:pb-24 lg:pt-20">
        <div className="mx-auto max-w-7xl">
          <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
            {/* Left: Copy */}
            <div className="flex flex-col items-start">
              <h1
                style={{
                  fontFamily: "'Cormorant', Georgia, serif",
                  fontWeight: 300,
                  color: "#2B2927",
                }}
                className="text-5xl leading-[1.08] sm:text-6xl lg:text-7xl"
              >
                Stay on top of every{" "}
                <em style={{ fontStyle: "italic", color: "#586C81" }}>safety</em>
                <br />
                milestone.
              </h1>

              <p
                style={{ color: "#605C58" }}
                className="mt-12 max-w-lg font-body text-base font-medium leading-relaxed sm:text-lg"
              >
                Track your baby's products and milestones in one place, with reminders to check for
                upcoming replacements, size changes, and fit as your child grows — plus alerts if a
                product you're tracking turns up in an official recall database.
              </p>

              <Link
                to="/auth"
                style={{
                  border: "1px solid #B8A899",
                  color: "#2B2927",
                  fontWeight: 400,
                  letterSpacing: "0.03em",
                }}
                className="mt-8 inline-flex items-center gap-2 rounded-full bg-transparent px-8 py-4 font-body text-base transition-all duration-150 hover:bg-card"
              >
                Get started free
              </Link>
              <p
                className="mt-5 font-body text-[0.6875rem] font-medium tracking-[0.1em] text-muted-foreground"
                style={{ textTransform: "uppercase" }}
              >
                Recommendations informed by AAP, CPSC, and other trusted safety guidance
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Categories Section — hand-drawn circles */}
      <section className="w-full px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-5xl">
          <div className="mb-14 text-center">
            <h2
              style={{
                fontFamily: "'Cormorant', Georgia, serif",
                fontWeight: 300,
                color: "#2B2927",
              }}
              className="text-4xl leading-[1.08] tracking-tight sm:text-5xl"
            >
              Track what matters
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 sm:gap-x-10 sm:gap-y-14 lg:grid-cols-4">
            {categories.map((cat) => (
              <div key={cat.name} className="flex flex-col items-center text-center">
                <div className="flex aspect-square w-full max-w-[180px] items-center justify-center overflow-hidden rounded-full bg-[#F5F1E8] p-6">
                  <img
                    src={cat.image}
                    alt={cat.name}
                    width={512}
                    height={512}
                    loading="lazy"
                    className={`h-full w-full object-contain ${"scale" in cat ? (cat as { scale?: string }).scale : ""}`}
                  />
                </div>

                <span className="mt-4 font-body text-sm font-medium text-foreground">
                  {cat.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Closing line */}
      <section className="w-full px-4 pb-16 sm:px-6 lg:px-8">
        <p
          style={{
            fontFamily: "'Cormorant', Georgia, serif",
            fontWeight: 300,
            color: "#605C58",
          }}
          className="mx-auto max-w-2xl text-center text-lg leading-[1.25] sm:text-xl"
        >
          Peace of Mine helps you remember the little things that are easy to forget and the
          things you haven't thought of yet.
        </p>
      </section>

      <Footer />
    </div>
  );
}
