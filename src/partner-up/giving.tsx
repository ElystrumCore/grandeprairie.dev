import type { FundraisingProfile } from "../fundraising/types";
import { request } from "../fundraising/api";

async function loadGiving(container: HTMLElement, slug: string) {
  try {
    const { fundraising } = await request<{fundraising?: FundraisingProfile | null}>(
      "/api/organizations/" + encodeURIComponent(slug)
    );
    if (!fundraising || fundraising.organization_slug !== slug || !fundraising.disclosure?.trim()) return;
    const [{ createRoot }, { GivingPanel }] = await Promise.all([
      import("react-dom/client"), import("../fundraising/Public")
    ]);
    createRoot(container).render(<GivingPanel profile={fundraising} impactTarget={document.getElementById("giving-impact")} />);
  } catch (error) {
    // The contact options in the HTML remain available if the API is offline.
    if (import.meta.env.DEV) console.warn("Partner Up giving profile unavailable.", error);
  }
}

const container = document.getElementById("partner-up-giving");
if (container?.dataset.organization) void loadGiving(container, container.dataset.organization);
