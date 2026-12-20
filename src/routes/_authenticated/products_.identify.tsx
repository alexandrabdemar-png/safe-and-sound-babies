import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, Loader2, Sparkles, ShieldCheck, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useProGate } from "@/hooks/useProGate";
import {
  identifyProductFromPhoto,
  type ProductCandidate,
} from "@/lib/identifyProduct.functions";
import { CATEGORY_BY_KEY } from "@/lib/productCategories";

export const Route = createFileRoute("/_authenticated/products_/identify")({
  ssr: false,
  component: IdentifyProductPage,
  head: () => ({
    meta: [
      { title: "Show us your product — Peace of Mine" },
      { name: "description", content: "Identify baby gear from a photo, review the match, and track recalls and replacement dates." },
      { property: "og:title", content: "Show us your product — Peace of Mine" },
      { property: "og:description", content: "Identify baby gear from a photo, review the match, and track recalls and replacement dates." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

/** Downscale to ~1024px JPEG in the browser: faster upload, and plenty for a logo. */
async function photoToJpegBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

function IdentifyProductPage() {
  const navigate = useNavigate();
  const { isPro, loading: planLoading, requirePro } = useProGate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [candidates, setCandidates] = useState<ProductCandidate[] | null>(null);
  const [tips, setTips] = useState<string | null>(null);

  // The preview is only an in-memory object URL. Release it when another
  // photo is chosen or the parent leaves this screen; it is never persisted.
  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  function takePhoto() {
    if (!requirePro("Show us your product", "Snap a photo of gear with no barcode and we'll identify it, check it for recalls and set its size-up and replacement reminders."))
      return;
    inputRef.current?.click();
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setCandidates(null);
    setTips(null);
    // Object URL only lives in this tab's memory; the effect above revokes it.
    setPreview(URL.createObjectURL(file));
    setWorking(true);
    try {
      const imageBase64 = await photoToJpegBase64(file);
      const res = await identifyProductFromPhoto({ data: { imageBase64, mediaType: "image/jpeg" } });
      if (res.status === "pro_required") {
        requirePro("Show us your product", "Identify gear from a photo with Pro.");
        return;
      }
      if (res.status === "not_a_product") {
        setTips(res.tips);
        setCandidates([]);
        return;
      }
      setCandidates(res.candidates);
      setTips(res.tips);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't identify that photo");
    } finally {
      setWorking(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function choose(c: ProductCandidate) {
    const name = [c.name, c.model].filter(Boolean).join(" ");
    navigate({
      to: "/products/new",
      search: { name, brand: c.brand ?? undefined, category: c.categoryKey, from: "photo" },
    });
  }

  return (
    <div className="flex min-h-screen flex-col bg-background pb-24">
      <header className="px-5 pt-8 pb-2 sm:px-6">
        <div className="mx-auto max-w-md">
          <Button asChild variant="ghost" size="sm" className="-ml-2 min-h-11 rounded-full font-body text-xs">
            <Link to="/products">
              <ArrowLeft className="mr-1 h-3.5 w-3.5" /> Products
            </Link>
          </Button>
          <p className="mt-5 font-body text-xs font-semibold uppercase tracking-[0.2em] text-accent">
            No barcode? No problem
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">Show us your product</h1>
          <p className="mt-1.5 font-body text-sm text-muted-foreground">
            Take a photo of the logo or the whole item. We'll identify it, then check it for recalls
            and set its size-up and replacement reminders.
          </p>
          <p className="mt-2 flex items-start gap-1.5 font-body text-[0.6875rem] leading-relaxed text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            We don’t save your photo to your account or product. It’s sent securely for this identification only.
          </p>
          <p className="mt-1 font-body text-[0.625rem] italic leading-relaxed text-muted-foreground" id="photo-privacy-reminder">
            Please make sure no children or faces are in the photo — just the product.
          </p>
        </div>
      </header>

      <main className="flex-1 px-5 sm:px-6">
        <div className="mx-auto max-w-md space-y-4">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label="Choose a product photo"
            className="hidden"
            onChange={(e) => void onPhoto(e.target.files?.[0])}
          />

          {preview && (
            <img
              src={preview}
              alt="Your product photo"
              className="mt-2 max-h-72 w-full rounded-3xl object-cover"
            />
          )}

          {working && (
            <div role="status" className="flex items-center gap-2 rounded-3xl border border-border/60 bg-card p-4 font-body text-sm">
              <Loader2 className="h-4 w-4 animate-spin text-primary" /> Identifying your product…
            </div>
          )}

          {candidates && candidates.length > 0 && (
            <div className="space-y-2">
              <p className="font-body text-sm font-semibold">Is it one of these?</p>
              {candidates.map((c, i) => (
                <button
                  key={`${c.name}-${i}`}
                  type="button"
                  onClick={() => choose(c)}
                  className="flex w-full items-center justify-between gap-3 rounded-3xl border border-border/60 bg-card p-4 text-left transition-colors hover:border-primary/50"
                >
                  <div className="min-w-0">
                    <p className="font-display text-base font-semibold tracking-tight">
                      {[c.brand, c.name].filter(Boolean).join(" ")}
                    </p>
                    <p className="mt-0.5 font-body text-xs text-muted-foreground">
                      {[c.model, CATEGORY_BY_KEY[c.categoryKey as keyof typeof CATEGORY_BY_KEY]?.label]
                        .filter(Boolean)
                        .join(" · ")}
                      {c.confidence !== "high" ? ` · ${c.confidence} confidence` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-primary px-3 py-1 font-body text-xs font-semibold text-primary-foreground">
                    This one
                  </span>
                </button>
              ))}
              <p className="font-body text-[0.6875rem] text-muted-foreground">
                You can fix anything on the next screen before saving.
              </p>
            </div>
          )}

          {candidates && candidates.length === 0 && (
            <div className="rounded-3xl border border-dashed border-border p-4 font-body text-sm text-muted-foreground">
              We couldn't identify that one.
            </div>
          )}

          {tips && <p className="font-body text-xs text-muted-foreground">Tip: {tips}</p>}

          <Button
            onClick={takePhoto}
            disabled={working}
            aria-describedby="photo-privacy-reminder"
            className="h-auto min-h-12 w-full flex-wrap whitespace-normal rounded-full bg-primary py-3 font-body text-sm font-semibold"
          >
            {preview ? (
              <>
                <RotateCcw className="mr-2 h-4 w-4" /> Try another photo
              </>
            ) : (
              <>
                <Camera className="mr-2 h-4 w-4" /> Take a photo
              </>
            )}
            {!isPro && !planLoading && (
              <span className="ml-2 inline-flex items-center gap-0.5 rounded-full border border-primary-foreground/60 px-2 py-0.5 text-[0.625rem] font-semibold uppercase">
                <Sparkles className="h-2.5 w-2.5" /> Pro
              </span>
            )}
          </Button>

          {candidates && (
            <Button asChild variant="ghost" className="w-full rounded-full font-body text-sm">
              <Link to="/products/new">Enter it by hand instead</Link>
            </Button>
          )}
        </div>
      </main>
    </div>
  );
}
