import type { Env } from "../../../lib/env";
import {
  campaignTextCompliant,
  isCampaignActive,
  isPublic,
  loadCampaign,
  type FundraisingRow,
} from "../../../lib/fundraising";

// GET /api/fundraising/donate/:slug[?campaign=<id>|?type=monthly]
// Counts an anonymous click and redirects to the organization's own donation page.
// The destination always comes from the database, never from the query string.
// If both type=monthly and campaign are given, monthly wins.
export const onRequestGet: PagesFunction<Env> = async ({ params, request, env, waitUntil }) => {
  const url = new URL(request.url);
  const monthly = url.searchParams.get("type") === "monthly";
  const requested = Number(url.searchParams.get("campaign"));
  const wantsCampaign = !monthly && Number.isInteger(requested) && requested > 0;

  const [row, campaign] = await Promise.all([
    env.DB.prepare(
      `SELECT f.* FROM org_fundraising f JOIN organizations o ON o.id = f.organization_id WHERE o.slug = ?`,
    ).bind(String(params.slug)).first<FundraisingRow>(),
    wantsCampaign ? loadCampaign(env, requested) : Promise.resolve(null),
  ]);
  if (!isPublic(row)) return new Response("Not found", { status: 404 });

  let destination = row.donation_url!;
  let campaignId = 0;
  if (monthly) {
    if (!row.monthly_donation_url) return new Response("Not found", { status: 404 });
    destination = row.monthly_donation_url;
  } else if (
    campaign
    && campaign.organization_id === row.organization_id
    && isCampaignActive(campaign)
    && campaignTextCompliant(campaign, row)
  ) {
    campaignId = campaign.id;
    if (campaign.donation_url) destination = campaign.donation_url;
  }

  waitUntil(
    env.DB.prepare(
      `INSERT INTO fundraising_clicks (organization_id, campaign_id, kind, day, clicks)
       VALUES (?, ?, ?, date('now'), 1)
       ON CONFLICT (organization_id, campaign_id, kind, day) DO UPDATE SET clicks = clicks + 1`,
    ).bind(row.organization_id, campaignId, monthly ? "monthly" : "one_time").run()
      .catch((error) => console.error("fundraising click not recorded", error)),
  );

  return new Response(null, {
    status: 302,
    headers: { Location: destination, "Cache-Control": "no-store", "Referrer-Policy": "origin" },
  });
};
