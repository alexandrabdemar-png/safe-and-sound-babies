import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/serverProGate", () => ({ hasProSubscription: async () => true }));
import { parseIdentifyResponse } from "./identifyProduct.functions";

describe("parseIdentifyResponse", () => {
  it("reads candidates and clamps unknown categories to other", () => {
    const r = parseIdentifyResponse(
      '```json\n{"isProduct":true,"candidates":[{"brand":"VTech","name":"Sit-to-Stand Learning Walker","model":null,"category":"walker","confidence":"high"},{"brand":"VTech","name":"push walker","category":"spaceship","confidence":"medium"}],"tips":"The sticker underneath shows the model."}\n```',
    );
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.candidates[0]).toMatchObject({ brand: "VTech", categoryKey: "walker", confidence: "high" });
    expect(r.candidates[1].categoryKey).toBe("other");
    expect(r.tips).toMatch(/sticker/);
  });
  it("handles non-products and garbage", () => {
    expect(parseIdentifyResponse('{"isProduct":false,"candidates":[],"tips":"That is a cat."}')).toEqual({
      status: "not_a_product",
      tips: "That is a cat.",
    });
    expect(parseIdentifyResponse("sorry").status).toBe("not_a_product");
  });
});
