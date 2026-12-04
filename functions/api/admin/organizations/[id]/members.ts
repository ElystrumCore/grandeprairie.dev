import type { Env } from "../../../../lib/env";
import { isAdminInDb } from "../../../../lib/auth";
import { recordSignal, upsertRelationship } from "../../../../lib/intelligence";

export const onRequestPost: PagesFunction<Env> = async ({ params, env, request, data }) => {
  const user = (data as { user?: { profileId: number } }).user;
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!(await isAdminInDb(env.DB, user.profileId))) return new Response("Forbidden", { status: 403 });

  const body = await request.json<{ profile_id: number; title?: string }>();
  if (!body.profile_id) return Response.json({ error: "profile_id required" }, { status: 400 });

  await env.DB.prepare(
    "INSERT OR IGNORE INTO organization_members (organization_id, profile_id, title) VALUES (?, ?, ?)"
  ).bind(params.id, body.profile_id, body.title ?? null).run();

  await upsertRelationship(env, {
    sourceType: "profile",
    sourceId: body.profile_id,
    targetType: "organization",
    targetId: String(params.id),
    relationshipType: "member",
    status: "active",
    provenance: "organization_members",
    metadata: { title: body.title ?? null },
  });
  await recordSignal(env, {
    actorProfileId: user.profileId,
    signalType: "organization_member_added",
    targetType: "organization",
    targetId: String(params.id),
    topic: "organizations",
    source: "admin",
    outcome: "added",
    metadata: { profile_id: body.profile_id },
  });

  return Response.json({ success: true }, { status: 201 });
};

// DELETE /api/admin/organizations/:id/members  body: { profile_id }
// Org membership grants fundraising management (including where donate buttons point), so admins
// need a way to revoke it.
export const onRequestDelete: PagesFunction<Env> = async ({ params, env, request, data }) => {
  const user = (data as { user?: { profileId: number } }).user;
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!(await isAdminInDb(env.DB, user.profileId))) return new Response("Forbidden", { status: 403 });

  let body: { profile_id?: unknown };
  try {
    body = await request.json<{ profile_id?: unknown }>();
  } catch {
    return Response.json({ error: "profile_id required" }, { status: 400 });
  }
  const profileId = Number(body.profile_id);
  if (!Number.isInteger(profileId) || profileId <= 0) return Response.json({ error: "profile_id required" }, { status: 400 });

  const organizationId = Number(params.id);
  if (!Number.isInteger(organizationId) || organizationId <= 0) return new Response("Not found", { status: 404 });
  const result = await env.DB.prepare(
    "DELETE FROM organization_members WHERE organization_id = ? AND profile_id = ?",
  ).bind(organizationId, profileId).run();
  if (!result.meta.changes) return new Response("Not found", { status: 404 });

  await upsertRelationship(env, {
    sourceType: "profile",
    sourceId: profileId,
    targetType: "organization",
    targetId: String(organizationId),
    relationshipType: "member",
    status: "inactive",
    provenance: "organization_members",
    metadata: {},
  });
  await recordSignal(env, {
    actorProfileId: user.profileId,
    signalType: "organization_member_removed",
    targetType: "organization",
    targetId: String(organizationId),
    topic: "organizations",
    source: "admin",
    outcome: "removed",
    metadata: { profile_id: profileId },
  });

  return Response.json({ success: true });
};
