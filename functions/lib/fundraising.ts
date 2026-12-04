import type { Env } from "./env";

// Link-out fundraising. The platform never processes or holds donations: every donate
// button redirects to the organization's own donation page. See docs/fundraising-api.md.

export type DonationProvider =
  | "stripe" | "zeffy" | "canadahelps" | "paypal" | "donorbox"
  | "gofundme" | "raisely" | "square" | "other";
export type CharityStatus = "registered_charity" | "nonprofit" | "unknown";
export type CampaignStatus = "draft" | "published" | "closed";

export interface SuggestedAmount {
  amount_cents: number;
  label: string;
}

export interface MediaAsset {
  kind: "image" | "video";
  url: string;
  poster_url: string | null;
  alt: string;
  credit: string | null;
  illustrative: boolean;
  captions_url: string | null;
}

export interface StoryScene {
  media: MediaAsset;
  heading: string;
  body: string | null;
}

export type SupporterTier = "presenting" | "sponsor" | "supporter";

export interface Supporter {
  name: string;
  tier: SupporterTier;
  recognition: string | null;
  url: string | null;
}

export interface OrgRow {
  id: number;
  slug: string;
  name: string;
}

export interface FundraisingRow {
  organization_id: number;
  enabled: number;
  donation_url: string | null;
  monthly_donation_url: string | null;
  purpose: string | null;
  cost_context: string | null;
  contact_email: string | null;
  suggested_amounts: string;
  hero_media: string | null;
  scenes: string;
  media_consent_by: number | null;
  media_consent_at: string | null;
  supporters: string;
  supporters_consent_by: number | null;
  supporters_consent_at: string | null;
  charity_status: CharityStatus;
  cra_business_number: string | null;
  charity_verified_at: string | null;
  ab_cfa_registered: number;
  updated_at: string;
}

export interface CampaignRow {
  id: number;
  organization_id: number;
  title: string;
  summary: string;
  story: string;
  goal_cents: number | null;
  raised_cents: number;
  donor_count: number | null;
  raised_updated_at: string | null;
  donation_url: string | null;
  starts_at: string | null;
  ends_at: string | null;
  status: CampaignStatus;
  cover_media: string | null;
  cover_line: string | null;
  updated_at: string;
}

export const LIMITS = {
  url: 500,
  purpose: 600,
  costContext: 300,
  amountLabel: 120,
  amountsMax: 6,
  amountMin: 500,
  amountMax: 10_000_000,
  title: 100,
  summary: 280,
  story: 4000,
  note: 280,
  goalMax: 100_000_000,
  raisedMax: 100_000_000,
  donorCountMax: 1_000_000,
  mediaAlt: 200,
  mediaCredit: 120,
  sceneHeading: 80,
  sceneBody: 280,
  scenesMax: 5,
  coverLine: 120,
  supporterName: 80,
  supporterRecognition: 60,
  supporterUrl: 300,
  supportersMax: 150,
} as const;

export class ValidationError extends Error {}

export function badRequest(error: unknown): Response {
  if (error instanceof ValidationError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  throw error;
}

// ---------------------------------------------------------------------------
// Compliance text rules (AGLC raffles; CRA receipt wording)
// ---------------------------------------------------------------------------

// Matching runs on normalizeForCompliance() output: NFKC, zero-width characters removed, Unicode
// dashes folded to "-", whitespace collapsed. Patterns aim at what a careless (not adversarial)
// manager would type; see docs/fundraising-api.md "Compliance text rules".
const RAFFLE_PATTERN = new RegExp(
  [
    String.raw`\braffl\w*`,
    String.raw`\blotter(y|ies)\b`,
    String.raw`\blotto\b`,
    String.raw`\bsweepstakes?\b`,
    String.raw`\bbingo\b`,
    String.raw`\b50\s*[-/:\s]\s*50\b`,
    String.raw`\bfifty\s*[-/:\s]\s*fifty\b`,
    String.raw`\benter(ed)?\s+(now\s+)?(in)?to\s+win\b`,
    String.raw`\bentered\s+(in)?to\s+(a|the)\s+draw\b`,
    String.raw`\byou\s+could\s+win\b`,
    String.raw`\bdoor\s+prizes?\b`,
    String.raw`\bentr(y|ies)\b[^.!?\n]{0,30}\b(draw|prizes?)\b`,
    String.raw`\bchances?\s+to\s+win\b`,
    String.raw`\bprize\s+draw(s|ing|ings)?\b`,
    // "winning" is left out on purpose: "award-winning" and "a winning team" are ordinary copy.
    String.raw`\bdraw(s|n|ing|ings)?\b[^.!?\n]{0,40}\b(win|wins|winner|winners|prizes?)\b`,
    String.raw`\b(win|wins|winner|winners|prizes?)\b[^.!?\n]{0,40}\bdraw(s|n|ing|ings)?\b`,
  ].join("|"),
  "i",
);

const TAX_PATTERN = new RegExp(
  [
    String.raw`\btax\s*-?\s*(deduct[ia]ble|deductions?|receipts?|credits?|exempt|free)\b`,
    // Not a bare "deductible": an insurance deductible is ordinary copy.
    String.raw`\b(fully|100\s*%|completely|totally)\s+deduct[ia]ble\b`,
    String.raw`\bdeduct[ia]ble\s+(gifts?|donations?|contributions?)\b`,
    String.raw`\bdeduct\s+(it|this|them|your\s+(gift|donation))\b[^.!?\n]{0,20}\btax`,
    String.raw`\breceiptable\b`,
    String.raw`\b(charitable|official|donation|cra|income\s+tax)\s+(tax\s+)?(donation\s+)?receipts?\b`,
    String.raw`\breceipts?\s+for\s+(your\s+)?(income\s+)?tax(es)?\b`,
    String.raw`\bclaim\b[^.!?\n]{0,30}\bon\s+your\s+(income\s+)?tax(es)?\b`,
    String.raw`\bfor\s+tax\s+purposes\b`,
  ].join("|"),
  "i",
);

export function normalizeForCompliance(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, "")
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-")
    .replace(/\s+/g, " ");
}

