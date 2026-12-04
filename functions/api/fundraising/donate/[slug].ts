import type { Env } from "../../../lib/env";
import { campaignTextCompliant, isPublic, loadCampaign, loadFundraisingRow, loadOrgBySlug } from "../../../lib/fundraising";

// GET /api/fundraising/donate/:slug[?campaign=<id>|?type=monthly]
// Counts an anonymous click and redirects to the organization's own donation page.
// The destination always comes from the database, never from the query string.
export const onRequestGet: PagesFunction<Env> = async ({ params, request, env, waitUntil }) => {
  const org = await loadOrgBySlug(env, String(params.slug));
  if (!org) return new Response("Not found", { status: 404 });
  const row = await loadFundraisingRow(env, org.id);
  if (!isPublic(row)) return new Response("Not found", { status: 404 });

  const url = new URL(request.url);
  const monthly = url.searchParams.get("type") === "monthly";
  let destination = row.donation_url!;
  let campaignId = 0;

  if (monthly) {
    if (!row.monthly_donation_url) return new Response("Not found", { status: 404 });
    destination = row.monthly_donation_url;
  } else {
    const requested = Number(url.searchParams.get("campaign"));
    if (Number.isInteger(requested) && requested > 0) {
      const campaign = await loadCampaign(env, requested);
      const today = new Date().toISOString().slice(0, 10);
      if (
        campaign
        && campaign.organization_id === org.id
        && campaign.status === "published"
        && (!campaign.ends_at || campaign.ends_at >= today)
        && campaignTextCompliant(campaign, row)
      ) {
        campaignId = campaign.id;
        if (campaign.donation_url) destination = campaign.donation_url;
      }
    }
  }

  waitUntil(
    env.DB.prepare(
      `INSERT INTO fundraising_clicks (organization_id, campaign_id, kind, day, clicks)
       VALUES (?, ?, ?, date('now'), 1)
       ON CONFLICT (organization_id, campaign_id, kind, day) DO UPDATE SET clicks = clicks + 1`,
    ).bind(org.id, campaignId, monthly ? "monthly" : "one_time").run().catch(() => undefined),
  );

  return new Response(null, {
    status: 302,
    headers: { Location: destination, "Cache-Control": "no-store" },
  });
};
