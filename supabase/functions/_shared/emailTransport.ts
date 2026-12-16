// How the shared email helpers (notify.ts, feedback.ts) hand a message to
// the app's email service. The real sender lives in appEmail.ts, which pulls
// in a Deno-only package; keeping the hook here lets the helpers and their
// tests stay free of it. An entrypoint turns it on with
// `import "../_shared/appEmail.ts"`.
export type EmailResult = { ok: boolean; reason?: string };

export type AppEmail = {
  to: string;
  subject: string;
  text: string;
  /** Short name for this kind of email, shown in the sending history. */
  label: string;
  replyTo?: string | null;
  /** Base64 file contents, as the feedback form produces them. */
  attachments?: Array<{ filename: string; content: string }>;
  /** Stops a retry of the same event from sending twice. */
  idempotencyKey?: string;
  /** Only for mail the recipient needs to finish something a person started (an invite). */
  essential?: boolean;
};

export type AppEmailSender = (email: AppEmail) => Promise<EmailResult>;

let sender: AppEmailSender | null = null;

export function setAppEmailSender(next: AppEmailSender | null): void {
  sender = next;
}

export function getAppEmailSender(): AppEmailSender | null {
  return sender;
}
