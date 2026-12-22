// "I replaced it" on an overdue product: the saved product now stands for the
// new item, so its clock restarts today and its next reminder is worked out.
import { supabase } from "@/integrations/supabase/client";
import { daysBetween, isOverdue, predictReplacementDate } from "@/lib/predictions";
import { categoryFromLabel, type CategoryKey } from "@/lib/productCategories";

type ReplaceableProduct = {
  category: string | null;
  recalled: boolean;
  replace_at: string | null;
  predicted_replacement_date: string | null;
};

// The new item's safe date is printed on it, so guessing one from the old
// item could tell a parent that something expired is fine.
const PRINTED_DATE_CATEGORIES = new Set<CategoryKey>([
  "car_seat",
  "formula",
  "breast_milk",
  "baby_food",
  "vitamins",
]);

/** Recalled products are left out: the recall has to be reviewed, not cleared by a tap. */
export function canMarkReplaced(product: ReplaceableProduct): boolean {
  const key = categoryFromLabel(product.category)?.key;
  return (
    !product.recalled &&
    !(key && PRINTED_DATE_CATEGORIES.has(key)) &&
    isOverdue(product.predicted_replacement_date ?? product.replace_at)
  );
}

/** Uses the saved replacement interval, else the time the last one was given. */
export function nextReplacementDate(
  old: {
    start: string | null;
    due: string | null;
    intervalMonths: number | null;
  },
  now = new Date(),
): string | null {
  const fromInterval = predictReplacementDate(now, old.intervalMonths);
  if (fromInterval) return fromInterval;
  if (!old.start || !old.due) return null;
  const days = daysBetween(new Date(old.start), new Date(old.due));
  if (!(days > 0)) return null;
  return new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

type ProductRow = {
  added_at: string | null;
  purchased_at: string | null;
  replace_at: string | null;
  predicted_replacement_date: string | null;
  lot_number?: string | null;
};
export type ReplacedFields = Partial<ProductRow>;

async function saveFields(productId: string, fields: ReplacedFields): Promise<void> {
  // .select() because a blocked update comes back as "0 rows", not an error.
  const { data, error } = await supabase
    .from("products")
    .update(fields as never)
    .eq("id", productId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("You don't have permission to change this product.");
}

export async function markProductReplaced(productId: string): Promise<{
  fields: ReplacedFields;
  nextDate: string | null;
  undo: () => Promise<ReplacedFields>;
}> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const userId = auth.user?.id;
  if (!userId) throw new Error("Please sign in again.");

  const ruleId = `replace:${productId}`;
  const [productRes, guidelineRes, dismissalRes] = await Promise.all([
    // "*" so lot_number is simply absent on databases without that column.
    supabase.from("products").select("*").eq("id", productId).single(),
    supabase
      .from("product_guidelines")
      .select("replacement_interval_months")
      .eq("product_id", productId)
      .maybeSingle(),
    supabase.from("insight_dismissals").select("*").eq("user_id", userId).eq("rule_id", ruleId),
  ]);
  const readError = productRes.error ?? guidelineRes.error ?? dismissalRes.error;
  if (readError) throw readError;

  const row = productRes.data as unknown as ProductRow;
  const dismissals = dismissalRes.data ?? [];
  const now = new Date();
  const nextDate = nextReplacementDate(
    {
      start: row.purchased_at ?? row.added_at,
      due: row.predicted_replacement_date ?? row.replace_at,
      intervalMonths: guidelineRes.data?.replacement_interval_months ?? null,
    },
    now,
  );

  const fields: ReplacedFields = {
    added_at: now.toISOString(),
    purchased_at: now.toISOString(),
    predicted_replacement_date: nextDate,
    replace_at: row.replace_at ? nextDate : null,
    // The old batch number would make recall checks compare the wrong item.
    ...("lot_number" in row ? { lot_number: null } : {}),
  };
  const before: ReplacedFields = {
    added_at: row.added_at,
    purchased_at: row.purchased_at,
    predicted_replacement_date: row.predicted_replacement_date,
    replace_at: row.replace_at,
    ...("lot_number" in row ? { lot_number: row.lot_number } : {}),
  };

  await saveFields(productId, fields);

  // A "Done" or "Remind me later" on the old item must not silence the new one.
  if (dismissals.length > 0) {
    const { error } = await supabase
      .from("insight_dismissals")
      .delete()
      .eq("user_id", userId)
      .eq("rule_id", ruleId);
    if (error) {
      await saveFields(productId, before);
      throw error;
    }
  }

  return {
    fields,
    nextDate,
    undo: async () => {
      await saveFields(productId, before);
      if (dismissals.length > 0) {
        const { error } = await supabase.from("insight_dismissals").insert(dismissals as never);
        if (error) throw error;
      }
      return before;
    },
  };
}
