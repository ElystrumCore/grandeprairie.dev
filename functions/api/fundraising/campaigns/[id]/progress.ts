import type { Env } from "../../../../lib/env";
import {
  badRequest,
  canManageOrg,
  checkComplianceText,
  isReceiptEligible,
  LIMITS,
  loadCampaign,
  loadCampaignDetail,
  loadFundraisingRow,
  loadOrgById,
  optionalInt,
  optionalText,
  readJsonObject,
  ValidationError,
  viewerProfileId,
} from "../../../../lib/fundraising";

// POST /api/fundraising/campaigns/:id/progress: org-reported total (self-reported, appended to history).
export const onRequestPost: PagesFunction<Env> = async ({ params, env, data, request }) => {
  const profileId = viewerProfileId(data);
  if (profileId === null) return new Response("Unauthorized", { status: 401 });
  const id = Number(params.id);
  const campaign = Number.isInteger(id) && id > 0 ? await loadCampaign(env, id) : null;
  if (!campaign) return new Response("Not found", { status: 404 });
  const org = await loadOrgById(env, campaign.organization_id);
  if (!org) return new Response("Not found", { status: 404 });
  if (!(await canManageOrg(env, profileId, org.id))) return new Response("Forbidden", { status: 403 });

  try {
    const body = await readJsonObject(request);
    const row = await loadFundraisingRow(env, org.id);
    const raised = optionalInt(body, "raised_cents", 0, LIMITS.raisedMax, "Amount raised");
    if (raised === undefined || raised === null) throw new ValidationError("Amount raised is required, in cents");
    // Omitted donor_count keeps the campaign's current count; null clears it.
    const donorCountInput = optionalInt(body, "donor_count", 0, LIMITS.donorCountMax, "Donor count");
    const donorCount = donorCountInput === undefined ? campaign.donor_count : donorCountInput;
    const note = optionalText(body, "note", LIMITS.note, "Note") ?? null;
    checkComplianceText("Note", note, isReceiptEligible(row));

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO fundraising_progress_updates (campaign_id, raised_cents, donor_count, note, created_by)
         VALUES (?, ?, ?, ?, ?)`,
      ).bind(campaign.id, raised, donorCount, note, profileId),
      env.DB.prepare(
        `UPDATE fundraising_campaigns
            SET raised_cents = ?, donor_count = ?, raised_updated_at = datetime('now'), updated_at = datetime('now')
          WHERE id = ?`,
      ).bind(raised, donorCount, campaign.id),
    ]);

    const updated = (await loadCampaign(env, campaign.id))!;
    return Response.json(await loadCampaignDetail(env, updated, org, row), { status: 201 });
  } catch (error) {
    return badRequest(error);
  }
};
