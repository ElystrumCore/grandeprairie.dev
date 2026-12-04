import type { Env } from "../../lib/env";
import { loadPublicProfile, type OrgRow } from "../../lib/fundraising";

async function fundraisingOrNull(env: Env, org: OrgRow) {
  try {
    return await loadPublicProfile(env, org);
  } catch (error) {
    // Never let fundraising take down org pages: e.g. the code deployed before migration 015 ran.
    console.error("fundraising profile unavailable", org.slug, error);
    return null;
  }
}

export const onRequestGet: PagesFunction<Env> = async ({ params, env }) => {
  const org = await env.DB.prepare("SELECT * FROM organizations WHERE slug = ?")
    .bind(params.slug).first<OrgRow & Record<string, unknown>>();
  if (!org) return new Response("Not found", { status: 404 });

  const [{ results: members }, { results: projects }, fundraising] = await Promise.all([
    env.DB.prepare(
      `SELECT p.id, p.name, p.username, p.title, p.role, p.avatar_url, p.skills, om.title as org_title
       FROM organization_members om
       JOIN profiles p ON om.profile_id = p.id
       WHERE om.organization_id = ?`
    ).bind(org.id).all(),
    env.DB.prepare(
      `SELECT p.id, p.title, p.description, p.status, p.tags
       FROM organization_projects op
       JOIN projects p ON op.project_id = p.id
       WHERE op.organization_id = ?`
    ).bind(org.id).all(),
    fundraisingOrNull(env, { id: org.id, slug: org.slug, name: org.name }),
  ]);

  return Response.json({ ...org, members, projects, fundraising });
};
