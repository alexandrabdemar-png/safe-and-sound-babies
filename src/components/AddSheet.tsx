import { useNavigate } from "@tanstack/react-router";
import { Package, Sparkles, Utensils, ArrowRight, ScanLine } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { BottleIcon } from "@/components/BottleIcon";
import { CategoryBadge } from "@/components/CategoryBadge";
import illoProductAsset from "@/assets/refined-hd-stroller.png.asset.json";
import illoMoment from "@/assets/refined-moment.png";
import illoBottleAsset from "@/assets/refined-hd-breastmilk.png.asset.json";
import illoFirstFoodAsset from "@/assets/refined-hd-babyfood.png.asset.json";


const illoProduct = illoProductAsset.url;
const illoBottle = illoBottleAsset.url;
const illoFirstFood = illoFirstFoodAsset.url;

export const addOptions = [
  {
    to: "/products/new",
    icon: Package,
    illustration: illoProduct,
    title: "A product to watch",
    blurb: "Track replacements and recalls on baby gear.",
  },
  {
    to: "/moments/new",
    icon: Sparkles,
    illustration: illoMoment,
    title: "A new moment",
    blurb: "First smile, first tooth, first steps — log it when it happens.",
  },
  {
    to: "/bottles/new",
    icon: BottleIcon,
    illustration: illoBottle,
    title: "A bottle",
    blurb: "Log formula or breastmilk and get reminded before it expires.",
  },
  {
    to: "/first-foods",
    icon: Utensils,
    illustration: illoFirstFood,
    title: "A food",
    blurb: "Log a new food or a daily favorite — packaged foods get checked for recalls.",
  },
] as const;

export function AddSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[85vh] overflow-y-auto rounded-t-3xl border-border/60 pb-[max(env(safe-area-inset-bottom),1.25rem)]"
      >
        <div className="mx-auto max-w-md">
          <SheetHeader className="text-left">
            <SheetTitle className="font-display text-2xl font-semibold tracking-tight">
              What would you like to add?
            </SheetTitle>
          </SheetHeader>

          <div className="mt-5 space-y-3">
            {addOptions.map((opt) => {
              const { to, icon: Icon, illustration, title, blurb } = opt;
              return (
              <button
                key={to}
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  if (to === "/first-foods") sessionStorage.setItem("firstFoods.openAdd", "1");
                  navigate({ to });
                }}
                className="flex w-full items-center gap-4 rounded-3xl border border-border/60 bg-card p-4 text-left transition-all hover:border-primary/40 hover:shadow-md"
              >
                <CategoryBadge icon={Icon} illustration={illustration} className="h-12 w-12" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-display text-base font-semibold tracking-tight">
                    {title}
                  </p>
                  <p className="mt-0.5 font-body text-xs text-muted-foreground">{blurb}</p>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </button>
              );
            })}
          </div>

          {/* Not an "add" — a free one-off recall check for something the
              family is about to buy, register for, or was handed down. Opens on the
              search box, not the camera: registry items have no barcode to hand.
              Nothing is saved. */}
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              navigate({ to: "/recall-search" });
            }}
            className="mt-3 flex w-full items-center gap-4 rounded-3xl border border-dashed border-primary/40 bg-primary/5 p-4 text-left transition-all hover:border-primary/60"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <ScanLine className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-base font-semibold tracking-tight">Registry &amp; Hand-Me-Down Check</p>
              <p className="mt-0.5 font-body text-xs text-muted-foreground">
                Buying new, too? Scan or search any baby item to see if it's been recalled.
              </p>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
