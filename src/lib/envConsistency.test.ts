import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  parseEnvFile,
  projectRefFromUrl,
  projectRefFromAnonKey,
  collectProjectRefs,
  MODE_ENV_FILES,
  type EnvFile,
} from "./envConsistency";

const ROOT = resolve(import.meta.dirname, "../..");

function loadEnvFile(name: string): EnvFile | null {
  const path = resolve(ROOT, name);
  if (!existsSync(path)) return null;
  return { name, vars: parseEnvFile(readFileSync(path, "utf8")) };
}

describe("parseEnvFile", () => {
  it("parses quoted, unquoted, and commented lines", () => {
    const vars = parseEnvFile(
      ['# comment', 'A="one"', "B='two'", "C=three", "", "D=has=equals", "junkline"].join("\n"),
    );
    expect(vars).toEqual({ A: "one", B: "two", C: "three", D: "has=equals" });
  });
});

describe("projectRefFromUrl", () => {
  it("extracts the project ref", () => {
    expect(projectRefFromUrl("https://abc123.supabase.co")).toBe("abc123");
    expect(projectRefFromUrl("https://abc123.supabase.co/")).toBe("abc123");
  });
  it("returns null for non-project URLs", () => {
    expect(projectRefFromUrl(undefined)).toBeNull();
    expect(projectRefFromUrl("http://localhost:8080")).toBeNull();
    expect(projectRefFromUrl("https://example.com")).toBeNull();
  });
});

describe("projectRefFromAnonKey", () => {
  it("reads the ref out of a JWT-format anon key", () => {
    const payload = Buffer.from(JSON.stringify({ iss: "supabase", ref: "zzz999" })).toString(
      "base64url",
    );
    expect(projectRefFromAnonKey(`header.${payload}.sig`)).toBe("zzz999");
  });
  it("returns null for opaque or malformed keys", () => {
    expect(projectRefFromAnonKey("sb_publishable_abc")).toBeNull();
    expect(projectRefFromAnonKey("a.b.c")).toBeNull();
    expect(projectRefFromAnonKey(undefined)).toBeNull();
  });
});

describe("collectProjectRefs", () => {
  it("reports one ref when every file agrees", () => {
    const refs = collectProjectRefs([
      { name: ".env", vars: { SUPABASE_URL: "https://aaa.supabase.co", VITE_SUPABASE_PROJECT_ID: "aaa" } },
      { name: ".env.production", vars: { VITE_SUPABASE_URL: "https://aaa.supabase.co" } },
    ]);
    expect([...refs.keys()]).toEqual(["aaa"]);
  });

  it("reproduces the scanner outage: two refs across .env and .env.production", () => {
    const refs = collectProjectRefs([
      { name: ".env", vars: { SUPABASE_URL: "https://aaa.supabase.co" } },
      { name: ".env.production", vars: { VITE_SUPABASE_URL: "https://bbb.supabase.co" } },
    ]);
    expect([...refs.keys()].sort()).toEqual(["aaa", "bbb"]);
    expect(refs.get("bbb")).toEqual([".env.production:VITE_SUPABASE_URL"]);
  });
});

// ── Regression guards against the real repo ────────────────────────────────
describe("repo Supabase env configuration", () => {
  it("has a .env declaring a Supabase project", () => {
    const base = loadEnvFile(".env");
    expect(base, ".env must exist").not.toBeNull();
    expect([...collectProjectRefs([base!]).keys()].length).toBe(1);
  });

  it("has no mode-specific env file that overrides the backend in .env", () => {
    // `.env.development` / `.env.production` outrank `.env` in Vite. Payments
    // setup writes its browser token there, which is fine; backend addresses
    // or keys there would point the browser at another project.
    const overrides = MODE_ENV_FILES.flatMap((f) =>
      Object.keys(loadEnvFile(f)?.vars ?? {})
        .filter((k) => k.includes("SUPABASE"))
        .map((k) => `${f}:${k}`),
    );
    expect(overrides).toEqual([]);
  });

  it("every env file points at exactly one Supabase project", () => {
    const files = [".env", ...MODE_ENV_FILES]
      .map(loadEnvFile)
      .filter((f): f is EnvFile => f !== null);
    const refs = collectProjectRefs(files);
    expect(
      [...refs.entries()].map(([ref, where]) => `${ref} <- ${where.join(", ")}`),
      "multiple Supabase project refs found; browser and server would talk to different projects",
    ).toHaveLength(1);
  });

  it("the client URL and anon key in .env belong to the same project", () => {
    const base = loadEnvFile(".env")!;
    const urlRef = projectRefFromUrl(base.vars["VITE_SUPABASE_URL"]);
    const keyRef = projectRefFromAnonKey(base.vars["VITE_SUPABASE_PUBLISHABLE_KEY"]);
    expect(urlRef).toBeTruthy();
    if (keyRef) expect(keyRef).toBe(urlRef);
  });
});

// ── Guard: every VITE_* var the app reads must actually be declared ─────────
// Deleting the committed mode env files also deleted the only declaration of
// VITE_PAYMENTS_CLIENT_TOKEN, which would have silently disabled Stripe
// checkout in the browser. This walks src/ for `import.meta.env.VITE_*` reads
// and requires each one to exist in `.env` (or be explicitly optional).
describe("required client env vars are declared", () => {
  // Dev-only / documentation-only reads that are meant to be absent, plus
  // VITE_VAPID_PUBLIC_KEY — deliberately NOT committed to .env; vite.config.ts
  // injects it into the bundle at build time from server-side env so local
  // checkouts without the keypair still build (push just stays disabled).
  const OPTIONAL = new Set(["VITE_FORCE_PRO", "VITE_FOO", "VITE_VAPID_PUBLIC_KEY"]);

  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = resolve(dir, e.name);
      if (e.isDirectory()) return walk(p);
      return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
    });
  }

  it("declares every non-optional import.meta.env.VITE_* read in .env or a mode file", () => {
    const used = new Set<string>();
    for (const file of walk(resolve(ROOT, "src"))) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/import\.meta\.env\.(VITE_[A-Z0-9_]+)/g)) {
        if (!OPTIONAL.has(m[1]!)) used.add(m[1]!);
      }
    }
    expect(used.size, "expected the app to read at least one VITE_ var").toBeGreaterThan(0);
    const base = loadEnvFile(".env")!;
    const declared = Object.assign({}, base.vars, ...MODE_ENV_FILES.map((f) => loadEnvFile(f)?.vars));
    const missing = [...used].filter((k) => !declared[k]).sort();
    expect(missing, `these VITE_ vars are read by src/ but missing from .env: ${missing.join(", ")}`)
      .toEqual([]);
  });
});
