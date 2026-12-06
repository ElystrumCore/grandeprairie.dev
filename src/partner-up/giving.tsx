import type { FundraisingProfile } from "../fundraising/types";
import { request } from "../fundraising/api";

async function loadGiving(container: HTMLElement, slug: string) {
  try {
    // The public directory answers 200 (an empty list when nothing is enabled), so visitors
    // don't see a 404 in the console while the foundation's giving profile is not set up.
    const directory = await request<FundraisingProfile[]>("/api/fundraising");
    const fundraising = Array.isArray(directory) ? directory.find(profile => profile.organization_slug === slug) : undefined;
    if (!fundraising || fundraising.organization_slug !== slug || !fundraising.disclosure?.trim()) return;
    // React loads only when a giving profile exists, so the static page stays light.
    const [{ createElement }, { createRoot }, { GivingPanel }] = await Promise.all([
      import("react"), import("react-dom/client"), import("../fundraising/Public")
    ]);
    createRoot(container).render(createElement(GivingPanel, { profile: fundraising }));
  } catch (error) {
    // The contact options in the HTML remain available if the API is offline.
    if (import.meta.env.DEV) console.warn("Partner Up giving profile unavailable.", error);
  }
}

const container = document.getElementById("partner-up-giving");
if (container?.dataset.organization) void loadGiving(container, container.dataset.organization);
