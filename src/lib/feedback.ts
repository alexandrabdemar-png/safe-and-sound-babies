// Client side of in-app feedback (FeedbackSheet → submit-feedback edge
// function). Keep FEEDBACK_CATEGORIES in sync with
// supabase/functions/_shared/feedback.ts — the edge function rejects any
// category it doesn't know.

export const FEEDBACK_CATEGORIES = [
  {
    id: "bug",
    label: "Something isn't working",
    short: "Problem",
    prompt: "What happened? What did you expect to happen instead?",
    placeholder: "e.g. I tapped Save on a new bottle and the screen just kept spinning…",
  },
  {
    id: "safety_data",
    label: "Wrong recall or product info",
    short: "Safety data",
    prompt: "Which product or recall, and what looks wrong?",
    placeholder: "e.g. My car seat is showing a recall but the model number doesn't match…",
  },
  {
    id: "idea",
    label: "Idea or feature request",
    short: "Idea",
    prompt: "What would make Peace of Mine more helpful for your family?",
    placeholder: "e.g. I'd love to log naps alongside bottles…",
  },
  {
    id: "other",
    label: "Something else",
    short: "Other",
    prompt: "What's on your mind?",
    placeholder: "Questions, kind words, anything at all…",
  },
] as const;

export type FeedbackCategoryId = (typeof FEEDBACK_CATEGORIES)[number]["id"];

export const MAX_FEEDBACK_SCREENSHOTS = 3;
export const MAX_FEEDBACK_MESSAGE = 5000;

export type FeedbackContext = {
  platform: string;
  screen?: string;
  userAgent: string;
  display: string;
  language: string;
  timeZone: string;
  online: string;
  plan?: string;
};

type Env = {
  userAgent: string;
  language: string;
  onLine: boolean;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  timeZone: string;
  isNative: boolean;
};

export function describePlatform(userAgent: string, isNative: boolean): string {
  const iPad = /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && isNative);
  const ios = /iPhone|iPad|iPod/.test(userAgent) || iPad;
  const osMatch = /OS (\d+)[_.](\d+)/.exec(userAgent);
  const osVersion = ios && osMatch ? ` ${osMatch[1]}.${osMatch[2]}` : "";
  if (isNative) return iPad ? `iPad app${osVersion}` : `iPhone app (iOS${osVersion})`;
  if (ios) return `${iPad ? "iPad" : "iPhone"} web (iOS${osVersion})`;
  if (/Android/.test(userAgent)) return "Android web";
  return "Web browser";
}

/** Pure, so it can be tested without a browser. */
export function buildFeedbackContext(
  env: Env,
  extra: { screen?: string; plan?: string } = {},
): FeedbackContext {
  return {
    platform: describePlatform(env.userAgent, env.isNative),
    ...(extra.screen ? { screen: extra.screen } : {}),
    userAgent: env.userAgent,
    display: `${env.screenWidth}×${env.screenHeight} @${env.devicePixelRatio}x`,
    language: env.language,
    timeZone: env.timeZone,
    online: env.onLine ? "yes" : "no",
    ...(extra.plan ? { plan: extra.plan } : {}),
  };
}

export function collectFeedbackContext(
  isNative: boolean,
  extra: { screen?: string; plan?: string } = {},
): FeedbackContext {
  let timeZone = "unknown";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    // very old engines — leave as unknown
  }
  return buildFeedbackContext(
    {
      userAgent: navigator.userAgent,
      language: navigator.language,
      onLine: navigator.onLine,
      screenWidth: window.screen?.width ?? window.innerWidth,
      screenHeight: window.screen?.height ?? window.innerHeight,
      devicePixelRatio: Math.round((window.devicePixelRatio || 1) * 100) / 100,
      timeZone,
      isNative,
    },
    extra,
  );
}

/** Friendly name for the screen the sheet was opened from. */
export function describeScreen(pathname: string): string {
  const first = pathname.split("/").filter(Boolean)[0] ?? "home";
  const names: Record<string, string> = {
    home: "Home",
    profile: "Profile",
    products: "Products",
    alerts: "Alerts",
    "recall-radar": "Recall Radar",
    "recall-check": "Recall check",
    moments: "Moments",
    bottles: "Bottles",
    "first-foods": "First foods",
    checklists: "Checklists",
    tracking: "Tracking",
    "safety-guides": "Safety guides",
    "emergency-info": "Emergency info",
  };
  return `${names[first] ?? first} (${pathname})`;
}

/**
 * Shrinks a photo/screenshot to at most `maxDim` px on its longest side and
 * re-encodes it as JPEG, so a 4 MB iPhone screenshot goes over the wire as a
 * few hundred KB. Returns a data URL.
 */
export async function compressScreenshot(
  file: File,
  maxDim = 1600,
  quality = 0.8,
): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Couldn't read that image"));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Couldn't process that image");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
