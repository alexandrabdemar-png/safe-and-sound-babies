import { supabase } from "@/integrations/supabase/client";
import { setActiveChildId } from "@/hooks/useActiveChild";
import { settleWithin } from "@/lib/promiseTimeout";

const STORAGE_KEY = "safesound.activeChildId";

/** The remembered child when this account can see it, else the first child. */
export function pickActiveChildId(stored: string | null, children: { id: string }[]): string | null {
  if (stored && children.some((c) => c.id === stored)) return stored;
  return children[0]?.id ?? null;
}

/**
 * The child to attach a new record to. The remembered id belongs to the
 * phone, not the account: after signing in with a different account (or
 * deleting a child) it can name a child this account doesn't own, and the
 * database then refuses the save. Never write the stored id unchecked.
 * Throws when the children can't be loaded.
 */
export async function resolveActiveChildId(): Promise<string | null> {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    /* storage unavailable: fall back to the first child */
  }
  const { data, error } = await settleWithin(
    Promise.resolve(
      supabase.from("children").select("id").order("created_at", { ascending: true }),
    ),
    10000,
    "Child profiles",
  );
  if (error) throw error;
  const id = pickActiveChildId(stored, data ?? []);
  if (id !== stored) setActiveChildId(id);
  return id;
}
