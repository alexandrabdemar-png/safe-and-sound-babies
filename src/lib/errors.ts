const FRIENDLY_MAP: [RegExp, string][] = [
  [/duplicate key|already exists/i, "Looks like that's already saved — no need to add it again."],
  [
    /foreign key|violates.*constraint/i,
    "Something doesn't line up on our end — please try again in a moment.",
  ],
  [
    /network|fetch|connection|offline/i,
    "Can't reach the internet right now. Check your connection and try again.",
  ],
  [
    /not authenticated|jwt expired|invalid.*token/i,
    "Your session expired — just sign in again and you'll be right back.",
  ],
  [
    /permission denied|row-level security/i,
    "You don't have permission for that action. If this seems wrong, try signing out and back in.",
  ],
  [/too many requests|rate limit/i, "You're moving fast — give it a second and try again."],
  [/timeout/i, "That's taking longer than expected. Check your connection and try again."],
  [
    /storage.*quota|quota exceeded/i,
    "Your device is almost out of space. Free up some storage and try again.",
  ],
];

/**
 * True when a Supabase/PostgREST error means a table (not just a column)
 * genuinely isn't reachable yet — either PostgREST's schema cache hasn't
 * picked it up ("Could not find the table 'public.x' in the schema
 * cache") or Postgres itself has no such relation (code 42P01 /
 * undefined_table, "relation ... does not exist"). Unlike a missing
 * column, there's no client-side fallback for a missing table — the
 * point of this check is purely to give a clearer, honest message
 * instead of the generic fallback, since "try again in a moment" is
 * misleading when the real fix is a deploy/migration issue on the server.
 */
export function isSchemaMissingTableError(error: {
  message: string;
  code?: string | null;
}): boolean {
  if (error.code === "42P01") return true; // Postgres: undefined_table
  return (
    /schema cache/i.test(error.message) &&
    (/could not find the table/i.test(error.message) ||
      /relation.*does not exist/i.test(error.message))
  );
}

/**
 * True when a Supabase/PostgREST error means a specific COLUMN (not the
 * whole table) isn't reachable yet — either Postgres has no such column
 * (code 42703 / undefined_column) or PostgREST's schema cache hasn't
 * picked it up. Generalizes the same detection src/lib/momentIcons.tsx's
 * isIconColumnUnavailableError uses for the `icon` column, parameterized
 * by column name so other resilient-retry call sites (e.g.
 * user_agreements.is_18_or_older in legal-consent.tsx) don't duplicate the regex logic.
 * Pair with a retry that omits the column — this is what lets a feature
 * work immediately for users even when a migration hasn't reached the
 * live database yet, rather than making them wait on it.
 */
export function isColumnUnavailableError(
  column: string,
  error: { message: string; code?: string | null },
): boolean {
  if (error.code === "42703") return true; // Postgres: undefined_column, independent of message text
  if (!new RegExp(column, "i").test(error.message)) return false;
  return /schema cache/i.test(error.message) || /does not exist/i.test(error.message);
}

/**
 * Pulls a usable message (and Postgres error code, when present) out of
 * anything a catch block might hand us. Supabase/PostgREST errors are
 * plain objects — { message, code, details, hint } — not Error instances,
 * so `raw instanceof Error` is false for the single most common error
 * shape in this codebase. Passing one of those objects straight to
 * `String()` produces the useless "[object Object]" rather than its
 * actual message, which silently defeated every pattern match below (and
 * the schema-missing-table check) for any caller that passed the raw
 * caught value instead of pre-extracting `.message` themselves.
 */
function extractMessage(raw: unknown): { message: string; code: string | null } {
  if (raw instanceof Error) return { message: raw.message, code: null };
  if (typeof raw === "string") return { message: raw, code: null };
  if (raw && typeof raw === "object") {
    const obj = raw as { message?: unknown; code?: unknown };
    if (typeof obj.message === "string") {
      return { message: obj.message, code: typeof obj.code === "string" ? obj.code : null };
    }
  }
  return { message: String(raw ?? ""), code: null };
}

/**
 * Convert a raw error message into something a parent would actually understand.
 * Falls back to a warm generic message rather than showing the raw error.
 */
export function friendlyError(raw: unknown): string {
  const { message: msg, code } = extractMessage(raw);
  if (isSchemaMissingTableError({ message: msg, code })) {
    return "This feature isn't fully set up on your account yet — we're on it. Please try again in a little while.";
  }
  for (const [pattern, friendly] of FRIENDLY_MAP) {
    if (pattern.test(msg)) return friendly;
  }
  // Never expose raw technical errors — return a warm fallback
  return "Something went wrong on our end. Give it a moment and try again — your data is safe.";
}

