import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@tanstack/react-router", () => ({ useRouterState: () => null }));
vi.mock("@/assets/logo-hands.webp", () => ({ default: "logo.webp" }));

import { LaunchSplash } from "./LaunchSplash";

describe("LaunchSplash", () => {
  it("regression: the server-sent page includes the cover, so the app never opens on the website", () => {
    expect(renderToStaticMarkup(<LaunchSplash />)).toContain('class="launch-splash"');
  });
});
