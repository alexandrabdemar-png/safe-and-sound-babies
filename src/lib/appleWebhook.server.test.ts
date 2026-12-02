import { describe, it, expect, vi } from "vitest";
import { handleAppleWebhook, type AppleWebhookDeps } from "./appleWebhook.server";
import type { AppleSubscriptionRow, AppleTransaction } from "./appleIap.server";

const userId = "11111111-1111-1111-1111-111111111111";
const originalId = "2000000000000001";
const DAY = 24 * 60 * 60 * 1000;

const b64url = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const jws = (payload: unknown) => `${b64url({ alg: "ES256" })}.${b64url(payload)}.c2ln`;
const notification = (notificationType: string, tx?: Record<string, unknown>) => ({
  signedPayload: jws({ notificationType, data: tx ? { signedTransactionInfo: jws(tx) } : {} }),
});

const appleTx = (overrides: Partial<AppleTransaction> = {}): AppleTransaction => ({
  originalTransactionId: originalId,
  transactionId: "2000000000000002",
  productId: "monthlyplan",
  bundleId: "com.peaceofmine.baby",
  appAccountToken: userId,
  expiresDate: Date.now() + 30 * DAY,
  environment: "Sandbox",
  ...overrides,
});

/** A fake subscriptions table plus a fake Apple that only knows the given sandbox subscription. */
function setup(apple: { status: number; tx: AppleTransaction } | null) {
  const table = new Map<string, AppleSubscriptionRow>();
  const state = { apple };
  const deps: AppleWebhookDeps = {
    lookup: vi.fn(async (id, env) =>
      env === "sandbox" && state.apple && id === state.apple.tx.originalTransactionId
        ? { env, ...state.apple }
        : null,
    ),
    upsert: vi.fn(async (row) => void table.set(row.apple_original_transaction_id, row)),
    log: vi.fn(),
  };
  return { table, state, deps };
}

describe("Apple subscription notifications", () => {
  it("a renewal (DID_RENEW) extends current_period_end and keeps the plan pro", async () => {
    const firstEnd = Date.now() + 1 * DAY;
    const renewedEnd = firstEnd + 30 * DAY;
    const { table, state, deps } = setup({ status: 1, tx: appleTx({ expiresDate: firstEnd }) });

    await handleAppleWebhook(notification("SUBSCRIBED", { originalTransactionId: originalId }), deps);
    expect(table.get(originalId)?.current_period_end).toBe(new Date(firstEnd).toISOString());

    state.apple = { status: 1, tx: appleTx({ transactionId: "2000000000000003", expiresDate: renewedEnd }) };
    const res = await handleAppleWebhook(notification("DID_RENEW", { originalTransactionId: originalId }), deps);

    expect(res.status).toBe(200);
    const row = table.get(originalId);
    expect(row?.plan).toBe("pro");
    expect(row?.user_id).toBe(userId);
    expect(row?.current_period_end).toBe(new Date(renewedEnd).toISOString());
    expect(table.size).toBe(1);
  });

  it("a REFUND sets the plan to free", async () => {
    const { table, deps } = setup({ status: 5, tx: appleTx({ revocationDate: Date.now() - 1000 }) });
    const res = await handleAppleWebhook(notification("REFUND", { originalTransactionId: originalId }), deps);
    expect(res.status).toBe(200);
    expect(table.get(originalId)?.plan).toBe("free");
    expect(table.get(originalId)?.status).toBe("canceled");
  });

  it("an EXPIRED subscription sets the plan to free", async () => {
    const { table, deps } = setup({ status: 2, tx: appleTx({ expiresDate: Date.now() - DAY }) });
    await handleAppleWebhook(notification("EXPIRED", { originalTransactionId: originalId }), deps);
    expect(table.get(originalId)?.plan).toBe("free");
  });

  it("garbage payloads are rejected and write nothing", async () => {
    const { deps } = setup({ status: 1, tx: appleTx() });
    for (const body of [null, {}, { signedPayload: 42 }, { signedPayload: "not-a-jws" }, { signedPayload: "a.%%%.c" }]) {
      const res = await handleAppleWebhook(body, deps);
      expect(res.status).toBe(400);
    }
    const badId = await handleAppleWebhook(notification("DID_RENEW", { originalTransactionId: "1/../x" }), deps);
    expect(badId.status).toBe(400);
    expect(deps.lookup).not.toHaveBeenCalled();
    expect(deps.upsert).not.toHaveBeenCalled();
  });

  it("a forged purchase Apple has never heard of is rejected and writes nothing", async () => {
    const { deps } = setup(null);
    const forged = notification("SUBSCRIBED", {
      originalTransactionId: "9999999999999999",
      appAccountToken: userId,
      productId: "annualplan",
      expiresDate: Date.now() + 365 * DAY,
    });
    const res = await handleAppleWebhook(forged, deps);
    expect(res.status).toBe(400);
    expect(deps.upsert).not.toHaveBeenCalled();
  });

  it("a forged REFUND for a real, active subscription cannot remove Pro", async () => {
    const { table, deps } = setup({ status: 1, tx: appleTx() });
    const forged = notification("REFUND", { originalTransactionId: originalId, appAccountToken: "attacker" });
    await handleAppleWebhook(forged, deps);
    expect(table.get(originalId)?.plan).toBe("pro");
    expect(table.get(originalId)?.user_id).toBe(userId);
  });

  it("a TEST notification returns 200 and saves nothing", async () => {
    const { deps } = setup(null);
    const res = await handleAppleWebhook(notification("TEST"), deps);
    expect(res.status).toBe(200);
    expect(deps.upsert).not.toHaveBeenCalled();
  });

  it("fails (so Apple retries) when Apple cannot be reached", async () => {
    const { deps } = setup(null);
    deps.lookup = vi.fn(async () => {
      throw new Error("Apple unavailable");
    });
    await expect(
      handleAppleWebhook(notification("DID_RENEW", { originalTransactionId: originalId }), deps),
    ).rejects.toThrow("Apple unavailable");
    expect(deps.upsert).not.toHaveBeenCalled();
  });
});
