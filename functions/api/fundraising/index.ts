import type { Env } from "../../lib/env";
import {
  activeCampaignSql,
  campaignTextCompliant,
  isPublic,
  PUBLIC_PROFILE_SQL,
  serializePublicProfile,
  type CampaignRow,
  type FundraisingRow,
} from "../../lib/fundraising";

type ProfileJoinRow = FundraisingRow & { org_id: number; org_slug: string; org_name: string };

// Summary columns only: the directory never shows a campaign's story.
const CAMPAIGN_SUMMARY_COLUMNS = `c.id, c.organization_id, c.title, c.summary, '' AS story, c.goal_cents, c.raised_cents,
  c.donor_count, c.raised_updated_at, c.donation_url, c.starts_at, c.ends_at, c.status, c.cover_media, c.cover_line,
  c.created_at, c.updated_at`;

// GET /api/fundraising: public directory of organizations accepting donations.
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    return await directory(context.request, context.env);
  } catch (error) {
    // e.g. the code deployed before migration 015 created the tables: show an empty directory.
    console.error("fundraising directory unavailable", error);
    return Response.json([], { headers: { "Cache-Control": "no-store" } });
  }
};

async function directory(request: Request, env: Env): Promise<Response> {
  const search = new URL(request.url).searchParams.get("q")?.trim().slice(0, 80);
  const active = activeCampaignSql();
  const values: unknown[] = [];
  let searchClause = "";
  if (search) {
    const pattern = `%${search}%`;
    searchClause = `AND (o.name LIKE ? OR f.purpose LIKE ? OR EXISTS (
      SELECT 1 FROM fundraising_campaigns c WHERE c.organization_id = o.id AND ${active} AND c.title LIKE ?))`;
    values.push(pattern, pattern, pattern);
  }

  const { results: rows } = await env.DB.prepare(
    `SELECT f.*, o.id AS org_id, o.slug AS org_slug, o.name AS org_name
       FROM org_fundraising f
       JOIN organizations o ON o.id = f.organization_id
      WHERE ${PUBLIC_PROFILE_SQL} ${searchClause}
      ORDER BY COALESCE((SELECT MAX(c.updated_at) FROM fundraising_campaigns c
                          WHERE c.organization_id = o.id AND ${active}), '') DESC,
               o.name ASC
      LIMIT 100`,
  ).bind(...values).all<ProfileJoinRow>();
  const profiles = rows.filter((row) => isPublic(row));
  if (profiles.length === 0) return Response.json([]);

  const ids = profiles.map((profile) => profile.org_id);
  const { results: campaigns } = await env.DB.prepare(
    `SELECT ${CAMPAIGN_SUMMARY_COLUMNS} FROM fundraising_campaigns c
      WHERE c.organization_id IN (${ids.map(() => "?").join(", ")}) AND ${active}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 1000`,
  ).bind(...ids).all<CampaignRow>();

  return Response.json(profiles.map((profile) => serializePublicProfile(
    { id: profile.org_id, slug: profile.org_slug, name: profile.org_name },
    profile,
    campaigns
      .filter((campaign) => campaign.organization_id === profile.org_id && campaignTextCompliant(campaign, profile))
      .slice(0, 20),
  )));
}