function hasTaxWording(value: string): boolean {
  return TAX_PATTERN.test(normalizeForCompliance(value));
}

/** True when stored text carries tax-receipt wording the org is no longer eligible to use. */
export function hasStaleTaxWording(texts: Array<string | null | undefined>, receiptEligible: boolean): boolean {
  return !receiptEligible && texts.some((text) => Boolean(text) && hasTaxWording(text!));
}

export function checkComplianceText(field: string, value: string | null | undefined, receiptEligible: boolean): void {
  if (!value) return;
  const normalized = normalizeForCompliance(value);
  if (RAFFLE_PATTERN.test(normalized)) {
    throw new ValidationError(
      `${field}: raffles, 50/50s, lotteries and prize draws need an AGLC licence and an approved raffle system, so they can't be offered here. Remove that wording.`,
    );
  }
  if (!receiptEligible && TAX_PATTERN.test(normalized)) {
    throw new ValidationError(
      `${field}: only a verified CRA registered charity can mention tax receipts or tax-deductible gifts. Remove that wording.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Field parsing
// ---------------------------------------------------------------------------

/** undefined = field omitted (keep), null = clear, string = trimmed non-empty value. */
export function optionalText(body: Record<string, unknown>, key: string, max: number, label: string): string | null | undefined {
  if (!(key in body)) return undefined;
  const raw = body[key];
  if (raw === null) return null;
  if (typeof raw !== "string") throw new ValidationError(`${label} must be text`);
  const value = raw.trim();
  if (!value) return null;
  if (value.length > max) throw new ValidationError(`${label} must be ${max} characters or fewer`);
  return value;
}

export function optionalInt(body: Record<string, unknown>, key: string, min: number, max: number, label: string): number | null | undefined {
  if (!(key in body)) return undefined;
  const raw = body[key];
  if (raw === null) return null;
  if (typeof raw !== "number" || !Number.isInteger(raw)) throw new ValidationError(`${label} must be a whole number`);
  if (raw < min || raw > max) throw new ValidationError(`${label} must be between ${min} and ${max}`);
  return raw;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function optionalDate(body: Record<string, unknown>, key: string, label: string): string | null | undefined {
  const value = optionalText(body, key, 10, label);
  if (value === undefined || value === null) return value;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!DATE_PATTERN.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new ValidationError(`${label} must be a real date like 2027-03-31`);
  }
  return value;
}

export function sqliteNow(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

const LOCAL_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Edmonton",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's calendar date in Grande Prairie (America/Edmonton), YYYY-MM-DD. Campaign dates are local dates. */
export function todayLocal(): string {
  const value = LOCAL_DATE.format(new Date());
  if (!DATE_PATTERN.test(value)) throw new Error(`Unexpected local date format: ${value}`);
  return value;
}

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

export function parseEmail(value: string | null | undefined): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (value.length > 254 || !EMAIL_PATTERN.test(value)) throw new ValidationError("Contact email is not a valid email address");
  return value.toLowerCase();
}

export function parseDonationUrl(value: string | null | undefined, label: string): string | null | undefined {
  if (value === undefined || value === null) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError(`${label} is not a valid URL`);
  }
  if (url.protocol !== "https:") throw new ValidationError(`${label} must start with https://`);
  if (url.username || url.password) throw new ValidationError(`${label} must not contain a username or password`);
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  const ownHost = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  if (ownHost("grandeprairie.dev") || ownHost("grandeprairie-dev.pages.dev") || host === "localhost" || !host.includes(".")) {
    throw new ValidationError(`${label} must be the organization's own donation page on another site`);
  }
  return url.toString();
}

export function parseSuggestedAmounts(raw: unknown): SuggestedAmount[] {
  if (raw === null) return [];
  if (!Array.isArray(raw)) throw new ValidationError("Suggested amounts must be a list");
  if (raw.length > LIMITS.amountsMax) throw new ValidationError(`At most ${LIMITS.amountsMax} suggested amounts`);
  return raw.map((entry, index) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const amount = item.amount_cents;
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < LIMITS.amountMin || amount > LIMITS.amountMax) {
      throw new ValidationError(`Suggested amount ${index + 1} must be between $${LIMITS.amountMin / 100} and $${LIMITS.amountMax / 100}, in cents`);
    }
    const label = typeof item.label === "string" ? item.label.trim() : "";
    if (!label) throw new ValidationError(`Suggested amount ${index + 1} needs a label saying what it pays for`);
    if (label.length > LIMITS.amountLabel) throw new ValidationError(`Suggested amount ${index + 1} label must be ${LIMITS.amountLabel} characters or fewer`);
    return { amount_cents: amount, label };
  });
}

