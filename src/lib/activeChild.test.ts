import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ result: { data: [] as { id: string }[] | null, error: null as unknown } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ order: async () => db.result }) }) },
}));

import { pickActiveChildId, resolveActiveChildId } from "./activeChild";

const KEY = "safesound.activeChildId";

describe("active child for new records", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    const localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    vi.stubGlobal("localStorage", localStorage);
    vi.stubGlobal("window", { localStorage });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the remembered child when the account has it", () => {
    expect(pickActiveChildId("b", [{ id: "a" }, { id: "b" }])).toBe("b");
  });

  it("regression: a child remembered from another account is replaced, not sent with the bottle", async () => {
    store.set(KEY, "other-accounts-child");
    db.result = { data: [{ id: "mine" }], error: null };
    expect(await resolveActiveChildId()).toBe("mine");
    expect(store.get(KEY)).toBe("mine");
  });

  it("returns null and forgets the old id when the account has no children", async () => {
    store.set(KEY, "other-accounts-child");
    db.result = { data: [], error: null };
    expect(await resolveActiveChildId()).toBeNull();
    expect(store.has(KEY)).toBe(false);
  });

  it("throws rather than guessing when children can't be loaded", async () => {
    store.set(KEY, "mine");
    db.result = { data: null, error: { message: "offline" } };
    await expect(resolveActiveChildId()).rejects.toEqual({ message: "offline" });
    expect(store.get(KEY)).toBe("mine");
  });
});
