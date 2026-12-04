import type { Env } from "../../../../lib/env";
import { isAdminInDb } from "../../../../lib/auth";
import {
  badRequest,
  CRA_BN_PATTERN,
  loadFundraisingRow,
  loadManageView,
  loadOrgById,
  normalizeBusinessNumber,
  readJsonObject,
  ValidationError,
  viewerProfileId,
  type CharityStatus,
} from "../../../../lib/fundraising";

const CHARITY_STATUSES = new Set<CharityStatus>(["registered_charity", "nonprofit", "unknown"]);

function optionalBoolean(body: Record<string, unknown>, key: string): boolean | undefined {
  if (!(key in body)) return undefined;
  if (typeof body[key] !== "boolean") throw new ValidationError(`${key} must be true or false`);
  return body[key] as boolean;
}

// PATCH /api/admin/organizations/:id/fundraising: site admins only.
export const onRequestPatch: PagesFunction<Env> = async ({ params, env, data, request }) => {
  const profileId = viewerProfileId(data);
  if (profileId === null) return new Response("Unauthorized", { status: 401 });
  if (!(await isAdminInDb(env.DB, profileId))) return new Response("Forbidden", { status: 403 });
  const id = Number(params.id);
  const org = Number.isInteger(id) && id > 0 ? await loadOrgById(env, id) : null;
  if (!org) return new Response("Not found", { status: 404 });

  try {
    const body = await readJsonObject(request);
    const current = await loadFundraisingRow(env, org.id);

    const enabled = optionalBoolean(body, "enabled");
    const abCfa = optionalBoolean(body, "ab_cfa_registered");
    const verified = optionalBoolean(body, "charity_verified");

    let status: CharityStatus = current?.charity_status ?? "unknown";
    if ("charity_status" in body) {
      if (typeof body.charity_status !== "string" || !CHARITY_STATUSES.has(body.charity_status as CharityStatus)) {
        throw new ValidationError("charity_status must be registered_charity, nonprofit or unknown");
      }
      status = body.charity_status as CharityStatus;
    }

    let businessNumber = current?.cra_business_number ?? null;
    if ("cra_business_number" in body) {
      const raw = body.cra_business_number;
      if (raw === null || raw === "") businessNumber = null;
      else if (typeof raw === "string") businessNumber = normalizeBusinessNumber(raw);
      else throw new ValidationError("cra_business_number must be text");
    }
    if (status !== "registered_charity") {
      if ("cra_business_number" in body && businessNumber) {
        throw new ValidationError("A CRA registration number only applies when charity_status is registered_charity");
      }
      businessNumber = null;
    }
    if (businessNumber && !CRA_BN_PATTERN.test(businessNumber)) {
      throw new ValidationError("CRA registration number must look like 123456789RR0001");
    }

    let verifiedAt = current?.charity_verified_at ?? null;
    let verifiedBy: number | null = verifiedAt ? profileId : null;
    const identityChanged = status !== (current?.charity_status ?? "unknown")
      || businessNumber !== (current?.cra_business_number ?? null);
    if (identityChanged) verifiedAt = null;
    if (verified === false) verifiedAt = null;
    if (verified === true) {
      if (status !== "registered_charity" || !businessNumber) {
        throw new ValidationError("Only a registered charity with a CRA registration number can be verified");
      }
      verifiedAt = new Date().toISOString().replace("T", " ").slice(0, 19);
      verifiedBy = profileId;
    }
    if (!verifiedAt) verifiedBy = null;

    await env.DB.prepare(
      `INSERT INTO org_fundraising
         (organization_id, enabled, charity_status, cra_business_number, charity_verified_at,
          charity_verified_by, ab_cfa_registered, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (organization_id) DO UPDATE SET
         enabled = excluded.enabled,
         charity_status = excluded.charity_status,
         cra_business_number = excluded.cra_business_number,
         charity_verified_at = excluded.charity_verified_at,
         charity_verified_by = CASE WHEN excluded.charity_verified_at IS NULL THEN NULL
                                    WHEN excluded.charity_verified_at = org_fundraising.charity_verified_at
                                      THEN org_fundraising.charity_verified_by
                                    ELSE excluded.charity_verified_by END,
         ab_cfa_registered = excluded.ab_cfa_registered,
         updated_by = excluded.updated_by,
         updated_at = datetime('now')`,
    ).bind(
      org.id,
      (enabled ?? Boolean(current?.enabled)) ? 1 : 0,
      status,
      businessNumber,
      verifiedAt,
      verifiedBy,
      (abCfa ?? Boolean(current?.ab_cfa_registered)) ? 1 : 0,
      profileId,
    ).run();

    return Response.json(await loadManageView(env, org, true));
  } catch (error) {
    return badRequest(error);
  }
};
