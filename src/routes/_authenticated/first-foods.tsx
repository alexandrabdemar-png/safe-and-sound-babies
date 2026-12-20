import { normalizeBarcode } from "@/lib/normalizeBarcode";
import { logError } from "@/lib/sanitize-error";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  Pencil,
  Plus,
  ScanLine,
  Search,
  ShieldAlert,
  Utensils,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { BottomNav } from "@/components/BottomNav";
import { CategoryBadge } from "@/components/CategoryBadge";
import { foodIllustration } from "@/lib/foodIllustrations";
import { friendlyError } from "@/lib/errors";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import { lookupFoodBarcode, type SavedBarcode } from "@/lib/barcodeLookup";
import { allergensFromTags, collectIngredients, parseIngredients } from "@/lib/foodIngredients";
import { COMMON_BABY_FOOD_BRANDS, splitBrandFromQuery } from "@/lib/foodSearchMatch";
import {
  firstTryIds,
  groupByPeriod,
  isNewFood,
  localISODate,
  recentDistinctFoods,
  uniqueFoodCount,
  weekStats,
} from "@/lib/foodLog";

const DISMISSED_4DAY_KEY = "safesound.dismissed4DayReminder";

export const Route = createFileRoute("/_authenticated/first-foods")({
  ssr: false,
  component: FirstFoodsPage,
  head: () => ({
    meta: [
      {
        name: "description",
        content: "Food Log in Peace of Mine: baby safety, saved products, and family tracking.",
      },
      { property: "og:title", content: "Food Log \u2014 Peace of Mine" },
      {
        property: "og:description",
        content: "Food Log in Peace of Mine: baby safety, saved products, and family tracking.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Food Log — Peace of Mine" },
    ],
  }),
});

import { TOP_ALLERGENS, type Allergen } from "@/lib/topAllergens";
import { useProGate } from "@/hooks/useProGate";
import { FoodSearch } from "@/components/FoodSearch";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { DialogOverlay, DialogPortal } from "@/components/ui/dialog";

export { TOP_ALLERGENS } from "@/lib/topAllergens";
export type { Allergen } from "@/lib/topAllergens";

// handleSave() below bakes the selected allergen into food_name as a
// " (Peanuts)" style suffix rather than storing it as a separate column —
// this reverses that when opening an existing entry for edit, so re-saving
// doesn't double up the suffix regardless of what was there before.
export function parseFoodName(name: string): { base: string; allergen: Allergen | "" } {
  const match = TOP_ALLERGENS.find((a) => name.endsWith(` (${a})`));
  if (match) return { base: name.slice(0, -(match.length + 3)), allergen: match };
  return { base: name, allergen: "" };
}

/**
 * Which of the top 9 allergens have been logged at least once for this
 * child, derived from the same " (Allergen)" suffix parseFoodName already
 * uses — no new stored field needed. A food only counts if it was actually
 * tagged as an allergen at save time (isAllergen checked + a specific
 * allergen chosen); a food that merely happens to share a name fragment
 * with an allergen doesn't count, since the suffix only exists when the
 * user deliberately tagged it.
 */
export function computeAllergenProgress(foods: { food_name: string }[]): {
  introduced: Allergen[];
  remaining: Allergen[];
} {
  const introducedSet = new Set<Allergen>();
  for (const f of foods) {
    const { allergen } = parseFoodName(f.food_name);
    if (allergen) introducedSet.add(allergen);
  }
  return {
    introduced: TOP_ALLERGENS.filter((a) => introducedSet.has(a)),
    remaining: TOP_ALLERGENS.filter((a) => !introducedSet.has(a)),
  };
}

/**
 * "recent" leaves the list in whatever order it was given — the loaded
 * food list is already most-recently-introduced-first (see loadData's
 * query), so re-sorting here would be redundant. "az" sorts a copy
 * alphabetically by food name without mutating the input array.
 */
export function sortFoods<T extends { food_name: string }>(foods: T[], mode: "recent" | "az"): T[] {
  if (mode !== "az") return foods;
  return [...foods].sort((a, b) => a.food_name.localeCompare(b.food_name));
}

type Child = {
  id: string;
  name: string;
};

type FoodEntry = {
  id: string;
  child_id: string;
  food_name: string;
  date_introduced: string;
  is_allergen: boolean;
  reaction_notes: string | null;
  created_at: string;
  /** Ingredient list from the scanned package (packaged foods only). */
  ingredients: string | null;
  brand: string | null;
  barcode: string | null;
  is_packaged: boolean | null;
  product_id: string | null;
  products: { recalled: boolean } | null;
};

function RecallStatusBadge({ food, onFix }: { food: FoodEntry; onFix?: () => void }) {
  let label: string;
  let tone: string;
  if (food.is_packaged === false) {
    label = "Fresh / homemade — no recall check needed";
    tone = "text-muted-foreground";
  } else if (food.is_packaged && food.product_id && food.products?.recalled) {
    label = "Possible recall match — check Recall Radar";
    tone = "text-destructive font-semibold";
  } else if (food.is_packaged && food.product_id) {
    label = "Recall-checked every 30 minutes";
    tone = "text-primary";
  } else if (food.is_packaged) {
    label = "Can't check for recalls — add the brand or scan it";
    tone = "text-destructive";
  } else {
    label = "Not checked — edit to say if it's packaged";
    tone = "text-muted-foreground";
  }
  if (onFix && food.is_packaged && !food.product_id) {
    return (
      <button
        type="button"
        onClick={onFix}
        className={`mt-0.5 block text-left font-body text-[0.6875rem] underline ${tone}`}
      >
        {label}
      </button>
    );
  }
  return <p className={`mt-0.5 font-body text-[0.6875rem] ${tone}`}>{label}</p>;
}