function readSuggestedAmounts(stored: string | null | undefined): SuggestedAmount[] {
  try {
    const parsed = JSON.parse(stored ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Media (v1.1): URL-only, extension-checked, consent-attested
// ---------------------------------------------------------------------------

const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".avif"];
const VIDEO_EXTENSIONS = [".mp4", ".webm"];
const CAPTION_EXTENSIONS = [".vtt"];

function parseMediaUrl(raw: unknown, label: string, extensions: string[]): string {
  if (typeof raw !== "string" || !raw.trim()) throw new ValidationError(`${label} is required`);
  const value = raw.trim();
  if (value.length > LIMITS.url) throw new ValidationError(`${label} must be ${LIMITS.url} characters or fewer`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError(`${label} is not a valid URL`);
  }
  if (url.protocol !== "https:") throw new ValidationError(`${label} must start with https://`);
  if (url.username || url.password) throw new ValidationError(`${label} must not contain a username or password`);
  const path = url.pathname.toLowerCase();
  if (!extensions.some((extension) => path.endsWith(extension))) {
    throw new ValidationError(`${label} must end in ${extensions.join(", ")}`);
  }
  return url.toString();
}

function optionalMediaText(raw: unknown, label: string, max: number, required: boolean): string | null {
  if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) {
    if (required) throw new ValidationError(`${label} is required`);
    return null;
  }
  if (typeof raw !== "string") throw new ValidationError(`${label} must be text`);
  const value = raw.trim();
  if (value.length > max) throw new ValidationError(`${label} must be ${max} characters or fewer`);
  return value;
}

export function parseMediaAsset(raw: unknown, label: string, receiptEligible: boolean): MediaAsset | null {
  if (raw === null) return null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ValidationError(`${label} must be an object or null`);
  const item = raw as Record<string, unknown>;
  const kind = item.kind;
  if (kind !== "image" && kind !== "video") throw new ValidationError(`${label}: kind must be "image" or "video"`);
  const url = parseMediaUrl(item.url, `${label} URL`, kind === "image" ? IMAGE_EXTENSIONS : VIDEO_EXTENSIONS);
  let posterUrl: string | null = null;
  if (kind === "video") {
    posterUrl = parseMediaUrl(item.poster_url, `${label} poster image`, IMAGE_EXTENSIONS);
  } else if (item.poster_url !== undefined && item.poster_url !== null && item.poster_url !== "") {
    throw new ValidationError(`${label}: poster_url is only for video`);
  }
  let captionsUrl: string | null = null;
  if (item.captions_url !== undefined && item.captions_url !== null && item.captions_url !== "") {
    if (kind !== "video") throw new ValidationError(`${label}: captions_url is only for video`);
    captionsUrl = parseMediaUrl(item.captions_url, `${label} captions`, CAPTION_EXTENSIONS);
  }
  const alt = optionalMediaText(item.alt, `${label} description (alt)`, LIMITS.mediaAlt, true)!;
  const credit = optionalMediaText(item.credit, `${label} credit`, LIMITS.mediaCredit, false);
  if (item.illustrative !== undefined && typeof item.illustrative !== "boolean") {
    throw new ValidationError(`${label}: illustrative must be true or false`);
  }
  checkComplianceText(`${label} description`, alt, receiptEligible);
  checkComplianceText(`${label} credit`, credit, receiptEligible);
  return {
    kind,
    url,
    poster_url: posterUrl,
    alt,
    credit,
    illustrative: item.illustrative === true,
    captions_url: captionsUrl,
  };
}

export function parseScenes(raw: unknown, receiptEligible: boolean): StoryScene[] {
  if (raw === null) return [];
  if (!Array.isArray(raw)) throw new ValidationError("Scenes must be a list");
  if (raw.length > LIMITS.scenesMax) throw new ValidationError(`At most ${LIMITS.scenesMax} scenes`);
  return raw.map((entry, index) => {
    const label = `Scene ${index + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ValidationError(`${label} must be an object`);
    const scene = entry as Record<string, unknown>;
    const media = parseMediaAsset(scene.media ?? undefined, `${label} media`, receiptEligible);
    if (!media) throw new ValidationError(`${label} needs media`);
    const heading = optionalMediaText(scene.heading, `${label} heading`, LIMITS.sceneHeading, true)!;
    const body = optionalMediaText(scene.body, `${label} text`, LIMITS.sceneBody, false);
    checkComplianceText(`${label} heading`, heading, receiptEligible);
    checkComplianceText(`${label} text`, body, receiptEligible);
    return { media, heading, body };
  });
}

/** Writes that set media must carry the consent attestation. */
export function requireMediaConsent(body: Record<string, unknown>): void {
  if (body.media_consent_confirmed !== true) {
    throw new ValidationError(
      "Confirm that everyone identifiable in this media has agreed to appear and that you have the right to use it (media_consent_confirmed).",
    );
  }
}

export function readMedia(stored: string | null | undefined): MediaAsset | null {
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as MediaAsset : null;
  } catch {
    return null;
  }
}

export function readScenes(stored: string | null | undefined): StoryScene[] {
  try {
    const parsed = JSON.parse(stored ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Supporters: the org's public thank-you list (sponsors, businesses, people)
// ---------------------------------------------------------------------------

const SUPPORTER_TIERS: SupporterTier[] = ["presenting", "sponsor", "supporter"];

export function parseSupporters(raw: unknown, receiptEligible: boolean): Supporter[] {
  if (raw === null) return [];
  if (!Array.isArray(raw)) throw new ValidationError("Supporters must be a list");
  if (raw.length > LIMITS.supportersMax) throw new ValidationError(`At most ${LIMITS.supportersMax} supporters`);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const label = `Supporter ${index + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ValidationError(`${label} must be an object`);
    const item = entry as Record<string, unknown>;
    const name = optionalMediaText(item.name, `${label} name`, LIMITS.supporterName, true)!;
    const key = name.toLowerCase();
    if (seen.has(key)) throw new ValidationError(`${label}: "${name}" is listed twice`);
    seen.add(key);
    const tier = item.tier ?? "supporter";
    if (typeof tier !== "string" || !SUPPORTER_TIERS.includes(tier as SupporterTier)) {
      throw new ValidationError(`${label}: tier must be presenting, sponsor or supporter`);
    }
    const recognition = optionalMediaText(item.recognition, `${label} recognition`, LIMITS.supporterRecognition, false);
    let url: string | null = null;
    if (item.url !== undefined && item.url !== null && item.url !== "") {
      if (typeof item.url !== "string" || item.url.trim().length > LIMITS.supporterUrl) {
        throw new ValidationError(`${label} link must be text of ${LIMITS.supporterUrl} characters or fewer`);
      }
      let parsed: URL;
      try {
        parsed = new URL(item.url.trim());
      } catch {
        throw new ValidationError(`${label} link is not a valid URL`);
      }
      if (parsed.protocol !== "https:") throw new ValidationError(`${label} link must start with https://`);
      if (parsed.username || parsed.password) throw new ValidationError(`${label} link must not contain a username or password`);
      url = parsed.toString();
    }
    checkComplianceText(`${label} name`, name, receiptEligible);
    checkComplianceText(`${label} recognition`, recognition, receiptEligible);
    return { name, tier: tier as SupporterTier, recognition, url };
  });
}

export function readSupporters(stored: string | null | undefined): Supporter[] {
  try {
    const parsed = JSON.parse(stored ?? "[]");
    if (!Array.isArray(parsed)) return [];
    // Presenting first, then sponsors, then supporters; the org's order within each tier.
    return SUPPORTER_TIERS.flatMap((tier) => parsed.filter((supporter: Supporter) => supporter?.tier === tier));
  } catch {
    return [];
  }
}

/** Writes that set a non-empty supporters list must carry the naming-consent attestation. */
export function requireSupportersConsent(body: Record<string, unknown>): void {
  if (body.supporters_consent_confirmed !== true) {
    throw new ValidationError(
      "Confirm that everyone on the supporters list has agreed to be thanked publicly by name (supporters_consent_confirmed).",
    );
  }
}

function mediaTexts(media: MediaAsset | null): Array<string | null> {
  return media ? [media.alt, media.credit] : [];
}

export const CRA_BN_PATTERN = /^\d{9}RR\d{4}$/;

export function normalizeBusinessNumber(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

// ---------------------------------------------------------------------------
// Providers and disclosure
// ---------------------------------------------------------------------------

const PROVIDER_HOSTS: Array<[DonationProvider, string[]]> = [
  ["stripe", ["stripe.com"]],
  ["zeffy", ["zeffy.com"]],
  ["canadahelps", ["canadahelps.org"]],
  ["paypal", ["paypal.com", "paypal.me"]],
  ["donorbox", ["donorbox.org"]],
  ["gofundme", ["gofundme.com"]],
  ["raisely", ["raisely.com"]],
  ["square", ["square.link", "square.site", "squareup.com"]],
];

const PROVIDER_LABELS: Record<DonationProvider, string> = {
  stripe: "Stripe",
  zeffy: "Zeffy",
  canadahelps: "CanadaHelps",
  paypal: "PayPal",
  donorbox: "Donorbox",
  gofundme: "GoFundMe",
  raisely: "Raisely",
  square: "Square",
  other: "their donation page",
};

export function detectProvider(url: string | null): DonationProvider | null {
  if (!url) return null;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "other";
  }
  for (const [provider, domains] of PROVIDER_HOSTS) {
    if (domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return provider;
  }
  return "other";
}

export function providerLabel(provider: DonationProvider | null): string {
  return PROVIDER_LABELS[provider ?? "other"];
}

export function isReceiptEligible(row: Pick<FundraisingRow, "charity_status" | "charity_verified_at" | "cra_business_number"> | null): boolean {
  return Boolean(
    row
      && row.charity_status === "registered_charity"
      && row.charity_verified_at
      && row.cra_business_number
      && CRA_BN_PATTERN.test(row.cra_business_number),
  );
}

export function buildDisclosure(orgName: string, row: FundraisingRow): string {
  const provider = detectProvider(row.donation_url);
  const via = provider === "other" || provider === null ? "their own donation page" : providerLabel(provider);
  const parts = [
    `Donations go directly to ${orgName} through ${via}. GrandePrairie.dev does not process or hold donations and takes no fee.`,
  ];
  if (isReceiptEligible(row)) {
    parts.push(
      `${orgName} is a registered charity (CRA registration ${row.cra_business_number}). Any official donation receipt is issued by ${orgName}, not GrandePrairie.dev.`,
    );
  } else if (row.charity_status === "nonprofit") {
    parts.push(
      `${orgName} is a non-profit organization, not a registered charity, so donations are not eligible for an official tax receipt.`,
    );
  } else {
    parts.push(
      `GrandePrairie.dev has not verified ${orgName}'s charity status, so don't assume donations are eligible for a tax receipt.`,
    );
  }
  if (row.contact_email) parts.push(`Questions: ${row.contact_email}`);
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Visibility and permissions
// ---------------------------------------------------------------------------

export function missingForPublic(row: FundraisingRow | null): string[] {
  const missing: string[] = [];
  if (!row?.enabled) missing.push("enabled");
  if (!row?.donation_url) missing.push("donation_url");
  if (!row?.purpose) missing.push("purpose");
  if (!row?.contact_email) missing.push("contact_email");
  if (!row || row.charity_status === "unknown") missing.push("charity_status");
  // Wording saved while the org was a verified charity must not stay public after verification is cleared.
  if (row && hasStaleTaxWording(
    [
      row.purpose,
      row.cost_context,
      ...readSuggestedAmounts(row.suggested_amounts).map((amount) => amount.label),
      ...mediaTexts(readMedia(row.hero_media)),
      ...readScenes(row.scenes).flatMap((scene) => [scene.heading, scene.body, ...mediaTexts(scene.media)]),
      ...readSupporters(row.supporters).flatMap((supporter) => [supporter.name, supporter.recognition]),
    ],
    isReceiptEligible(row),
  )) missing.push("remove_tax_wording");
  return missing;
}

/** A campaign is shown publicly only if its text is still compliant for the org's current status. */
export function campaignTextCompliant(campaign: CampaignRow, row: FundraisingRow | null): boolean {
  return !hasStaleTaxWording(
    [campaign.title, campaign.summary, campaign.story, campaign.cover_line, ...mediaTexts(readMedia(campaign.cover_media))],
    isReceiptEligible(row),
  );
}

export function isPublic(row: FundraisingRow | null): row is FundraisingRow {
  return missingForPublic(row).length === 0;
}

/** SQL prefilter for public rows aliased `f`; callers must still apply isPublic() for the text check. */
export const PUBLIC_PROFILE_SQL = `f.enabled = 1
  AND f.donation_url IS NOT NULL
  AND f.purpose IS NOT NULL
  AND f.contact_email IS NOT NULL
  AND f.charity_status <> 'unknown'`;

/** SQL fragment for campaigns shown publicly as active, for a row aliased `c`. ends_at is a local (Edmonton) date. */
export function activeCampaignSql(): string {
  return `c.status = 'published' AND (c.ends_at IS NULL OR c.ends_at >= '${todayLocal()}')`;
}

export function isCampaignActive(campaign: Pick<CampaignRow, "status" | "ends_at">): boolean {
  return campaign.status === "published" && (!campaign.ends_at || campaign.ends_at >= todayLocal());
}

export function viewerProfileId(data: unknown): number | null {
  const user = (data as { user?: { profileId?: number } } | undefined)?.user;
  return typeof user?.profileId === "number" ? user.profileId : null;
}

/** "admin" (site admin), "member" (org member) or null. One D1 round trip. */
export async function managerRole(env: Env, profileId: number | null, organizationId: number): Promise<"admin" | "member" | null> {
  if (profileId === null) return null;
  const row = await env.DB.prepare(
    `SELECT p.is_admin AS is_admin,
            EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = ? AND m.profile_id = p.id) AS is_member
       FROM profiles p WHERE p.id = ?`,
  ).bind(organizationId, profileId).first<{ is_admin: number; is_member: number }>();
  if (!row) return null;
  if (row.is_admin === 1) return "admin";
  return row.is_member === 1 ? "member" : null;
}

export async function canManageOrg(env: Env, profileId: number | null, organizationId: number): Promise<boolean> {
  return (await managerRole(env, profileId, organizationId)) !== null;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

export async function loadOrgBySlug(env: Env, slug: string): Promise<OrgRow | null> {
  return env.DB.prepare("SELECT id, slug, name FROM organizations WHERE slug = ?").bind(slug).first<OrgRow>();
}

export async function loadOrgById(env: Env, id: number): Promise<OrgRow | null> {
  return env.DB.prepare("SELECT id, slug, name FROM organizations WHERE id = ?").bind(id).first<OrgRow>();
}

export async function loadFundraisingRow(env: Env, organizationId: number): Promise<FundraisingRow | null> {
  return env.DB.prepare("SELECT * FROM org_fundraising WHERE organization_id = ?").bind(organizationId).first<FundraisingRow>();
}

export async function loadCampaign(env: Env, id: number): Promise<CampaignRow | null> {
  return env.DB.prepare("SELECT * FROM fundraising_campaigns WHERE id = ?").bind(id).first<CampaignRow>();
}

// ---------------------------------------------------------------------------
// Serializers (shapes defined in docs/fundraising-api.md)
// ---------------------------------------------------------------------------

export function donateHref(orgSlug: string, options: { campaignId?: number; monthly?: boolean } = {}): string {
  const base = `/api/fundraising/donate/${encodeURIComponent(orgSlug)}`;
  if (options.campaignId) return `${base}?campaign=${options.campaignId}`;
  if (options.monthly) return `${base}?type=monthly`;
  return base;
}

export function serializeCampaignSummary(orgSlug: string, campaign: CampaignRow) {
  return {
    id: campaign.id,
    organization_slug: orgSlug,
    title: campaign.title,
    summary: campaign.summary,
    goal_cents: campaign.goal_cents,
    raised_cents: campaign.raised_cents,
    donor_count: campaign.donor_count,
    raised_updated_at: campaign.raised_updated_at,
    starts_at: campaign.starts_at,
    ends_at: campaign.ends_at,
    status: campaign.status,
    donate_href: donateHref(orgSlug, { campaignId: campaign.id }),
    donation_url: campaign.donation_url,
    cover_media: readMedia(campaign.cover_media),
    cover_line: campaign.cover_line,
  };
}

export function serializePublicProfile(org: OrgRow, row: FundraisingRow, campaigns: CampaignRow[]) {
  const provider = detectProvider(row.donation_url);
  const monthlyProvider = detectProvider(row.monthly_donation_url);
  const receiptEligible = isReceiptEligible(row);
  return {
    organization_id: org.id,
    organization_slug: org.slug,
    organization_name: org.name,
    donation_url: row.donation_url!,
    donate_href: donateHref(org.slug),
    monthly_donate_href: row.monthly_donation_url ? donateHref(org.slug, { monthly: true }) : null,
    provider,
    provider_label: providerLabel(provider),
    monthly_provider: monthlyProvider,
    monthly_provider_label: row.monthly_donation_url ? providerLabel(monthlyProvider) : null,
    monthly_disclosure: row.monthly_donation_url
      ? buildDisclosure(org.name, { ...row, donation_url: row.monthly_donation_url })
      : null,
    purpose: row.purpose!,
    cost_context: row.cost_context,
    contact_email: row.contact_email!,
    suggested_amounts: readSuggestedAmounts(row.suggested_amounts),
    charity_status: row.charity_status,
    receipt_eligible: receiptEligible,
    cra_business_number: receiptEligible ? row.cra_business_number : null,
    disclosure: buildDisclosure(org.name, row),
    hero_media: readMedia(row.hero_media),
    scenes: readScenes(row.scenes),
    supporters: readSupporters(row.supporters),
    campaigns: campaigns.map((campaign) => serializeCampaignSummary(org.slug, campaign)),
    updated_at: row.updated_at,
  };
}

export async function loadPublicProfile(env: Env, org: OrgRow) {
  const row = await loadFundraisingRow(env, org.id);
  if (!isPublic(row)) return null;
  const { results } = await env.DB.prepare(
    `SELECT c.* FROM fundraising_campaigns c
      WHERE c.organization_id = ? AND ${activeCampaignSql()}
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT 100`,
  ).bind(org.id).all<CampaignRow>();
  // Filter before capping, so campaigns hidden for stale wording don't push compliant ones out.
  const visible = results.filter((campaign) => campaignTextCompliant(campaign, row)).slice(0, 20);
  return serializePublicProfile(org, row, visible);
}

export async function loadManageView(env: Env, org: OrgRow, viewerIsAdmin: boolean) {
  const [row, { results: campaigns }, clicks] = await Promise.all([
    loadFundraisingRow(env, org.id),
    env.DB.prepare(
      `SELECT * FROM fundraising_campaigns WHERE organization_id = ?
        ORDER BY CASE status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, created_at DESC, id DESC`,
    ).bind(org.id).all<CampaignRow>(),
    env.DB.prepare(
      `SELECT COALESCE(SUM(clicks), 0) AS total FROM fundraising_clicks
        WHERE organization_id = ? AND day >= date('now', '-30 days')`,
    ).bind(org.id).first<{ total: number }>(),
  ]);
  const missing = missingForPublic(row);
  return {
    organization_id: org.id,
    organization_slug: org.slug,
    enabled: Boolean(row?.enabled),
    public: missing.length === 0,
    donation_url: row?.donation_url ?? null,
    monthly_donation_url: row?.monthly_donation_url ?? null,
    provider: detectProvider(row?.donation_url ?? null),
    purpose: row?.purpose ?? null,
    cost_context: row?.cost_context ?? null,
    contact_email: row?.contact_email ?? null,
    suggested_amounts: readSuggestedAmounts(row?.suggested_amounts),
    hero_media: readMedia(row?.hero_media),
    scenes: readScenes(row?.scenes),
    supporters: readSupporters(row?.supporters),
    charity_status: row?.charity_status ?? "unknown",
    charity_verified_at: row?.charity_verified_at ?? null,
    cra_business_number: row?.cra_business_number ?? null,
    ab_cfa_registered: Boolean(row?.ab_cfa_registered),
    receipt_eligible: isReceiptEligible(row),
    missing,
    campaigns: campaigns.map((campaign) => ({
      ...serializeCampaignSummary(org.slug, campaign),
      // Tells managers why a published campaign isn't showing publicly.
      hidden_reason: campaignTextCompliant(campaign, row) ? null : "remove_tax_wording",
    })),
    click_count_30d: clicks?.total ?? 0,
    viewer_is_admin: viewerIsAdmin,
  };
}

export async function loadCampaignDetail(env: Env, campaign: CampaignRow, org: OrgRow, row: FundraisingRow | null) {
  const { results } = await env.DB.prepare(
    `SELECT raised_cents, donor_count, note, created_at FROM fundraising_progress_updates
      WHERE campaign_id = ? ORDER BY created_at DESC, id DESC LIMIT 20`,
  ).bind(campaign.id).all<{ raised_cents: number; donor_count: number | null; note: string | null; created_at: string }>();
  const receiptEligible = isReceiptEligible(row);
  // A note written while the org was a verified charity can't be edited later, so hide stale wording.
  const progress = results.map((update) => (
    update.note && hasStaleTaxWording([update.note], receiptEligible) ? { ...update, note: null } : update
  ));
  const fallbackRow = row ?? ({
    organization_id: org.id, enabled: 0, donation_url: null, monthly_donation_url: null, purpose: null,
    cost_context: null, contact_email: null, suggested_amounts: "[]", hero_media: null, scenes: "[]",
    media_consent_by: null, media_consent_at: null, supporters: "[]", supporters_consent_by: null,
    supporters_consent_at: null, charity_status: "unknown",
    cra_business_number: null, charity_verified_at: null, ab_cfa_registered: 0, updated_at: "",
  } satisfies FundraisingRow);
  return {
    ...serializeCampaignSummary(org.slug, campaign),
    story: campaign.story,
    organization_name: org.name,
    disclosure: buildDisclosure(org.name, campaign.donation_url ? { ...fallbackRow, donation_url: campaign.donation_url } : fallbackRow),
    receipt_eligible: receiptEligible,
    // Server-side answer to "show the donate button?": org public, campaign active and compliant.
    can_donate: isPublic(row) && isCampaignActive(campaign) && campaignTextCompliant(campaign, row),
    progress,
  };
}

// ---------------------------------------------------------------------------
// Campaign field parsing shared by create and update
// ---------------------------------------------------------------------------

export interface CampaignInput {
  title?: string;
  summary?: string;
  story?: string;
  goal_cents?: number | null;
  donation_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  status?: CampaignStatus;
  cover_media?: string | null;     // JSON-serialized MediaAsset
  cover_line?: string | null;
  media_consent_by?: number;
  media_consent_at?: string;
}

export function parseCampaignInput(
  body: Record<string, unknown>,
  options: { receiptEligible: boolean; allowedStatuses: CampaignStatus[]; profileId: number },
): CampaignInput {
  const input: CampaignInput = {};
  const title = optionalText(body, "title", LIMITS.title, "Title");
  if (title === null) throw new ValidationError("Title is required");
  if (title !== undefined) input.title = title;
  const summary = optionalText(body, "summary", LIMITS.summary, "Summary");
  if (summary !== undefined) input.summary = summary ?? "";
  const story = optionalText(body, "story", LIMITS.story, "Story");
  if (story !== undefined) input.story = story ?? "";
  const goal = optionalInt(body, "goal_cents", 100, LIMITS.goalMax, "Goal");
  if (goal !== undefined) input.goal_cents = goal;
  const donationUrl = parseDonationUrl(optionalText(body, "donation_url", LIMITS.url, "Campaign donation URL"), "Campaign donation URL");
  if (donationUrl !== undefined) input.donation_url = donationUrl;
  const startsAt = optionalDate(body, "starts_at", "Start date");
  if (startsAt !== undefined) input.starts_at = startsAt;
  const endsAt = optionalDate(body, "ends_at", "End date");
  if (endsAt !== undefined) {
    if (endsAt !== null && endsAt < todayLocal()) throw new ValidationError("End date can't be in the past");
    input.ends_at = endsAt;
  }
  if ("status" in body) {
    const status = body.status;
    if (typeof status !== "string" || !options.allowedStatuses.includes(status as CampaignStatus)) {
      throw new ValidationError(`Status must be one of: ${options.allowedStatuses.join(", ")}`);
    }
    input.status = status as CampaignStatus;
  }
  const coverLine = optionalText(body, "cover_line", LIMITS.coverLine, "Cover line");
  if (coverLine !== undefined) input.cover_line = coverLine;
  if ("cover_media" in body) {
    const cover = parseMediaAsset(body.cover_media, "Cover media", options.receiptEligible);
    if (cover) {
      requireMediaConsent(body);
      input.media_consent_by = options.profileId;
      input.media_consent_at = sqliteNow();
    }
    input.cover_media = cover ? JSON.stringify(cover) : null;
  }
  checkComplianceText("Title", input.title, options.receiptEligible);
  checkComplianceText("Summary", input.summary, options.receiptEligible);
  checkComplianceText("Story", input.story, options.receiptEligible);
  checkComplianceText("Cover line", input.cover_line, options.receiptEligible);
  return input;
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  // Requiring a JSON content type keeps cross-site form posts (which can't set it) from reaching
  // cookie-authenticated writes, on top of the SameSite=Lax session cookie.
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(contentType.trim())) {
    throw new ValidationError("Send the request body as JSON (Content-Type: application/json)");
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ValidationError("Request body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ValidationError("Request body must be a JSON object");
  return body as Record<string, unknown>;
}
