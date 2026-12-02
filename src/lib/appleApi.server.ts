import type { AppleEnv, AppleTransaction } from "./appleIap.server";

// Direct App Store Server API call using Web Crypto only. Apple's official
// library crashes in our server runtime ("Disallowed operation called within
// global scope"), which made every purchase confirmation fail. The response
// arrives over TLS from Apple's own host, authenticated by our signed token,
// so its transaction payload is trusted as Apple's answer.

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlJson = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

function pemToPkcs8(pem: string): ArrayBuffer {
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [^-]+-----|-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not configured`);
  return v;
};

async function appleToken(): Promise<string> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(need("APPLE_IAP_PRIVATE_KEY")),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const now = Math.floor(Date.now() / 1000);
  const input = `${b64urlJson({ alg: "ES256", kid: need("APPLE_IAP_KEY_ID"), typ: "JWT" })}.${b64urlJson({
    iss: need("APPLE_IAP_ISSUER_ID"),
    iat: now,
    exp: now + 300,
    aud: "appstoreconnect-v1",
    bid: need("APPLE_IAP_BUNDLE_ID"),
  })}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(input)),
  );
  return `${input}.${b64url(sig)}`;
}

export function decodeJwsPayload<T>(jws: string): T {
  const part = jws.split(".")[1];
  if (!part) throw new Error("Malformed Apple JWS");
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export async function fetchAppleTransaction(
  transactionId: string,
  env: AppleEnv,
): Promise<AppleTransaction> {
  const host = env === "sandbox" ? "api.storekit-sandbox.itunes.apple.com" : "api.storekit.itunes.apple.com";
  const res = await fetch(`https://${host}/inApps/v1/transactions/${transactionId}`, {
    headers: { Authorization: `Bearer ${await appleToken()}` },
  });
  if (!res.ok) throw new Error(`Apple ${env} lookup failed: HTTP ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { signedTransactionInfo?: string };
  if (!body.signedTransactionInfo) throw new Error("Apple returned no transaction info for this id");
  const tx = decodeJwsPayload<AppleTransaction>(body.signedTransactionInfo);
  if (tx.bundleId !== need("APPLE_IAP_BUNDLE_ID")) throw new Error("Transaction is for a different app");
  return tx;
}

// Apple's own answer about a subscription: its current status and its latest
// transaction. Status: 1 active, 2 expired, 3 billing retry, 4 grace period,
// 5 revoked (refunded).
export type AppleSubscriptionStatus = { env: AppleEnv; status: number; tx: AppleTransaction };

/**
 * GET /inApps/v1/subscriptions/{originalTransactionId}. Returns null when
 * Apple has no such subscription in this environment (HTTP 404) and throws on
 * any other failure, so callers can tell "does not exist" from "try again".
 */
export async function fetchAppleSubscriptionStatus(
  originalTransactionId: string,
  env: AppleEnv,
): Promise<AppleSubscriptionStatus | null> {
  const host = env === "sandbox" ? "api.storekit-sandbox.itunes.apple.com" : "api.storekit.itunes.apple.com";
  const res = await fetch(`https://${host}/inApps/v1/subscriptions/${originalTransactionId}`, {
    headers: { Authorization: `Bearer ${await appleToken()}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Apple ${env} subscription lookup failed: HTTP ${res.status} ${await res.text()}`);
  const body = (await res.json()) as {
    bundleId?: string;
    data?: {
      lastTransactions?: { originalTransactionId?: string; status?: number; signedTransactionInfo?: string }[];
    }[];
  };
  const bundleId = need("APPLE_IAP_BUNDLE_ID");
  if (body.bundleId !== bundleId) throw new Error("Subscription is for a different app");
  const last = (body.data ?? [])
    .flatMap((group) => group.lastTransactions ?? [])
    .find((t) => t.originalTransactionId === originalTransactionId);
  if (!last?.signedTransactionInfo || typeof last.status !== "number") return null;
  const tx = decodeJwsPayload<AppleTransaction>(last.signedTransactionInfo);
  if (tx.bundleId !== bundleId) throw new Error("Transaction is for a different app");
  return { env, status: last.status, tx };
}
