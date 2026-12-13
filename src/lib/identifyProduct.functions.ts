import { createServerFn } from "@tanstack/react-start";
import { generateText } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasProSubscription } from "@/lib/serverProGate";
import { CATEGORIES } from "@/lib/productCategories";

/**
 * "Show us your product" (Pro): identify a baby product from a photo when it
 * has no barcode or readable name — e.g. a VTech walker where only the logo
 * is visible.
 *
 * PRIVACY: the photo is sent to the AI model for this one request and is
 * never written anywhere — no storage bucket, no database row, no log line.
 * Only the text answer comes back. The parent then reviews it on the normal
 * Add product form, which saves the product and runs the recall check and
 * the size-up / replacement guideline lookup as usual.
 */

export type ProductCandidate = {
  brand: string | null;
  name: string;
  model: string | null;
  categoryKey: string;
  confidence: "high" | "medium" | "low";
};

export type IdentifyResult =
  | { status: "ok"; candidates: ProductCandidate[]; tips: string | null }
  | { status: "not_a_product"; tips: string }
  | { status: "pro_required" };

const MAX_IMAGE_BYTES = 4_000_000; // after base64 decode; the client sends ~1024px JPEGs
const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);

const SYSTEM_PROMPT = `You identify baby and kids products from a parent's photo so the app can check them for safety recalls.
Return ONLY a JSON object, no markdown:
{"isProduct": boolean, "candidates": [{"brand": string|null, "name": string, "model": string|null, "category": one of ${JSON.stringify(CATEGORY_KEYS)}, "confidence": "high"|"medium"|"low"}], "tips": string|null}
Rules:
- Use visible logos, molded text, labels, shapes and colors. Name the specific product line if you recognize it (e.g. "Sit-to-Stand Learning Walker"), otherwise a precise generic name ("push walker").
- Up to 3 candidates, most likely first. Never invent a model number you can't see.
- "tips": one short sentence on what to photograph to be surer (e.g. "the sticker under the seat shows the model number"), or null.
- If the photo isn't a baby/kids product, set isProduct false and explain briefly in tips.`;

function stripFence(t: string) {
  return t.trim().replace(/^```[a-z]*\n?/i, "").replace(/```$/, "").trim();
}

export function parseIdentifyResponse(text: string): IdentifyResult {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(stripFence(text));
  } catch {
    return { status: "not_a_product", tips: "We couldn't make out the product. Try a clearer photo." };
  }
  const tips = typeof raw.tips === "string" && raw.tips.trim() ? raw.tips.trim().slice(0, 240) : null;
  if (raw.isProduct === false) {
    return { status: "not_a_product", tips: tips ?? "That doesn't look like a baby product." };
  }
  const list = Array.isArray(raw.candidates) ? raw.candidates : [];
  const candidates: ProductCandidate[] = list
    .map((c) => c as Record<string, unknown>)
    .filter((c) => typeof c.name === "string" && c.name.trim())
    .slice(0, 3)
    .map((c) => ({
      brand: typeof c.brand === "string" && c.brand.trim() ? c.brand.trim().slice(0, 80) : null,
      name: String(c.name).trim().slice(0, 120),
      model: typeof c.model === "string" && c.model.trim() ? c.model.trim().slice(0, 80) : null,
      categoryKey: CATEGORY_KEYS.includes(c.category as never) ? String(c.category) : "other",
      confidence: c.confidence === "high" || c.confidence === "medium" ? c.confidence : "low",
    }));
  if (candidates.length === 0) {
    return { status: "not_a_product", tips: tips ?? "We couldn't identify this product. Try another angle." };
  }
  return { status: "ok", candidates, tips };
}

export const identifyProductFromPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { imageBase64: string; mediaType: string }) => {
    const mediaType = input?.mediaType;
    if (!["image/jpeg", "image/png", "image/webp"].includes(mediaType)) {
      throw new Error("Unsupported image type");
    }
    const b64 = typeof input?.imageBase64 === "string" ? input.imageBase64 : "";
    if (!b64 || (b64.length * 3) / 4 > MAX_IMAGE_BYTES) throw new Error("Photo is too large");
    return { imageBase64: b64, mediaType: mediaType as "image/jpeg" | "image/png" | "image/webp" };
  })
  .handler(async ({ data, context }): Promise<IdentifyResult> => {
    const { supabase, userId } = context;
    if (!(await hasProSubscription(supabase, userId))) return { status: "pro_required" };

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("Photo identification isn't set up yet");
    const anthropic = createAnthropic({ apiKey });

    const { text } = await generateText({
      model: anthropic("claude-sonnet-4-20250514"),
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", image: data.imageBase64, mediaType: data.mediaType },
            { type: "text", text: "Identify this product." },
          ],
        },
      ],
    });
    return parseIdentifyResponse(text);
  });
