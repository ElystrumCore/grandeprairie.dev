import type { Env } from "../../../lib/env";
import {
  badRequest,
  campaignTextCompliant,
  isPublic,
  isReceiptEligible,
  loadCampaign,
  loadCampaignDetail,
  managerRole,
  parseCampaignInput,
  readJsonObject,
  ValidationError,
  viewerProfileId,
  type CampaignRow,
  type FundraisingRow,
  type OrgRow,
} from "../../../lib/fundraising";

function campaignId(raw: unknown): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Campaign, its org and the org's fundraising row in one batched round trip. */
async function loadCampaignContext(env: Env, id: number) {
  const [campaignResult, rowResult] = await env.DB.batch([
    env.DB.prepare(
      `SELECT c.*, o.slug AS org_slug, o.name AS org_name
         FROM fundraising_campaigns c
         JOIN organizations o ON o.id = c.organization_id
        WHERE c.id = ?`,
    ).bind(id),
    env.DB.prepare(
      `SELECT f.* FROM org_fundraising f
        WHERE f.organization_id = (SELECT organization_id FROM fundraising_campaigns WHERE id = ?)`,
    ).bind(id),
  ]);
  const joined = (campaignResult?.results?.[0] ?? null) as (CampaignRow & { org_slug: string; org_name: string }) | null;
  if (!joined) return null;
  const org: OrgRow = { id: joined.organization_id, slug: joined.org_slug, name: joined.org_name };
  const row = (rowResult?.results?.[0] ?? null) as FundraisingRow | null;
  return { campaign: joined as CampaignRow, org, row };
}

// GET /api/fundraising/campaigns/:id
export const onRequestGet: PagesFunction<Env> = async ({ params, env, data }) => {
  const id = campaignId(params.id);
  const context = id ? await loadCampaignContext(env, id) : null;
  if (!context) return new Response("Not found", { status: 404 });
  const { campaign, org, row } = context;

  const publiclyVisible = campaign.status !== "draft" && isPublic(row) && campaignTextCompliant(campaign, row);
  if (!publiclyVisible && !(await managerRole(env, viewerProfileId(data), org.id))) {
    return new Response("Not found", { status: 404 });
  }
  return Response.json(await loadCampaignDetail(env, campaign, org, row));
};

// PATCH /api/fundraising/campaigns/:id (org managers)
export const onRequestPatch: PagesFunction<Env> = async ({ params, env, data, request }) => {
  const profileId = viewerProfileId(data);
  if (profileId === null) return new Response("Unauthorized", { status: 401 });
  const id = campaignId(params.id);
  const context = id ? await loadCampaignContext(env, id) : null;
  if (!context) return new Response("Not found", { status: 404 });
  const { campaign, org, row } = context;
  if (!(await managerRole(env, profileId, org.id))) return new Response("Forbidden", { status: 403 });

  try {
    const input = parseCampaignInput(await readJsonObject(request), {
      receiptEligible: isReceiptEligible(row),
      allowedStatuses: ["draft", "published", "closed"],
      profileId,
    });
    if (input.status === "published" && campaign.status !== "published" && !isPublic(row)) {
      throw new ValidationError("Finish the organization's fundraising setup before publishing a campaign");
    }
    const startsAt = input.starts_at !== undefined ? input.starts_at : campaign.starts_at;
    const endsAt = input.ends_at !== undefined ? input.ends_at : campaign.ends_at;
    if (startsAt && endsAt && endsAt < startsAt) throw new ValidationError("End date must be on or after the start date");

    const updates: string[] = [];
    const values: unknown[] = [];
    for (const [key, value] of Object.entries(input)) {
      updates.push(`${key} = ?`);
      values.push(value);
    }
    if (updates.length === 0) throw new ValidationError("No valid fields to update");
    await env.DB.prepare(
      `UPDATE fundraising_campaigns SET ${updates.join(", ")}, updated_at = datetime('now') WHERE id = ?`,
    ).bind(...values, campaign.id).run();

    const updated = (await loadCampaign(env, campaign.id))!;
    return Response.json(await loadCampaignDetail(env, updated, org, row));
  } catch (error) {
    return badRequest(error);
  }
};
