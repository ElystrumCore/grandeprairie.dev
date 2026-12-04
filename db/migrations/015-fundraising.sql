-- Link-out fundraising for organizations.
-- The platform never processes or holds donations: donate buttons redirect to each
-- organization's own donation page. Totals are self-reported by the organization.
-- Media columns hold JSON (see docs/fundraising-api.md, MediaAsset); media_consent_* records who
-- attested that people shown agreed to appear.

CREATE TABLE IF NOT EXISTS org_fundraising (
  organization_id INTEGER PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  donation_url TEXT,
  monthly_donation_url TEXT,
  purpose TEXT,
  cost_context TEXT,
  contact_email TEXT,
  suggested_amounts TEXT NOT NULL DEFAULT '[]',
  hero_media TEXT,
  scenes TEXT NOT NULL DEFAULT '[]',
  media_consent_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  media_consent_at TEXT,
  supporters TEXT NOT NULL DEFAULT '[]',
  supporters_consent_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  supporters_consent_at TEXT,
  charity_status TEXT NOT NULL DEFAULT 'unknown' CHECK (
    charity_status IN ('registered_charity', 'nonprofit', 'unknown')
  ),
  cra_business_number TEXT,
  charity_verified_at TEXT,
  charity_verified_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  ab_cfa_registered INTEGER NOT NULL DEFAULT 0,
  updated_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fundraising_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  story TEXT NOT NULL DEFAULT '',
  goal_cents INTEGER CHECK (goal_cents IS NULL OR goal_cents > 0),
  raised_cents INTEGER NOT NULL DEFAULT 0 CHECK (raised_cents >= 0),
  donor_count INTEGER CHECK (donor_count IS NULL OR donor_count >= 0),
  raised_updated_at TEXT,
  donation_url TEXT,
  starts_at TEXT,
  ends_at TEXT,
  cover_media TEXT,
  cover_line TEXT,
  media_consent_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  media_consent_at TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
  created_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fundraising_progress_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES fundraising_campaigns(id) ON DELETE CASCADE,
  raised_cents INTEGER NOT NULL CHECK (raised_cents >= 0),
  donor_count INTEGER CHECK (donor_count IS NULL OR donor_count >= 0),
  note TEXT,
  created_by INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Anonymous daily click counts for the donate redirect: no IP, cookie or profile id.
-- campaign_id is 0 when the click was not for a specific campaign.
CREATE TABLE IF NOT EXISTS fundraising_clicks (
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL CHECK (kind IN ('one_time', 'monthly')),
  day TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, campaign_id, kind, day)
);

CREATE INDEX IF NOT EXISTS idx_fundraising_campaigns_org
  ON fundraising_campaigns(organization_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fundraising_progress_campaign
  ON fundraising_progress_updates(campaign_id, created_at DESC);
