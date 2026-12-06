import type { Env } from "../../../lib/env";
import { isAdminInDb } from "../../../lib/auth";
import { notifySlack } from "../../../lib/slack";
import { logActivity } from "../../../lib/activity";
import { recordSignal, upsertRelationship } from "../../../lib/intelligence";

// POST: express interest (authenticated)
export const onRequestPost: PagesFunction<Env> = async ({ params, env, request, data }) => {
  const user = (data as { user?: { profileId: number } }).user;
  if (!user) return new Response("Unauthorized", { status: 401 });

  const requestId = Number(params.id);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) {
    return Response.json({ error: "Invalid business request id." }, { status: 400 });
  }
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return Response.json({ error: "Send an application/json body." }, { status: 400 });
  }
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Expected an offer object." }, { status: 400 });
  }
  const note = "note" in body ? body.note : undefined;
  if (note !== undefined && (typeof note !== "string" || note.length > 1500)) {
    return Response.json({ error: "The note must be text of at most 1500 characters." }, { status: 400 });
  }

  // D1 batches execute as a single transaction. The request state we report
  // and the write share one snapshot, including when two tabs submit at once.
  const [lookup, write] = await env.DB.batch<{ business_name: string; category: string; status: string }>([
    env.DB.prepare("SELECT business_name, category, status FROM business_requests WHERE id = ?").bind(requestId),
    env.DB.prepare(
      `INSERT INTO business_request_interests (business_request_id, profile_id, note)
       SELECT id, ?, ? FROM business_requests WHERE id = ? AND status IS NOT 'completed'
       ON CONFLICT(business_request_id, profile_id) DO NOTHING`
    ).bind(user.profileId, note ?? null, requestId),
  ]);
  const br = lookup.results[0];
  if (!br) return new Response("Not found", { status: 404 });
  if (br.status === "completed") {
    return Response.json({ code: "request_closed", error: "This request is closed." }, { status: 409 });
  }
  if (write.meta.changes === 0) {
    return Response.json({ code: "already_interested", error: "Already expressed interest" }, { status: 409 });
  }

  // Get profile name for notifications
  const profile = await env.DB.prepare("SELECT name FROM profiles WHERE id = ?")
    .bind(user.profileId).first<{ name: string }>();

  await logActivity(env, "business_interest", user.profileId, "business_request", requestId,
    `${profile?.name ?? "Someone"} expressed interest in ${br.business_name}`);
  await recordSignal(env, {
    actorProfileId: user.profileId,
    signalType: "business_interest",
    targetType: "business_request",
    targetId: requestId,
    topic: br.category,
    source: "opportunity",
    outcome: "expressed",
    dedupeKey: `business-interest:${requestId}:${user.profileId}`,
  });
  await upsertRelationship(env, {
    sourceType: "profile",
    sourceId: user.profileId,
    targetType: "business_request",
    targetId: requestId,
    relationshipType: "expressed_interest",
    status: "active",
    provenance: "business_request_interests",
  });
  await notifySlack(env, `\u{1F514} ${profile?.name ?? "Someone"} expressed interest in request #${requestId} \u2014 ${br.business_name}`);

  return Response.json({ success: true }, { status: 201 });
};

// GET: list interests (admin only)
export const onRequestGet: PagesFunction<Env> = async ({ params, env, data }) => {
  const user = (data as { user?: { profileId: number } }).user;
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!(await isAdminInDb(env.DB, user.profileId))) return new Response("Forbidden", { status: 403 });

  const { results } = await env.DB.prepare(
    `SELECT bri.*, p.name as profile_name, p.skills, p.role
     FROM business_request_interests bri
     LEFT JOIN profiles p ON bri.profile_id = p.id
     WHERE bri.business_request_id = ?
     ORDER BY bri.created_at ASC`
  ).bind(params.id).all();

  return Response.json(results);
};
