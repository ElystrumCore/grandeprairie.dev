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

function isMissingTable(error: unknown): boolean {
  return /no such table/i.test(String((error as { message?: unknown })?.message ?? error));
}

// GET /api/fundraising: public directory of organizations accepting donations.
export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    return await directory(context.request, context.env);
  } catch (error) {
    // Only the "deployed before migration 015 ran" case degrades to an empty directory.
    if (!isMissingTable(error)) throw error;
    console.error("fundraising directory unavailable: tables missing", error);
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
  // Full rows: the story is needed for the stale-wording check even though it isn't returned.
  // Capped per org so one busy org can't push the others' campaigns out.
  const { results: campaigns } = await env.DB.prepare(
    `SELECT * FROM (
       SELECT c.*, ROW_NUMBER() OVER (PARTITION BY c.organization_id ORDER BY c.created_at DESC, c.id DESC) AS rn
         FROM fundraising_campaigns c
        WHERE c.organization_id IN (${ids.map(() => "?").join(", ")}) AND ${active}
     ) WHERE rn <= 50
     ORDER BY created_at DESC, id DESC`,
  ).bind(...ids).all<CampaignRow>();

  return Response.json(profiles.map((profile) => serializePublicProfile(
    { id: profile.org_id, slug: profile.org_slug, name: profile.org_name },
    profile,
    campaigns
      .filter((campaign) => campaign.organization_id === profile.org_id && campaignTextCompliant(campaign, profile))
      .slice(0, 20),
  )));
}
