export type DonationProvider =
  | "stripe"
  | "zeffy"
  | "canadahelps"
  | "paypal"
  | "donorbox"
  | "gofundme"
  | "raisely"
  | "square"
  | "other";

export type CharityStatus = "registered_charity" | "nonprofit" | "unknown";

export interface SuggestedAmount {
  amount_cents: number; // 500..10_000_000
  label: string; // outcome it pays for, <= 120 chars, e.g. "One week of training sessions"
}

/** Public shape. Present on GET /api/organizations/:slug as `fundraising` (null when not public). */
export interface FundraisingProfile {
  organization_id: number;
  organization_slug: string;
  organization_name: string;
  donation_url: string; // the org's own page; prefer the redirect below for clicks
  donate_href: string; // "/api/fundraising/donate/<slug>": use this as the button href
  monthly_donate_href: string | null; // "/api/fundraising/donate/<slug>?type=monthly" when a monthly link is set
  provider: DonationProvider; // detected from donation_url host
  provider_label: string; // "Stripe", "Zeffy", "CanadaHelps", ... ("their donation page" for other)
  monthly_provider: DonationProvider | null;
  monthly_provider_label: string | null;
  monthly_disclosure: string | null; // show next to the monthly button (may name a different provider)
  purpose: string; // what donations pay for (required before enabling), <= 600 chars
  cost_context: string | null; // e.g. "A qualified service dog can cost $20,000–$50,000." <= 300
  contact_email: string; // for donor questions (required before enabling)
  suggested_amounts: SuggestedAmount[]; // 0..6, display-only (donor enters amount on provider page)
  charity_status: CharityStatus;
  receipt_eligible: boolean; // true ONLY for admin-verified registered charities
  cra_business_number: string | null; // only returned when receipt_eligible
  disclosure: string; // server-built text: MUST be shown next to every donate button
  campaigns: FundraisingCampaignSummary[]; // published, not ended; newest first
  updated_at: string;
}

export interface FundraisingCampaignSummary {
  id: number;
  organization_slug: string;
  title: string; // <= 100
  summary: string; // <= 280
  goal_cents: number | null;
  raised_cents: number; // SELF-REPORTED by the org (see below)
  donor_count: number | null; // self-reported, optional
  raised_updated_at: string | null;
  starts_at: string | null;
  ends_at: string | null;
  status: "draft" | "published" | "closed";
  donate_href: string; // "/api/fundraising/donate/<slug>?campaign=<id>"
  donation_url: string | null; // campaign's own donation page override, if any
}

export interface ManagedCampaignSummary extends FundraisingCampaignSummary {
  hidden_reason: "remove_tax_wording" | null; // why a published campaign isn't shown publicly
}

export interface FundraisingCampaign extends FundraisingCampaignSummary {
  story: string; // markdown-free plain text, <= 4000; render with line breaks
  organization_name: string;
  disclosure: string;
  receipt_eligible: boolean;
  can_donate: boolean; // server decides whether to show the donate button
  progress: ProgressUpdate[]; // newest first, max 20
}

export interface ProgressUpdate {
  raised_cents: number;
  donor_count: number | null;
  note: string | null; // <= 280
  created_at: string;
}

/** Manager view adds private/admin fields. */
export interface FundraisingManageView {
  organization_id: number;
  organization_slug: string;
  enabled: boolean; // admin-controlled
  public: boolean; // Server-computed publication state, including admin classification.
  donation_url: string | null;
  monthly_donation_url: string | null;
  provider: DonationProvider | null;
  purpose: string | null;
  cost_context: string | null;
  contact_email: string | null;
  suggested_amounts: SuggestedAmount[];
  charity_status: CharityStatus;
  charity_verified_at: string | null;
  cra_business_number: string | null;
  ab_cfa_registered: boolean; // Alberta Charitable Fund-raising Act registration (admin-set)
  receipt_eligible: boolean;
  missing: string[]; // what blocks `public`, e.g. ["donation_url","enabled"]
  campaigns: ManagedCampaignSummary[]; // all statuses
  click_count_30d: number; // donate-redirect clicks, last 30 days (no personal data)
  viewer_is_admin: boolean;
}
