/**
 * Follows the iPhone "Text Size" / "Larger Text" setting (Dynamic Type).
 *
 * A web view ignores that setting unless the page asks for it. iOS exposes
 * the reader's chosen body size through the `-apple-system-body` font
 * keyword, so we measure it and scale the root font size by the same ratio.
 * Everything sized in rem (text, spacing, buttons) grows together.
 *
 * - 17px is the body size at the default setting, so the default stays 1×.
 * - We never shrink below 1× (small text hurts readability), and cap growth
 *   at MAX_TEXT_SCALE: beyond it a phone-width layout has too little room
 *   and controls start to clip. The cap is covered by a layout check.
 * - Browsers without the keyword (everything except iOS/macOS WebKit)
 *   resolve nothing and stay at 1×.
 */
export const IOS_DEFAULT_BODY_PX = 17;
export const MAX_TEXT_SCALE = 1.35;
const BASE_ROOT_PX = 16;

export function textScaleFor(measuredBodyPx: number | null | undefined): number {
  if (!measuredBodyPx || !Number.isFinite(measuredBodyPx)) return 1;
  const ratio = measuredBodyPx / IOS_DEFAULT_BODY_PX;
  return Math.min(MAX_TEXT_SCALE, Math.max(1, ratio));
}

function measureSystemBodyPx(): number | null {
  if (typeof CSS === "undefined" || !CSS.supports?.("font", "-apple-system-body")) return null;
  const probe = document.createElement("span");
  probe.style.cssText =
    "font:-apple-system-body;position:absolute;visibility:hidden;pointer-events:none";
  probe.textContent = "M";
  document.body.appendChild(probe);
  const px = Number.parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return Number.isFinite(px) ? px : null;
}

/** Applies the scale now and again whenever the app returns to the front
 *  (the setting can only change while the app is in the background). */
export function installDynamicType(): () => void {
  const apply = () => {
    const scale = textScaleFor(measureSystemBodyPx());
    const root = document.documentElement;
    if (scale === 1) root.style.removeProperty("font-size");
    else root.style.fontSize = `${BASE_ROOT_PX * scale}px`;
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") apply();
  };
  apply();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pageshow", apply);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("pageshow", apply);
  };
}
