import type { Env } from "../../../lib/env";
import {
  badRequest,
  campaignTextCompliant,
  canManageOrg,
  isPublic,
  isReceiptEligible,
  loadCampaign,
  loadCampaignDetail,
  loadFundraisingRow,
  loadOrgById,
  parseCampaignInput,
  readJsonObject,
  ValidationError,
  viewerProfileId,
} from "../../../lib/fundraising";

function campaignId(raw: unknown): number | null {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// GET /api/fundraising/campaigns/:id
export const onRequestGet: PagesFunction<Env> = async ({ params, env, data }) => {
  const id = campaignId(params.id);
  const campaign = id ? await loadCampaign(env, id) : null;
  if (!campaign) return new Response("Not found", { status: 404 });
  const org = await loadOrgById(env, campaign.organization_id);
  if (!org) return new Response("Not found", { status: 404 });
  const row = await loadFundraisingRow(env, org.id);

  const publiclyVisible = campaign.status !== "draft" && isPublic(row) && campaignTextCompliant(campaign, row);
  if (!publiclyVisible && !(await canManageOrg(env, viewerProfileId(data), org.id))) {
    return new Response("Not found", { status: 404 });
  }
  return Response.json(await loadCampaignDetail(env, campaign, org, row));
};

// PATCH /api/fundraising/campaigns/:id (org managers)
export const onRequestPatch: PagesFunction<Env> = async ({ params, env, data, request }) => {
  const profileId = viewerProfileId(data);
  if (profileId === null) return new Response("Unauthorized", { status: 401 });
  const id = campaignId(params.id);
  const campaign = id ? await loadCampaign(env, id) : null;
  if (!campaign) return new Response("Not found", { status: 404 });
  const org = await loadOrgById(env, campaign.organization_id);
  if (!org) return new Response("Not found", { status: 404 });
  if (!(await canManageOrg(env, profileId, org.id))) return new Response("Forbidden", { status: 403 });

  try {
    const row = await loadFundraisingRow(env, org.id);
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