const AUTH_FRIENDLY_MAP: [RegExp, string][] = [
  [
    /user already registered|already.*registered/i,
    "Looks like you already have an account with that email — try signing in instead.",
  ],
  [
    /invalid login credentials/i,
    "That email or password doesn't match our records. Double-check and try again, or reset your password.",
  ],
  [/email not confirmed/i, "Please confirm your email first — check your inbox for the confirmation link."],
  [
    /password.*(?:known to be weak|easy to guess|compromised|pwned)/i,
    "That password is too easy to guess. Choose a unique password with at least 8 characters that you don't use elsewhere.",
  ],
  [
    /password should be at least|password.*at least \d+ characters/i,
    "Your password needs to be at least 8 characters.",
  ],
  [
    /unable to validate email address|invalid email/i,
    "That doesn't look like a valid email address.",
  ],
  [
    /signups? not allowed|signup.*disabled/i,
    "New sign-ups aren't available right now — please try again later.",
  ],
  [
    /email rate limit|over_email_send_rate_limit/i,
    "You've requested a few too many emails — please wait a bit before trying again.",
  ],
  [
    /too many requests|rate limit/i,
    "Too many attempts — please wait a minute and try again.",
  ],
  [
    /expired|invalid.*token|invalid.*link|token has expired/i,
    "That link has expired or already been used — request a new one.",
  ],
  [
    /database error saving new user|unexpected_failure/i,
    "We hit a snag creating your account. Please try again in a moment — if it keeps happening, let us know.",
  ],
];

/**
 * Convert a raw Supabase Auth (GoTrue) error into something a parent would
 * actually understand. Auth errors get their own map, separate from
 * friendlyError()'s data-save/load-tuned one, because GoTrue's message
 * strings ("User already registered", "Invalid login credentials", etc.)
 * don't match the read/write-error patterns that function looks for — and
 * because auth failures should never show a raw DB/constraint message to
 * someone trying to create an account.
 */
export function friendlyAuthError(raw: unknown): string {
  const { message: msg } = extractMessage(raw);
  // One sign-in or reset email per address per minute: asking for a magic
  // link right after a password reset is refused with the wait in seconds.
  const cooldown = /only request this after (\d+) seconds?/i.exec(msg);
  if (cooldown) {
    const seconds = Number(cooldown[1] ?? 60);
    return `We just sent an email to this address, so check your inbox and spam folder first. For security, you can ask for another in ${seconds} second${seconds === 1 ? "" : "s"}.`;
  }
  for (const [pattern, friendly] of AUTH_FRIENDLY_MAP) {
    if (pattern.test(msg)) return friendly;
  }
  // Never expose a raw GoTrue/Postgres error to someone trying to sign up —
  // fall back to a warm, actionable generic message instead.
  return "We couldn't complete that right now. Please try again in a moment.";
}

/**
 * True when Supabase's signUp() rejected because the email is already
 * registered. Exported separately (rather than left inline in
 * AUTH_FRIENDLY_MAP) so the signup screen specifically can route around
 * showing the "you already have an account" message — see auth.tsx's
 * handleEmailSubmit, which shows a neutral message instead for the signup
 * path only. Confirming or denying account existence in response to an
 * unauthenticated signup attempt is a real, if low-severity, account
 * enumeration issue (an attacker can script a list of emails through
 * signup and get back a confirmed roster of registered users) — the
 * message is still shown for OTHER contexts (this same regex stays in
 * AUTH_FRIENDLY_MAP for any other caller of friendlyAuthError), just not
 * on the signup form itself, which is the only place an anonymous caller
 * repeatedly controls the input.
 */
export function isAlreadyRegisteredAuthError(raw: unknown): boolean {
  const { message: msg } = extractMessage(raw);
  return /user already registered|already.*registered/i.test(msg);
}

/** Use when saving data fails */
export function saveError(): string {
  return "We couldn't save that right now. Tap to try again.";
}

/** Use when loading data fails */
export function loadError(): string {
  return "Having trouble loading your data. Pull to refresh or try again in a moment.";
}

/**
 * Extracts the most actionable detail from a Supabase/PostgREST error for
 * diagnostic purposes — `hint` (e.g. the literal GRANT/migration fix)
 * when present, otherwise `message`. Pair with `console.error(err)` for
 * the full object; this is meant for a toast or log line, not to replace
 * friendlyError() for regular end-user-facing copy.
 */
export function diagnosticDetail(err: unknown): string {
  if (err && typeof err === "object" && "hint" in err && err.hint) {
    return String(err.hint);
  }
  if (err instanceof Error) return err.message;
  return String(err);
}
