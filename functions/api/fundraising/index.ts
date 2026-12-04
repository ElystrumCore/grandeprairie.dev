import type { Env } from "../../lib/env";
import {
  ACTIVE_CAMPAIGN_SQL,
  campaignTextCompliant,
  isPublic,
  PUBLIC_PROFILE_SQL,
  serializePublicProfile,
  type CampaignRow,
  type FundraisingRow,
} from "../../lib/fundraising";

type ProfileJoinRow = FundraisingRow & { org_id: number; org_slug: string; org_name: string };

// GET /api/fundraising: public directory of organizations accepting donations.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const search = new URL(request.url).searchParams.get("q")?.trim().slice(0, 80);
  const values: unknown[] = [];
  let searchClause = "";
  if (search) {
    const pattern = `%${search}%`;
    searchClause = `AND (o.name LIKE ? OR f.purpose LIKE ? OR EXISTS (
      SELECT 1 FROM fundraising_campaigns c WHERE c.organization_id = o.id AND ${ACTIVE_CAMPAIGN_SQL} AND c.title LIKE ?))`;
    values.push(pattern, pattern, pattern);
  }

  const { results: rows } = await env.DB.prepare(
    `SELECT f.*, o.id AS org_id, o.slug AS org_slug, o.name AS org_name
       FROM org_fundraising f
       JOIN organizations o ON o.id = f.organization_id
      WHERE ${PUBLIC_PROFILE_SQL} ${searchClause}
      ORDER BY COALESCE((SELECT MAX(c.updated_at) FROM fundraising_campaigns c
                          WHERE c.organization_id = o.id AND ${ACTIVE_CAMPAIGN_SQL}), '') DESC,
               o.name ASC
      LIMIT 100`,
  ).bind(...values).all<ProfileJoinRow>();
  const profiles = rows.filter((row) => isPublic(row));
  if (profiles.length === 0) return Response.json([]);

  const ids = profiles.map((profile) => profile.org_id);
  const { results: campaigns } = await env.DB.prepare(
    `SELECT c.* FROM fundraising_campaigns c
      WHERE c.organization_id IN (${ids.map(() => "?").join(", ")}) AND ${ACTIVE_CAMPAIGN_SQL}
      ORDER BY c.created_at DESC, c.id DESC`,
  ).bind(...ids).all<CampaignRow>();

  return Response.json(profiles.map((profile) => serializePublicProfile(
    { id: profile.org_id, slug: profile.org_slug, name: profile.org_name },
    profile,
    campaigns
      .filter((campaign) => campaign.organization_id === profile.org_id && campaignTextCompliant(campaign, profile))
      .slice(0, 20),
  )));
};
