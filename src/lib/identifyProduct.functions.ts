import { createServerFn } from "@tanstack/react-start";
import { GatewayError, streamResponse } from "@lovable.dev/ai-gateway";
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
    try {
      const stream = await streamResponse({
        model: "openai/gpt-6-astra",
        instructions: SYSTEM_PROMPT,
        input: [
          {
            role: "user",
            content: [
              { type: "input_text", text: "Identify this baby or kids product. Return only the requested JSON." },
              {
                type: "input_image",
                image_url: `data:${data.mediaType};base64,${data.imageBase64}`,
                detail: "high",
              },
            ],
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "product_identification",
            strict: true,
            schema: {
              type: "object",
              properties: {
                isProduct: { type: "boolean" },
                candidates: {
                  type: "array",
                  maxItems: 3,
                  items: {
                    type: "object",
                    properties: {
                      brand: { type: ["string", "null"] },
                      name: { type: "string" },
                      model: { type: ["string", "null"] },
                      category: { type: "string", enum: CATEGORY_KEYS },
                      confidence: { type: "string", enum: ["high", "medium", "low"] },
                    },
                    required: ["brand", "name", "model", "category", "confidence"],
                    additionalProperties: false,
                  },
                },
                tips: { type: ["string", "null"] },
              },
              required: ["isProduct", "candidates", "tips"],
              additionalProperties: false,
            },
          },
        },
      });

      let text = "";
      for await (const event of stream) {
        if (event.type === "response.output_text.delta") text += event.delta;
      }
      return parseIdentifyResponse(text);
    } catch (error) {
      if (error instanceof GatewayError) {
        console.error("Photo identification failed", { code: error.code, ids: error.ids });
        throw new Error("We couldn't identify that photo right now. Please try again.");
      }
      throw error;
    }
  });
