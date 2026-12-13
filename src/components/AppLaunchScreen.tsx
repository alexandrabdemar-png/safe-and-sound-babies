/**
 * Branded launch screen for the iPhone/iPad app: the Peace of Mine wordmark
 * with the hand-drawn category icons from the landing page. Rendered into
 * every page by the root shell but hidden unless <html> carries the launch
 * class, which only the app sets on a cold start (src/lib/launchScreen.ts).
 *
 * Icons are small WebP copies of src/assets/hd-*.png (192px, ~144 KB for
 * all twelve) so the launch screen itself never slows the launch.
 */
import "@fontsource/marcellus/400.css";
import "@fontsource/cormorant/300-italic.css";
import carseat from "@/assets/launch/carseat.webp";
import crib from "@/assets/launch/crib.webp";
import stroller from "@/assets/launch/stroller.webp";
import carrier from "@/assets/launch/carrier.webp";
import packnplay from "@/assets/launch/packnplay.webp";
import swaddle from "@/assets/launch/swaddle.webp";
import pacifier from "@/assets/launch/pacifier.webp";
import formula from "@/assets/launch/formula.webp";
import breastmilk from "@/assets/launch/breastmilk.webp";
import babyfood from "@/assets/launch/babyfood.webp";
import bouncer from "@/assets/launch/bouncer.webp";
import blocks from "@/assets/launch/blocks.webp";
import { LAUNCH_CLASS, LAUNCH_ELEMENT_ID, LAUNCH_OUT_CLASS } from "@/lib/launchScreen";

const ICONS = [
  carseat, crib, stroller, carrier,
  packnplay, swaddle, pacifier, formula,
  breastmilk, babyfood, bouncer, blocks,
];

const css = `
#${LAUNCH_ELEMENT_ID}{display:none}
html.${LAUNCH_CLASS}{background:#FAF8F5}
html.${LAUNCH_CLASS} body{overflow:hidden}
html.${LAUNCH_CLASS} #${LAUNCH_ELEMENT_ID}{
  display:flex;position:fixed;inset:0;z-index:2147483000;
  flex-direction:column;align-items:center;justify-content:center;
  gap:36px;background:#FAF8F5;
  padding:env(safe-area-inset-top) 28px env(safe-area-inset-bottom);
  transition:opacity 320ms ease;opacity:1;
}
html.${LAUNCH_OUT_CLASS} #${LAUNCH_ELEMENT_ID}{opacity:0;pointer-events:none}
.pom-l-word{font-family:"Marcellus",Georgia,serif;font-size:34px;letter-spacing:.02em;
  color:#2B2622;line-height:1;white-space:nowrap;animation:pom-l-in 600ms ease both}
.pom-l-tag{margin-top:12px;font-family:"Cormorant",Georgia,serif;font-style:italic;
  font-weight:300;font-size:18px;color:#605C58;text-align:center;
  animation:pom-l-in 600ms 150ms ease both}
.pom-l-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;
  width:100%;max-width:320px}
.pom-l-dot{aspect-ratio:1;border-radius:9999px;background:#F2EDE3;
  display:flex;align-items:center;justify-content:center;padding:12%;
  animation:pom-l-pop 520ms cubic-bezier(.2,.8,.3,1.2) both,
            pom-l-breathe 3.2s ease-in-out infinite}
.pom-l-dot img{width:100%;height:100%;object-fit:contain}
@keyframes pom-l-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes pom-l-pop{from{opacity:0;transform:scale(.7)}to{opacity:1;transform:scale(1)}}
@keyframes pom-l-breathe{0%,100%{translate:0 0}50%{translate:0 -3px}}
@media (prefers-reduced-motion:reduce){
  .pom-l-word,.pom-l-tag,.pom-l-dot{animation:none}
}
`;

export function AppLaunchScreen() {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <div id={LAUNCH_ELEMENT_ID} aria-hidden="true">
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <span className="pom-l-word">
            Peace of <span style={{ fontStyle: "italic" }}>Mine</span>
          </span>
          <span className="pom-l-tag">Stay on top of every safety milestone.</span>
        </div>
        <div className="pom-l-grid">
          {ICONS.map((src, i) => (
            <div
              key={src}
              className="pom-l-dot"
              style={{ animationDelay: `${200 + i * 60}ms, ${i * 180}ms` }}
            >
              <img src={src} alt="" width={96} height={96} decoding="async" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
