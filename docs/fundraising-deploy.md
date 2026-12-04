# Fundraising rollout runbook (PR #14)

Rollout of link-out fundraising (contract: `docs/fundraising-api.md`). Every step that touches
production is run by the owner. Nothing below is automated beyond what a merge to `main` already does.

## 0. Before merging

- [ ] **The owner signs off on the model.** Donations link out to each org's own page; the platform never handles funds and takes no fee. On-site payments (Stripe Connect) stay off until there's a FINTRAC and legal answer. Research: `~/reports/Alberta nonprofit online fundraising options.md` on AtlasZeta.
- [ ] **PR #14 checks are green.** The `deploy` workflow builds every PR, skipping the deploy step on PRs.
- [ ] **Optionally, run the local suite:** `./scripts/fundraising-e2e.sh`. It is local-only and expects 206/206.

## 1. What merging does

Merging to `main` starts two workflows **in parallel**, with nothing ordering them:

| Workflow | Effect |
|---|---|
| `deploy.yml` | builds and deploys the site to Cloudflare Pages |
| `migrate-community-015.yml` | runs `db/migrations/015-fundraising.sql` against remote D1 (`grandeprairie-dev-db`) |

**Either order is safe.** If the site goes live before the tables exist:
- org pages return `fundraising: null`;
- `/api/fundraising` returns `[]`;
- the sitemap leaves campaign entries out;
- campaign SEO falls back to the default.

This was tested locally against the pre-015 schema. The only routes that error during that window are the new manager and campaign endpoints, which nobody uses yet.

Migration 015 only creates new tables and indexes (`CREATE ... IF NOT EXISTS`). It doesn't alter or delete existing data.

## 2. Right after merging (≈5 minutes)

1. **Both workflow runs succeeded.** Check under GitHub → Actions on GrandePrairie-dev/grandeprairie.dev.
2. **The remote schema is complete.** This read-only check needs the owner's Cloudflare credentials:
   ```bash
   npx wrangler d1 execute grandeprairie-dev-db --remote --command \
     "SELECT name FROM pragma_table_info('org_fundraising') WHERE name IN ('hero_media','scenes','media_consent_at');"
   ```
   Expect 3 rows. If the tables exist but those columns are missing, an older draft of 015 ran. Stop and ask before fixing it; `IF NOT EXISTS` won't add the columns.
3. **Smoke tests**, all anonymous:
   - `https://grandeprairie.dev/api/organizations/nwp` returns 200 with `"fundraising": null`.
   - `https://grandeprairie.dev/api/fundraising` returns `[]`.
   - `https://grandeprairie.dev/give/` shows the empty directory.
   - `https://grandeprairie.dev/orgs` and an org page still render.
   - `https://grandeprairie.dev/sitemap.xml` contains `/give`.
4. **The logs are quiet.** Run `npx wrangler pages deployment tail --project-name=grandeprairie-dev`. Repeated `fundraising profile unavailable` lines after the migration finished mean the migration didn't land.

## 3. Bringing Partner Up Foundation live (when they agree)

Partner Up must agree first: these steps publish a giving page in their name.

1. **The org row exists.** Merge PR #13, then either run the idempotent seed (`npx wrangler d1 execute grandeprairie-dev-db --remote --file=db/seed-orgs.sql`) or create the org in the admin panel. The seed file isn't applied by any workflow.
2. **Partner Up has its own donation page.** That's a Stripe Payment Link on their own Stripe account ("customers choose what to pay"), or a Zeffy form. GrandePrairie.dev never holds the account.
3. **A Partner Up representative signs in** to GrandePrairie.dev, so a profile exists.
4. **An admin adds them** to the org: `POST /api/admin/organizations/:id/members {"profile_id": …}`. This is the only grant of fundraising management. `DELETE` on the same path revokes it.
5. **The representative fills in the profile** on `/orgs/partner-up-foundation` → Manage fundraising: donation link, purpose, contact email, optional suggested amounts.
6. **An admin sets the charity status and enables fundraising.** Set `charity_status: "nonprofit"` (Partner Up is not on the CRA List of Charities), then `enabled: true`. The profile goes public once `missing` is empty.
7. **Check it as a visitor.** The disclosure should say "non-profit organization, not a registered charity", the donate button should open their page in a new tab, and `/give` should list them.

## 4. Rollback and kill switches

| Scope | Action | Effect |
|---|---|---|
| One org | admin `PATCH /api/admin/organizations/:id/fundraising {"enabled": false}` | Hidden immediately; no deploy |
| All orgs | `npx wrangler d1 execute grandeprairie-dev-db --remote --command "UPDATE org_fundraising SET enabled = 0;"` | All giving profiles hidden immediately |
| Code | Cloudflare dashboard → Pages → grandeprairie-dev → Deployments → roll back to the previous deployment | Old site; the new tables stay, unused and harmless |

There is no down-migration, and none is needed: the tables are additive. Don't drop them while any org data exists.

## 5. Known follow-ups (not blocking)

- **v1.1 media front end** (scenes, hero video, consent checkbox): Codex is building it against the merged API.
- **Codex's standalone Partner Up site** is held back until Partner Up agrees. It's branded as their own.
- **CI doesn't typecheck `functions/`:** `tsconfig.json` includes only `src`. A pre-existing type error in `functions/api/mentor-requests/[id].ts` would need fixing before that can become a CI gate.
- **Click counts are approximate:** they're anonymous and not deduplicated.