// The route stays /first-foods so existing links and bookmarks keep working;
// the page itself is the everyday Food Log (new foods AND daily favourites).
function FirstFoodsPage() {
  const navigate = useNavigate();
  const [child, setChild] = useState<Child | null>(null);
  const [foods, setFoods] = useState<FoodEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [show4DayCard, setShow4DayCard] = useState(false);
  const [sortMode, setSortMode] = useState<"recent" | "az">("recent");

  // Form state — editingId is null while adding a new food, or the id of
  // an existing first_foods row while editing one (see openEdit/handleSave).
  const [editingId, setEditingId] = useState<string | null>(null);
  const [foodName, setFoodName] = useState("");
  const [dateIntroduced, setDateIntroduced] = useState(localISODate());
  const [isAllergen, setIsAllergen] = useState(false);
  const [selectedAllergen, setSelectedAllergen] = useState<Allergen | "">("");
  const [reactionNotes, setReactionNotes] = useState("");
  const [ingredients, setIngredients] = useState("");
  const [brand, setBrand] = useState("");
  const [barcode, setBarcode] = useState("");
  const [isPackaged, setIsPackaged] = useState<boolean | null>(null);

  // Packaged-food scanning: the same camera the product scanner uses, but the
  // lookup here is for the ingredient list rather than recall matching.
  const [scanOpen, setScanOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  // True once a package scan has filled the form: the "usual foods" chips and
  // the food search are then hidden so the scanned details sit at the top of
  // the sheet instead of below two things the parent no longer needs.
  const [fromScan, setFromScan] = useState(false);
  const { requirePro } = useProGate();
  const [loggingAgainId, setLoggingAgainId] = useState<string | null>(null);

  function openAdd() {
    setEditingId(null);
    setFoodName("");
    setDateIntroduced(localISODate());
    setIsAllergen(false);
    setSelectedAllergen("");
    setReactionNotes("");
    setIngredients("");
    setBrand("");
    setBarcode("");
    setIsPackaged(null);
    setFromScan(false);
    setShowForm(true);
  }

  /** Close the log-a-food sheet without saving. */
  function closeForm() {
    setShowForm(false);
    setEditingId(null);
  }

  /** "Your usual foods" chip: pre-fill the form from a food already in the log. */
  function fillFrom(f: FoodEntry) {
    const { base, allergen } = parseFoodName(f.food_name);
    setFoodName(base);
    setDateIntroduced(localISODate());
    setIsAllergen(f.is_allergen);
    setSelectedAllergen(f.is_allergen ? allergen : "");
    setReactionNotes("");
    setIngredients(f.ingredients ?? "");
    setBrand(f.brand ?? "");
    setBarcode(f.barcode ?? "");
    setIsPackaged(f.is_packaged ?? null);
  }

  /**
   * One tap to log a food the baby has had before as eaten today — the
   * everyday pouch, puffs or yogurt — so it stays in the recall check without
   * re-typing it. Reaction notes aren't copied; they belong to that day.
   * product_id isn't copied either: the database trigger links the new entry
   * to the same recall-tracked product (see food_log_shared_products).
   */
  async function logAgain(f: FoodEntry) {
    if (!child || loggingAgainId) return;
    setLoggingAgainId(f.id);
    const { error } = await supabase.from("first_foods").insert({
      child_id: child.id,
      food_name: f.food_name,
      date_introduced: localISODate(),
      is_allergen: f.is_allergen,
      reaction_notes: null,
      ingredients: f.ingredients,
      brand: f.brand,
      barcode: f.barcode,
      is_packaged: f.is_packaged,
    });
    if (!mountedRef.current) return;
    setLoggingAgainId(null);
    if (error) {
      logError("[food-log] failed to log again:", error.message);
      toast.error(friendlyError(error.message));
      return;
    }
    toast.success(`${f.food_name} logged for today.`);
    loadData().catch((err) => logError("[food-log] background refresh failed:", err));
  }

  /**
   * Remove one log entry. If it was the last entry pointing at a mirrored
   * recall-tracked product, the database trigger removes that product too
   * (see food_log_shared_products).
   */
  async function deleteFood(f: FoodEntry) {
    if (!confirm(`Delete this ${f.food_name} entry from the food log?`)) return;
    const { error } = await supabase.from("first_foods").delete().eq("id", f.id);
    if (!mountedRef.current) return;
    if (error) {
      logError("[food-log] failed to delete:", error.message);
      toast.error(friendlyError(error.message));
      return;
    }
    if (editingId === f.id) {
      setEditingId(null);
      setShowForm(false);
    }
    toast.success("Food removed from the log.");
    loadData().catch((err) => logError("[food-log] background refresh failed:", err));
  }

  function openEdit(f: FoodEntry) {
    const { base, allergen } = parseFoodName(f.food_name);
    setEditingId(f.id);
    setFoodName(base);
    setDateIntroduced(f.date_introduced);
    setIsAllergen(f.is_allergen);
    setSelectedAllergen(f.is_allergen ? allergen : "");
    setReactionNotes(f.reaction_notes ?? "");
    setIngredients(f.ingredients ?? "");
    setBrand(f.brand ?? "");
    setBarcode(f.barcode ?? "");
    setIsPackaged(f.is_packaged ?? null);
    setFromScan(false);
    setShowForm(true);
  }

  /**
   * Scanned a pouch/puffs package: pull the product name, brand and printed
   * ingredient list from the free food databases and pre-fill the form. The
   * parent still reviews and saves it, so a wrong or partial match never
   * lands in the log silently. Nothing is saved if the barcode is unknown —
   * they can just type the food name as before.
   */
  async function handleScanned(code: string) {
    setBarcode(code);
    setLookingUp(true);
    try {
      setIsPackaged(true);
      // Our own saved barcode list is checked alongside the public food
      // databases, so a package you uploaded is found here too.
      const result = await lookupFoodBarcode(code, async () => {
        const { data, error } = await supabase
          .from("product_catalog")
          .select("barcode, name, brand, category, image_url")
          .eq("barcode_normalized", normalizeBarcode(code))
          .order("created_at")
          .limit(1);
        if (error) throw error;
        return (data?.[0] as SavedBarcode | undefined) ?? null;
      });
      if (!result) {
        toast.error("We couldn't find that package. You can type the food in instead.");
        openFormIfClosed();
        return;
      }
      const name = result.product_name || result.generic_name || "";
      // Only Open Food Facts is a food database. A hit from the general
      // product databases (Open Products/Beauty Facts, UPCitemdb) is
      // something like paint markers — logging it here would mirror it into
      // Products as "Baby food". Send it to the product scanner instead.
      const categoryText = [result.categories ?? "", ...(result.categories_tags ?? [])].join(" ");
      const looksLikeFood =
        /food|grocer|snack|beverage|drink|baby food|puree|pouch|cereal|formula|yogurt|fruit|vegetable/i.test(
          `${categoryText} ${name}`,
        );
      // A saved entry with no category can't be judged either way, so the
      // parent reviews it in the form rather than being sent away.
      const uncategorizedSaved = result.source === "catalog" && !categoryText.trim();
      if (result.source !== "openfoodfacts" && !looksLikeFood && !uncategorizedSaved) {
        setIsPackaged(null);
        // Close the sheet so the toast's "Add product" button can be tapped
        // (an open sheet blocks taps on everything behind it).
        closeForm();
        toast(`${name || "That"} doesn't look like a food.`, {
          description: "Add it under Products so we track it as gear.",
          action: { label: "Add product", onClick: () => navigate({ to: "/products/scan" }) },
        });
        return;
      }
      if (name) setFoodName(name);
      setFromScan(true);
      if (result.brands) setBrand(result.brands.split(",")[0]!.trim());
      if (result.ingredients_text) setIngredients(result.ingredients_text);

      const tagged = allergensFromTags(result.allergens_tags);
      if (tagged.length > 0) {
        setIsAllergen(true);
        setSelectedAllergen(tagged[0]!);
        toast.success(
          `${name || "Product"} found — contains ${tagged.join(", ")}. Review before saving.`,
        );
      } else if (result.ingredients_text) {
        toast.success(`${name || "Product"} found with its ingredient list. Review before saving.`);
      } else {
        toast.success(`${name || "Product"} found, but no ingredient list was published.`);
      }
      openFormIfClosed();
    } finally {
      setLookingUp(false);
    }
  }

  function openFormIfClosed() {
    setShowForm(true);
    // The scan just filled in the form: show it from the top so the parent
    // sees the product, brand and ingredients without scrolling.
    requestAnimationFrame(() => formRef.current?.scrollTo({ top: 0 }));
  }

  function startScan() {
    // Scanning a package (and the ingredient capture it fills in) is a Pro
    // feature; typing a food in by hand stays free.
    if (
      !requirePro(
        "Package scanner",
        "Scan a pouch or puffs package and we'll fill in the product, brand and its full ingredient list — and add every ingredient to your baby's profile.",
      )
    )
      return;
    if (!showForm) openAdd();
    setScanOpen(true);
  }

  // Guards every setState/toast in loadData() against firing after the user
  // has already navigated away — e.g. handleSave() below re-calls loadData()
  // as a background refresh after a successful save, unawaited, and if that
  // resolves (with an error) after the user has already tapped "back to
  // Home", an un-guarded toast.error would still fire, appearing on
  // whatever screen they've since navigated to. Reported bug: "Something
  // went wrong on our end" showing up right after adding food and going
  // back to Home, even though the save itself had already succeeded.
  const mountedRef = useRef(true);
  const formRef = useRef<HTMLDivElement>(null); // scrollable body of the log-a-food sheet
  const brandInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function loadData() {
    let activeId: string | null = null;
    try {
      activeId = localStorage.getItem("safesound.activeChildId");
    } catch {}

    const { data: kids } = await supabase
      .from("children")
      .select("id, name")
      .order("created_at", { ascending: true });

    if (!mountedRef.current) return;

    if (!kids?.length) {
      // Age-range caregiver roles never create a child — send them to
      // /profile instead of looping back into onboarding.
      const { data: prof } = await supabase.from("profiles").select("profile_type").maybeSingle();
      const pt = (prof as { profile_type?: string } | null)?.profile_type as
        import("@/lib/profileType").ProfileType | undefined;
      const { usesAgeRangeFlow } = await import("@/lib/profileType");
      if (pt && usesAgeRangeFlow(pt)) {
        navigate({ to: "/profile" });
        return;
      }
      navigate({ to: "/onboarding" });
      return;
    }
    const c = (kids.find((k) => k.id === activeId) ?? kids[0]) as Child;
    setChild(c);

    const { data, error } = await supabase
      .from("first_foods")
      .select(
        "id, child_id, food_name, date_introduced, is_allergen, reaction_notes, created_at, ingredients, brand, barcode, is_packaged, product_id, products(recalled)",
      )
      .eq("child_id", c.id)
      .order("date_introduced", { ascending: false })
      .order("created_at", { ascending: false });

    if (!mountedRef.current) return;

    if (error) {
      // Previously silent: a failed read here just left `foods` at its
      // previous value with zero indication anything went wrong — a newly
      // saved food would look like it "didn't save" even though the insert
      // itself (a few lines up in handleSave) had already succeeded.
      logError("[first-foods] failed to load foods:", error.message);
      toast.error(friendlyError(error.message));
    } else if (data) {
      setFoods(data as unknown as FoodEntry[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadData();
    // Arriving from the Add sheet opens the form straight away.
    if (sessionStorage.getItem("firstFoods.openAdd") === "1") {
      sessionStorage.removeItem("firstFoods.openAdd");
      openAdd();
    }
  }, []);

  async function handleSave() {
    if (!child) return;
    if (!foodName.trim()) {
      toast.error("Enter a food name.");
      return;
    }

    // Recall checks need a brand. If the parent typed "Brand Product" into
    // the name field, split it for them; otherwise don't let a packaged food
    // save silently un-checkable.
    let nameToSave = foodName.trim();
    let brandToSave = brand.trim();
    let packagedToSave = isPackaged;
    if (isPackaged !== false && !brandToSave) {
      const split = splitBrandFromQuery(nameToSave, [
        ...foods.map((f) => f.brand),
        ...COMMON_BABY_FOOD_BRANDS,
      ]);
      if (split.brand) {
        nameToSave = split.name;
        brandToSave = split.brand;
        packagedToSave = true;
        setFoodName(nameToSave);
        setBrand(brandToSave);
        setIsPackaged(true);
      } else if (isPackaged) {
        toast.error(
          "Add the brand so we can check this food for recalls — or scan the package. If it's homemade, choose “No (fresh / homemade)”.",
        );
        brandInputRef.current?.focus();
        return;
      }
    }

    setSaving(true);
    const finalName =
      isAllergen && selectedAllergen ? `${nameToSave} (${selectedAllergen})` : nameToSave;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      toast.error("Sign in to log foods");
      setSaving(false);
      return;
    }

    const isEditing = editingId !== null;
    const firstTry = isNewFood(
      foods,
      { food_name: finalName, brand: brandToSave || null },
      editingId,
    );
    const shared = {
      food_name: finalName,
      date_introduced: dateIntroduced,
      is_allergen: isAllergen,
      reaction_notes: reactionNotes.trim() || null,
      ingredients: ingredients.trim().slice(0, 4000) || null,
      brand: brandToSave.slice(0, 120) || null,
      barcode: barcode.trim().slice(0, 64) || null,
      is_packaged: packagedToSave ?? (barcode.trim() ? true : null),
    };
    const { error } = isEditing
      ? await supabase.from("first_foods").update(shared).eq("id", editingId)
      : await supabase.from("first_foods").insert({ child_id: child.id, ...shared });

    if (error) {
      logError("[first-foods] failed to save food:", error.message);
      toast.error(friendlyError(error.message));
      setSaving(false);
      return;
    }

    toast.success(
      isEditing
        ? `${finalName} updated.`
        : firstTry
          ? `${finalName} added — a new food for ${child.name}!`
          : `${finalName} logged in ${child.name}'s food log.`,
    );
    setEditingId(null);
    setFoodName("");
    setDateIntroduced(localISODate());
    setIsAllergen(false);
    setSelectedAllergen("");
    setReactionNotes("");
    setIngredients("");
    setBrand("");
    setBarcode("");
    setShowForm(false);
    // The 4-day wait only applies to a brand-new food, not a daily staple.
    if (!isEditing && firstTry) {
      let dismissedForGood = false;
      try {
        dismissedForGood = localStorage.getItem(DISMISSED_4DAY_KEY) === "1";
      } catch {}
      if (!dismissedForGood) setShow4DayCard(true);
    }
    setSaving(false);
    // Deliberately not awaited/surfaced as an error toast: the save above
    // already succeeded and the user has already moved on by the time this
    // resolves. Previously this called loadData() (which does toast on
    // failure) unawaited — if the user navigated to Home before this
    // in-flight re-fetch settled, a transient failure here fired a global
    // toast that appeared on whatever screen they'd already navigated to,
    // looking exactly like "hitting back Home broke something" when the
    // save itself was actually fine.
    loadData().catch((err) => {
      logError("[first-foods] background refresh after save failed:", err);
    });
  }

  const searched = search.trim()
    ? foods.filter((f) => f.food_name.toLowerCase().includes(search.trim().toLowerCase()))
    : foods;
  const filtered = sortFoods(searched, sortMode);
  const firsts = firstTryIds(foods);
  const usualFoods = recentDistinctFoods(foods, 8);
  const week = weekStats(foods);
  const allergensTried = computeAllergenProgress(foods).introduced.length;
  const groups =
    sortMode === "recent"
      ? groupByPeriod(filtered)
      : [{ period: "all", label: "", items: filtered }];

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background pb-28 animate-fade-in">
      {/* Header */}
      <header className="px-5 pt-10 pb-4 sm:px-6">
        <div className="mx-auto max-w-md">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              aria-label="Back to Track"
              onClick={() => navigate({ to: "/tracking" })}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full p-2 text-muted-foreground hover:bg-muted"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Utensils className="h-4 w-4" />
              </span>
              <div>
                <h1 className="font-display text-xl font-semibold tracking-tight">Food Log</h1>
                <p className="font-body text-xs text-muted-foreground">{child?.name}</p>
              </div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={startScan}
                disabled={lookingUp}
                className="flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1.5 font-body text-xs font-semibold text-primary disabled:opacity-60"
              >
                {lookingUp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ScanLine className="h-3.5 w-3.5" />
                )}{" "}
                Scan
              </button>
              <button
                type="button"
                onClick={() => {
                  if (
                    !requirePro(
                      "Receipt import",
                      "Upload a receipt photo and pick which products and foods to watch for recalls.",
                    )
                  )
                    return;
                  navigate({ to: "/receipt-import" });
                }}
                className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 font-body text-xs font-semibold"
              >
                Receipt
              </button>
              <button
                type="button"
                onClick={openAdd}
                className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 font-body text-xs font-semibold text-primary-foreground"
              >
                <Plus className="h-3.5 w-3.5" /> Add food
              </button>
            </div>
          </div>
          <p className="font-body text-xs leading-relaxed text-muted-foreground">
            Log everything {child?.name || "your baby"} eats — new foods and everyday favorites — so
            packaged foods are checked for recalls every 30 minutes. Scan a pouch or puffs package
            for the most accurate match. Any caregiver with access to {child?.name || "this child"}{" "}
            can add to it too.
          </p>
        </div>
      </header>

      <main className="px-5 sm:px-6">
        <div className="mx-auto max-w-md space-y-4">
          {/* This week at a glance */}
          {foods.length > 0 && (
            <div className="flex gap-3">
              <div className="flex-1 rounded-2xl border border-border/60 bg-card p-3 text-center">
                <p className="font-display text-xl font-semibold">{week.loggedThisWeek}</p>
                <p className="font-body text-[0.6875rem] text-muted-foreground">logged this week</p>
              </div>
              <div className="flex-1 rounded-2xl border border-border/60 bg-card p-3 text-center">
                <p className="font-display text-xl font-semibold text-primary">
                  {week.newThisWeek}
                </p>
                <p className="font-body text-[0.6875rem] text-muted-foreground">new this week</p>
              </div>
              <div className="flex-1 rounded-2xl border border-border/60 bg-card p-3 text-center">
                <p className="font-display text-xl font-semibold">{uniqueFoodCount(foods)}</p>
                <p className="font-body text-[0.6875rem] text-muted-foreground">foods tried</p>
              </div>
            </div>
          )}

          {/* Allergen progress */}
          {foods.length > 0 && <AllergenProgressCard foods={foods} />}

          {/* Every ingredient the child has tried, rolled up from scans */}
          {foods.some((f) => f.ingredients) && <IngredientsTriedCard foods={foods} />}

          {/* 4-day wait reminder */}
          {show4DayCard && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 animate-scale-in">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-body text-sm font-semibold text-amber-800">
                    4-day wait reminder
                  </p>
                  <p className="mt-1 font-body text-sm text-amber-800 leading-relaxed">
                    Many pediatricians suggest waiting around 4 days before introducing another new
                    food — confirm this approach with your own doctor.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShow4DayCard(false);
                    try {
                      localStorage.setItem(DISMISSED_4DAY_KEY, "1");
                    } catch {}
                  }}
                  aria-label="Dismiss this tip"
                  className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full p-1 text-amber-800 hover:bg-amber-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Add food form */}
          <DialogPrimitive.Root
            open={showForm}
            onOpenChange={(o) => {
              if (!o) closeForm();
            }}
          >
            <DialogPortal>
              <DialogOverlay />
              <DialogPrimitive.Content
                aria-describedby={undefined}
                // A stray tap on the dimmed background shouldn't throw away
                // what the parent typed — close with ✕ or Cancel instead.
                onInteractOutside={(e) => e.preventDefault()}
                onOpenAutoFocus={(e) => e.preventDefault()}
                className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-3xl border border-border/60 bg-card shadow-xl duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-3xl"
              >
                <div className="flex items-center justify-between border-b border-border/60 px-4 pb-3 pt-4">
                  <DialogPrimitive.Title className="font-display text-base font-semibold">
                    {editingId ? "Edit food" : "Log a food"}
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Close
                    aria-label="Close"
                    className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
                  >
                    <X className="h-4 w-4" />
                  </DialogPrimitive.Close>
                </div>

                <div ref={formRef} className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4">
                  {barcode && (
                    <div className="mb-3 flex items-start gap-2 rounded-xl bg-primary/10 px-3 py-2">
                      <ScanLine className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                      <p className="font-body text-xs text-foreground/80">
                        Scanned code {barcode} — check the name and ingredients match the package
                        before saving.
                      </p>
                    </div>
                  )}

                  {!editingId && !fromScan && usualFoods.length > 0 && (
                    <div className="mb-3">
                      <p className="mb-1 font-body text-xs text-muted-foreground">
                        Your usual foods
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {usualFoods.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => fillFrom(f)}
                            className="rounded-full border border-border/60 bg-background px-3 py-1 font-body text-xs text-foreground/80 hover:border-primary/60"
                          >
                            {parseFoodName(f.food_name).base}
                            {f.brand ? (
                              <span className="text-muted-foreground"> · {f.brand}</span>
                            ) : null}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!editingId && !fromScan && (
                    <FoodSearch
                      knownBrands={foods.map((f) => f.brand)}
                      onPick={(p) => {
                        setFoodName(p.name);
                        if (p.kind === "fresh") {
                          setIsPackaged(false);
                        } else if (p.kind === "typed") {
                          if (p.brand) {
                            setBrand(p.brand);
                            setIsPackaged(true);
                          }
                        } else {
                          setIsPackaged(true);
                          if (p.brand) setBrand(p.brand);
                          if (p.barcode) setBarcode(p.barcode);
                        }
                      }}
                    />
                  )}

                  <div className="mb-3">
                    <label className="mb-1 block font-body text-xs text-muted-foreground">
                      What kind of food is it?
                    </label>
                    <div className="flex gap-2">
                      {([true, false] as const).map((v) => (
                        <button
                          key={String(v)}
                          type="button"
                          aria-pressed={isPackaged === v}
                            onClick={() => setIsPackaged(v)}
                          className={`flex-1 rounded-xl border px-3 py-2 font-body text-xs transition-colors ${
                            isPackaged === v
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border/60 bg-background text-muted-foreground"
                          }`}
                        >
                          {v ? "Store-bought" : "Fresh or homemade"}
                        </button>
                      ))}
                    </div>
                    {isPackaged === true && !barcode && (
                      <p className="mt-1.5 font-body text-[0.6875rem] text-muted-foreground">
                        For the most accurate recall checks,{" "}
                        <button
                          type="button"
                          onClick={startScan}
                          className="font-semibold text-primary"
                        >
                          scan the barcode
                        </button>
                        . Otherwise enter the brand and the product name exactly as printed.
                      </p>
                    )}
                    {isPackaged === false && (
                      <p className="mt-1.5 font-body text-[0.6875rem] text-muted-foreground">
                        Fresh and homemade foods aren't checked against recalls.
                      </p>
                    )}
                  </div>

                  <div className="mb-3">
                    <label className="mb-1 block font-body text-xs text-muted-foreground">
                      Brand{" "}
                      <span className="text-muted-foreground">
                        {isPackaged ? "(needed for recall checks)" : "(optional)"}
                      </span>
                    </label>
                    <input
                      type="text"
                      ref={brandInputRef}
                      placeholder="e.g. Happy Baby"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      className="w-full rounded-xl border border-border/60 bg-background px-3 py-2 font-body text-sm outline-none focus:border-primary"
                    />
                  </div>

                  <div className="mb-3">
                    <label className="mb-1 block font-body text-xs text-muted-foreground">
                      {isPackaged ? "Product name" : "Food name"}{" "}
                      {isPackaged && (
                        <span className="text-muted-foreground">(exactly as printed)</span>
                      )}
                    </label>
                    <input
                      id="first-food-name"
                      type="text"
                      autoComplete="off"
                      placeholder="e.g. Banana, or the full name on the package"
                      value={foodName}
                      onChange={(e) => setFoodName(e.target.value)}
                      className="w-full rounded-xl border border-border/60 bg-background px-3 py-2 font-body text-sm outline-none focus:border-primary"
                    />
                  </div>

                  {isPackaged === true && brand.trim() && foodName.trim() && (
                    <p className="-mt-1 mb-3 font-body text-[0.6875rem] font-semibold text-emerald-700 dark:text-emerald-400">
                      ✓ {brand.trim()} {foodName.trim()} will be checked for recalls
                    </p>
                  )}

                  <div className="mb-3">
                    <label className="mb-1 block font-body text-xs text-muted-foreground">
                      Date eaten
                    </label>
                    <input
                      type="date"
                      value={dateIntroduced}
                      max={localISODate()}
                      onChange={(e) => setDateIntroduced(e.target.value)}
                      className="w-full rounded-xl border border-border/60 bg-background px-3 py-2 font-body text-sm outline-none focus:border-primary"
                    />
                  </div>

                  <div className="mb-3">
                    <label className="flex items-center gap-2 font-body text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isAllergen}
                        onChange={(e) => setIsAllergen(e.target.checked)}
                        className="rounded"
                      />
                      <span>This is one of the top 9 allergens</span>
                    </label>
                  </div>

                  {isAllergen && (
                    <div className="mb-3">
                      <label className="mb-1 block font-body text-xs text-muted-foreground">
                        Which allergen?
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {TOP_ALLERGENS.map((a) => (
                          <button
                            key={a}
                            type="button"
                            aria-pressed={selectedAllergen === a}
                            onClick={() => setSelectedAllergen(selectedAllergen === a ? "" : a)}
                            className={`rounded-full border px-3 py-1 font-body text-xs transition-colors ${
                              selectedAllergen === a
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border/60 bg-background text-muted-foreground hover:border-primary/60"
                            }`}
                          >
                            {a}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="mb-3">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="block font-body text-xs text-muted-foreground">
                        Ingredients <span className="text-muted-foreground">(optional)</span>
                      </label>
                      <button
                        type="button"
                        onClick={startScan}
                        disabled={lookingUp}
                        className="flex items-center gap-1 font-body text-xs font-semibold text-primary disabled:opacity-60"
                      >
                        <ScanLine className="h-3 w-3" /> Scan package
                      </button>
                    </div>
                    <textarea
                      placeholder="Scan a package to fill this in, or type the ingredients as printed."
                      value={ingredients}
                      onChange={(e) => setIngredients(e.target.value)}
                      rows={3}
                      className="w-full resize-none rounded-xl border border-border/60 bg-background px-3 py-2 font-body text-sm outline-none focus:border-primary"
                    />
                    {parseIngredients(ingredients).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {parseIngredients(ingredients).map((ing) => (
                          <span
                            key={ing}
                            className="rounded-full bg-muted px-2 py-0.5 font-body text-[0.6875rem] text-foreground/70"
                          >
                            {ing}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mb-4">
                    <label className="mb-1 block font-body text-xs text-muted-foreground">
                      Reaction notes <span className="text-muted-foreground">(optional)</span>
                    </label>
                    <textarea
                      placeholder="Any reaction to note? e.g. mild rash, no issues, etc."
                      value={reactionNotes}
                      onChange={(e) => setReactionNotes(e.target.value)}
                      rows={2}
                      className="w-full resize-none rounded-xl border border-border/60 bg-background px-3 py-2 font-body text-sm outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div className="flex gap-2 border-t border-border/60 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="flex-1 rounded-full bg-primary py-2 font-body text-sm font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    {saving ? "Saving…" : editingId ? "Save changes" : "Log food"}
                  </button>
                  <button
                    type="button"
                    onClick={closeForm}
                    className="rounded-full border border-border/60 px-4 py-2 font-body text-sm text-muted-foreground"
                  >
                    Cancel
                  </button>
                </div>
              </DialogPrimitive.Content>
            </DialogPortal>
          </DialogPrimitive.Root>

          {/* Search bar + sort toggle */}
          {foods.length > 0 && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search your food log…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-2xl border border-border/60 bg-card py-2.5 pl-9 pr-4 font-body text-sm outline-none focus:border-primary"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-body text-xs text-muted-foreground">Sort:</span>
                {(["recent", "az"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSortMode(mode)}
                    className={`rounded-full px-3 py-1 font-body text-xs font-medium transition-colors ${
                      sortMode === mode
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground hover:bg-muted/70"
                    }`}
                  >
                    {mode === "recent" ? "Recent" : "A–Z"}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Allergen legend */}
          {foods.some((f) => f.is_allergen) && (
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
              <p className="font-body text-xs text-muted-foreground">
                Orange badge = top 9 allergen
              </p>
            </div>
          )}

          {/* Food list */}
          {filtered.length > 0 ? (
            groups.map((g) => (
              <div key={g.period} className="space-y-1.5">
                {g.label && (
                  <p className="px-1 font-body text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {g.label}
                  </p>
                )}
                <div className="rounded-3xl border border-border/60 bg-card divide-y divide-border/40">
                  {g.items.map((f) => (
                    <div key={f.id} className="flex items-start gap-3 px-4 py-3">
                      <CategoryBadge
                        icon={Utensils}
                        illustration={foodIllustration(parseFoodName(f.food_name).base)}
                        className="h-11 w-11"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-body text-sm font-medium text-foreground">
                            {f.food_name}
                          </p>
                          {firsts.has(f.id) && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 font-body text-[0.625rem] font-semibold text-primary">
                              <Sparkles className="h-2.5 w-2.5" /> New food
                            </span>
                          )}
                          {f.is_allergen && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-200 px-2 py-0.5 font-body text-[0.625rem] font-semibold text-amber-800">
                              <ShieldAlert className="h-2.5 w-2.5" /> Allergen
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-body text-[0.6875rem] text-muted-foreground">
                          {firsts.has(f.id) ? "First tried" : "Eaten"}{" "}
                          {new Date(f.date_introduced + "T00:00:00").toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </p>
                        {f.brand && (
                          <p className="mt-0.5 font-body text-[0.6875rem] text-muted-foreground">
                            {f.brand}
                          </p>
                        )}
                        <RecallStatusBadge food={f} onFix={() => openEdit(f)} />

                        {f.reaction_notes && (
                          <p className="mt-1 font-body text-xs text-foreground/70 italic">
                            "{f.reaction_notes}"
                          </p>
                        )}
                        {f.ingredients && (
                          <details className="mt-1.5">
                            <summary className="cursor-pointer font-body text-[0.6875rem] font-semibold text-primary">
                              {parseIngredients(f.ingredients).length} ingredients
                            </summary>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {parseIngredients(f.ingredients).map((ing) => (
                                <span
                                  key={ing}
                                  className="rounded-full bg-muted px-2 py-0.5 font-body text-[0.625rem] text-foreground/70"
                                >
                                  {ing}
                                </span>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(f)}
                          aria-label={`Edit ${f.food_name}`}
                          className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteFood(f)}
                          aria-label={`Delete ${f.food_name}`}
                          className="rounded-full p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        {g.period !== "today" && (
                          <button
                            type="button"
                            onClick={() => void logAgain(f)}
                            disabled={loggingAgainId !== null}
                            aria-label={`Log ${f.food_name} again for today`}
                            className="flex items-center gap-1 rounded-full border border-primary/40 px-2 py-1 font-body text-[0.6875rem] font-semibold text-primary disabled:opacity-60"
                          >
                            {loggingAgainId === f.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3 w-3" />
                            )}
                            Today
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          ) : search.trim() ? (
            <div className="rounded-3xl border border-dashed border-border bg-card/40 px-6 py-8 text-center">
              <p className="font-body text-sm text-muted-foreground">
                No foods found matching "<strong>{search}</strong>"
                {!filtered.find((f) => f.food_name.toLowerCase().includes(search.toLowerCase())) &&
                foods.length > 0
                  ? " — this food hasn't been logged yet."
                  : "."}
              </p>
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-border bg-card/40 px-6 py-10 text-center animate-scale-in">
              <span style={{ fontSize: 36 }}>🥣</span>
              <p className="mt-3 font-display text-base font-semibold">No foods logged yet</p>
              <p className="mt-1 font-body text-sm text-muted-foreground max-w-xs mx-auto">
                Tap <strong>Add food</strong> to log what {child?.name} eats — new foods, daily
                favorites and allergen introductions — so packaged foods get checked for recalls.
              </p>
            </div>
          )}

          {/* Count summary */}
          {foods.length > 0 && (
            <div className="flex gap-3">
              <div className="flex-1 rounded-2xl border border-border/60 bg-card p-3 text-center">
                <p className="font-display text-xl font-semibold">{foods.length}</p>
                <p className="font-body text-[0.6875rem] text-muted-foreground">total logs</p>
              </div>
              <div className="flex-1 rounded-2xl border border-border/60 bg-card p-3 text-center">
                <p className="font-display text-xl font-semibold text-amber-800">
                  {allergensTried}
                </p>
                <p className="font-body text-[0.6875rem] text-muted-foreground">allergens tried</p>
              </div>
              <div className="flex-1 rounded-2xl border border-border/60 bg-card p-3 text-center">
                <p className="font-display text-xl font-semibold text-destructive">
                  {foods.filter((f) => f.reaction_notes).length}
                </p>
                <p className="font-body text-[0.6875rem] text-muted-foreground">with notes</p>
              </div>
            </div>
          )}

          {/* 4-day guidance note */}
          <div className="rounded-2xl bg-muted/40 px-4 py-3">
            <p className="font-body text-xs text-muted-foreground leading-relaxed">
              When trying something new, many pediatricians suggest one new food at a time and
              waiting around 4 days before the next — this helps identify any reactions. Always
              follow your own doctor's guidance.
            </p>
          </div>
        </div>
      </main>

      <BarcodeScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        manualEntryFieldId="first-food-name"
        onDetected={(code) => {
          void handleScanned(code);
        }}
      />

      <BottomNav />
    </div>
  );
}

/**
 * Rolls every scanned package's ingredient list into one alphabetical list of
 * everything the child has tried, with the foods each ingredient came from.
 * Package data can be incomplete or out of date, so the label is still the
 * source of truth — that caveat is shown to the parent.
 */
function IngredientsTriedCard({
  foods,
}: {
  foods: { ingredients?: string | null; food_name?: string }[];
}) {
  const [open, setOpen] = useState(false);
  const items = collectIngredients(foods);
  if (items.length === 0) return null;
  const shown = open ? items : items.slice(0, 12);

  return (
    <div className="rounded-3xl border border-border/60 bg-card p-4">
      <p className="font-body text-sm font-semibold">{items.length} ingredients tried</p>
      <p className="mt-0.5 font-body text-[0.6875rem] text-muted-foreground">
        From the packaged foods you've scanned. Always check the label itself — package data can be
        incomplete or change.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {shown.map((i) => (
          <span
            key={i.name}
            title={i.foods.join(", ")}
            className="rounded-full bg-muted px-2 py-0.5 font-body text-[0.6875rem] text-foreground/70"
          >
            {i.name}
          </span>
        ))}
      </div>
      {items.length > 12 && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="mt-2.5 font-body text-xs font-semibold text-primary"
        >
          {open ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </div>
  );
}

/**
 * "N of 9 top allergens introduced" — turns the free-form food log into an
 * at-a-glance checklist against the AAP's top 9 allergens (the same list
 * TOP_ALLERGENS/the add-food form already uses), so a parent can see what's
 * left without scrolling the whole list and manually checking each name.
 */
function AllergenProgressCard({ foods }: { foods: { food_name: string }[] }) {
  const { introduced, remaining } = computeAllergenProgress(foods);
  const total = TOP_ALLERGENS.length;
  const pct = Math.round((introduced.length / total) * 100);

  return (
    <div className="rounded-2xl border border-border/60 bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-body text-sm font-semibold text-foreground">Allergen progress</p>
        <p className="font-body text-xs font-semibold text-primary">
          {introduced.length} of {total}
        </p>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {introduced.map((a) => (
          <span
            key={a}
            className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 font-body text-[0.6875rem] font-medium text-primary"
          >
            <Check className="h-2.5 w-2.5" /> {a}
          </span>
        ))}
        {remaining.map((a) => (
          <span
            key={a}
            className="inline-flex items-center rounded-full border border-border/60 px-2 py-0.5 font-body text-[0.6875rem] text-muted-foreground"
          >
            {a}
          </span>
        ))}
      </div>
      {remaining.length === 0 ? (
        <p className="mt-3 font-body text-xs text-muted-foreground">
          All top 9 allergens have been introduced at least once. Keep offering them regularly to
          maintain tolerance — check with your pediatrician on how often.
        </p>
      ) : (
        <p className="mt-3 font-body text-xs text-muted-foreground">
          Tag a food as an allergen when you log it to track it here. Always introduce allergens one
          at a time and follow your pediatrician's guidance, especially for a child with a family
          history of allergies.
        </p>
      )}
    </div>
  );
}
