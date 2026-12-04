import type { Env } from "../../../lib/env";
import {
  badRequest,
  managerRole,
  checkComplianceText,
  isReceiptEligible,
  LIMITS,
  loadFundraisingRow,
  loadManageView,
  loadOrgBySlug,
  optionalText,
  parseDonationUrl,
  parseEmail,
  parseMediaAsset,
  parseScenes,
  parseSuggestedAmounts,
  parseSupporters,
  readJsonObject,
  requireMediaConsent,
  requireSupportersConsent,
  sqliteNow,
  ValidationError,
  viewerProfileId,
} from "../../../lib/fundraising";

// GET /api/organizations/:slug/fundraising: manager view (works before an admin enables it).
export const onRequestGet: PagesFunction<Env> = async ({ params, env, data }) => {
  const profileId = viewerProfileId(data);
  if (profileId === null) return new Response("Unauthorized", { status: 401 });
  const org = await loadOrgBySlug(env, String(params.slug));
  if (!org) return new Response("Not found", { status: 404 });
  const role = await managerRole(env, profileId, org.id);
  if (!role) return new Response("Forbidden", { status: 403 });
  return Response.json(await loadManageView(env, org, role === "admin"));
};

// PUT /api/organizations/:slug/fundraising: org managers edit the public-facing profile.
export const onRequestPut: PagesFunction<Env> = async ({ params, env, data, request }) => {
  const profileId = viewerProfileId(data);
  if (profileId === null) return new Response("Unauthorized", { status: 401 });
  const org = await loadOrgBySlug(env, String(params.slug));
  if (!org) return new Response("Not found", { status: 404 });
  const role = await managerRole(env, profileId, org.id);
  if (!role) return new Response("Forbidden", { status: 403 });

  try {
    const body = await readJsonObject(request);
    const receiptEligible = isReceiptEligible(await loadFundraisingRow(env, org.id));
    const fields: Record<string, unknown> = {};

    const donationUrl = parseDonationUrl(optionalText(body, "donation_url", LIMITS.url, "Donation URL"), "Donation URL");
    if (donationUrl !== undefined) fields.donation_url = donationUrl;
    const monthlyUrl = parseDonationUrl(optionalText(body, "monthly_donation_url", LIMITS.url, "Monthly donation URL"), "Monthly donation URL");
    if (monthlyUrl !== undefined) fields.monthly_donation_url = monthlyUrl;
    const purpose = optionalText(body, "purpose", LIMITS.purpose, "Purpose");
    checkComplianceText("Purpose", purpose, receiptEligible);
    if (purpose !== undefined) fields.purpose = purpose;
    const costContext = optionalText(body, "cost_context", LIMITS.costContext, "Cost context");
    checkComplianceText("Cost context", costContext, receiptEligible);
    if (costContext !== undefined) fields.cost_context = costContext;
    const email = parseEmail(optionalText(body, "contact_email", 254, "Contact email"));
    if (email !== undefined) fields.contact_email = email;
    if ("suggested_amounts" in body) {
      const amounts = parseSuggestedAmounts(body.suggested_amounts);
      amounts.forEach((amount, index) => checkComplianceText(`Suggested amount ${index + 1}`, amount.label, receiptEligible));
      fields.suggested_amounts = JSON.stringify(amounts);
    }
    let mediaSet = false;
    if ("hero_media" in body) {
      const hero = parseMediaAsset(body.hero_media, "Hero media", receiptEligible);
      fields.hero_media = hero ? JSON.stringify(hero) : null;
      mediaSet ||= hero !== null;
    }
    if ("scenes" in body) {
      const scenes = parseScenes(body.scenes, receiptEligible);
      fields.scenes = JSON.stringify(scenes);
      mediaSet ||= scenes.length > 0;
    }
    if (mediaSet) {
      requireMediaConsent(body);
      fields.media_consent_by = profileId;
      fields.media_consent_at = sqliteNow();
    }
    if ("supporters" in body) {
      const supporters = parseSupporters(body.supporters, receiptEligible);
      fields.supporters = JSON.stringify(supporters);
      if (supporters.length > 0) {
        requireSupportersConsent(body);
        fields.supporters_consent_by = profileId;
        fields.supporters_consent_at = sqliteNow();
      }
    }
    if (Object.keys(fields).length === 0) throw new ValidationError("No valid fields to update");

    const columns = Object.keys(fields);
    await env.DB.prepare(
      `INSERT INTO org_fundraising (organization_id, ${columns.join(", ")}, updated_by)
       VALUES (?, ${columns.map(() => "?").join(", ")}, ?)
       ON CONFLICT (organization_id) DO UPDATE SET
         ${columns.map((column) => `${column} = excluded.${column}`).join(", ")},
         updated_by = excluded.updated_by,
         updated_at = datetime('now')`,
    ).bind(org.id, ...Object.values(fields), profileId).run();

    return Response.json(await loadManageView(env, org, role === "admin"));
  } catch (error) {
    return badRequest(error);
  }
};
