import type { Env } from "../../../../lib/env";
import {
  badRequest,
  canManageOrg,
  isPublic,
  isReceiptEligible,
  loadCampaign,
  loadCampaignDetail,
  loadFundraisingRow,
  loadOrgBySlug,
  parseCampaignInput,
  readJsonObject,
  ValidationError,
  viewerProfileId,
} from "../../../../lib/fundraising";

// POST /api/organizations/:slug/fundraising/campaigns (org managers)
export const onRequestPost: PagesFunction<Env> = async ({ params, env, data, request }) => {
  const profileId = viewerProfileId(data);
  if (profileId === null) return new Response("Unauthorized", { status: 401 });
  const org = await loadOrgBySlug(env, String(params.slug));
  if (!org) return new Response("Not found", { status: 404 });
  if (!(await canManageOrg(env, profileId, org.id))) return new Response("Forbidden", { status: 403 });

  try {
    const row = await loadFundraisingRow(env, org.id);
    const body = await readJsonObject(request);
    if (!("title" in body)) throw new ValidationError("Title is required");
    const input = parseCampaignInput(body, {
      receiptEligible: isReceiptEligible(row),
      allowedStatuses: ["draft", "published"],
      profileId,
    });
    const status = input.status ?? "draft";
    if (status === "published" && !isPublic(row)) {
      throw new ValidationError("Finish the organization's fundraising setup before publishing a campaign");
    }
    if (input.starts_at && input.ends_at && input.ends_at < input.starts_at) {
      throw new ValidationError("End date must be on or after the start date");
    }

    const created = await env.DB.prepare(
      `INSERT INTO fundraising_campaigns
         (organization_id, title, summary, story, goal_cents, donation_url, starts_at, ends_at, status,
          cover_media, cover_line, media_consent_by, media_consent_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING id`,
    ).bind(
      org.id,
      input.title!,
      input.summary ?? "",
      input.story ?? "",
      input.goal_cents ?? null,
      input.donation_url ?? null,
      input.starts_at ?? null,
      input.ends_at ?? null,
      status,
      input.cover_media ?? null,
      input.cover_line ?? null,
      input.media_consent_by ?? null,
      input.media_consent_at ?? null,
      profileId,
    ).first<{ id: number }>();
    if (!created) return Response.json({ error: "Could not create campaign" }, { status: 500 });

    const campaign = (await loadCampaign(env, created.id))!;
    return Response.json(await loadCampaignDetail(env, campaign, org, row), { status: 201 });
  } catch (error) {
    return badRequest(error);
  }
};
