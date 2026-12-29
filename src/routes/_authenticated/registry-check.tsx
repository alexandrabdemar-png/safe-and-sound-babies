import { createFileRoute, redirect } from "@tanstack/react-router";

// The old registry page duplicated the Registry & Hand-Me-Down Check and was
// linked from nowhere. Old links and bookmarks land on the live tool.
export const Route = createFileRoute("/_authenticated/registry-check")({
  ssr: false,
  beforeLoad: () => {
    throw redirect({ to: "/recall-search", replace: true });
  },
});
