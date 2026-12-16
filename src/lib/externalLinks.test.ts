import { describe, it, expect } from "vitest";
import { externalUrlForClick } from "./externalLinks";

// Minimal stand-ins for a click on an <a> (the tests run without a DOM).
function click(attrs: Record<string, string> | null, init: Partial<MouseEvent> = {}): MouseEvent {
  const anchor = attrs ? { getAttribute: (name: string) => attrs[name] ?? null } : null;
  const target = { closest: () => anchor };
  return { button: 0, defaultPrevented: false, target, ...init } as unknown as MouseEvent;
}

describe("externalUrlForClick (recall 'Read details' links did nothing in the iPhone app)", () => {
  const origin = "https://peace-of-mine.lovable.app";

  it("returns the URL for a new-window link to an outside page", () => {
    const e = click({ href: "https://www.fda.gov/safety/recalls", target: "_blank" });
    expect(externalUrlForClick(e, origin)).toBe("https://www.fda.gov/safety/recalls");
  });

  it("ignores ordinary in-app links", () => {
    expect(externalUrlForClick(click({ href: "/alerts" }), origin)).toBeNull();
  });

  it("ignores clicks that aren't on a link", () => {
    expect(externalUrlForClick(click(null), origin)).toBeNull();
  });

  it("ignores mailto and tel links", () => {
    expect(
      externalUrlForClick(click({ href: "mailto:a@b.com", target: "_blank" }), origin),
    ).toBeNull();
  });

  it("ignores clicks something else already handled", () => {
    const e = click(
      { href: "https://www.cpsc.gov", target: "_blank" },
      { defaultPrevented: true } as Partial<MouseEvent>,
    );
    expect(externalUrlForClick(e, origin)).toBeNull();
  });
});
