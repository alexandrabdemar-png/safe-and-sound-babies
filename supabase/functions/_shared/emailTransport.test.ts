import { afterEach, describe, expect, it, vi } from "vitest";
import { setAppEmailSender } from "./emailTransport";
import { sendFallbackEmail } from "./notify";
import { sendFeedbackEmail } from "./feedback";
import { sendInviteEmail } from "./caregiverInvite";

afterEach(() => setAppEmailSender(null));

describe("app email service hand-over", () => {
  it("sends alerts through the app email service, not the old direct call", async () => {
    const send = vi.fn().mockResolvedValue({ ok: true });
    const fetchImpl = vi.fn();
    setAppEmailSender(send);
    const r = await sendFallbackEmail(fetchImpl as unknown as typeof fetch, undefined, "x@y.z", "parent@example.com", "Recall", "Body");
    expect(r).toEqual({ ok: true });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith({ to: "parent@example.com", subject: "Recall", text: "Body", label: "safety-alert" });
  });

  it("marks a caregiver invite as essential so an unsubscribe cannot block it", async () => {
    const send = vi.fn().mockResolvedValue({ ok: true });
    setAppEmailSender(send);
    await sendInviteEmail(fetch, undefined, "x@y.z", "nana@example.com", "https://app.test", "tok", ["Mia"], "viewer");
    expect(send.mock.calls[0]?.[0]).toMatchObject({ to: "nana@example.com", label: "caregiver-invite", essential: true });
  });

  it("passes feedback screenshots and the reply address along", async () => {
    const send = vi.fn().mockResolvedValue({ ok: false, reason: "recipient_suppressed" });
    setAppEmailSender(send);
    const r = await sendFeedbackEmail(fetch, undefined, {
      from: "x@y.z",
      to: "peaceofminebaby@gmail.com",
      replyTo: "parent@example.com",
      subject: "Idea",
      text: "Hello",
      attachments: [{ filename: "screenshot-1.png", content: "AAAA" }],
      idempotencyKey: "feedback-support-1",
    });
    expect(r).toEqual({ ok: false, reason: "recipient_suppressed" });
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      label: "feedback",
      replyTo: "parent@example.com",
      attachments: [{ filename: "screenshot-1.png", content: "AAAA" }],
      idempotencyKey: "feedback-support-1",
    });
  });
});
