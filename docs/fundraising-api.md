# Fundraising API contract (v1.2)

Status: **v1 implemented** on branch `feat/fundraising-backend` (Claude, PR #14); 206 local end-to-end checks pass against `wrangler pages dev` (see `scripts/fundraising-e2e.py`).
**v1.1 (media) and v1.2 (supporters) are implemented too.** Each is additive, so v1 clients keep working.
Frontend: Codex. Change this file first if the contract has to move; both sides build to it.

## Why v1 is "link out", not on-site payments

Research (December 2026, Canada/Alberta) settled the shape:

- **GrandePrairie.dev never touches donor money.** Every donate button sends the donor to the
  organization's *own* donation page (its own Stripe Payment Link, Zeffy, CanadaHelps, PayPal,
  Donorbox, etc.). Funds go straight from the donor to the organization's account.
  - FINTRAC lists "crowdfunding platform services" as a money services business activity, and the
    Bank of Canada's Retail Payment Activities Act turns on whether funds pass through the
    platform. Creating checkouts or holding funds on the platform is out until the owner gets a
    FINTRAC answer.
- **The platform takes no fee.** A paid platform that solicits for charities is likely a licensed
  "fund-raising business" under Alberta's Charitable Fund-raising Act.
- **No raffles, 50/50s, draws or "donate for a chance to win".** Those need an AGLC licence and an
  AGLC-approved electronic raffle system. The API rejects that wording.
- **No tax-receipt wording unless the org is a verified CRA registered charity.** Partner Up
  Foundation, for example, is an Alberta society but is *not* on the CRA List of Charities, so it
  cannot issue official receipts and must not be described as "tax-deductible".
- **Recommended provider for orgs with nothing yet:** a Stripe Payment Link on the org's *own*
  Stripe account, set to "customers choose what to pay". That's provider `stripe`. On-site
  Stripe Connect is a possible v2, gated on the FINTRAC question.

## Conventions

- Same as the rest of `functions/api`: JSON bodies, snake_case fields, cookie session (`gp-session`).
- Money is **integer cents, CAD** (`goal_cents: 2500000` = $25,000.00). Never floats.
- Timestamps are SQLite UTC strings, `YYYY-MM-DD HH:MM:SS`, like other endpoints. Treat as UTC.
- Errors: `400` → `{ "error": string }` JSON. `401`, `403` and `404` may be plain-text bodies (house style), so check `response.ok` before parsing.
- Booleans come back as real JSON booleans in these endpoints (not 0/1).
- **Writes must send `Content-Type: application/json`**, or the server returns `400`. Together with the SameSite=Lax session cookie, this keeps cross-site form posts out.
- **Campaign dates (`starts_at`, `ends_at`) are Grande Prairie calendar dates (America/Edmonton).** A campaign stays active through the whole of its `ends_at` day in local time, and "today" for validation is the local date.
- **Text fields:** omitting a field keeps its value. `null`, `""` and whitespace-only strings all clear it.

## Who can do what

| Actor | Can |
|---|---|
| Anyone | Read enabled fundraising profiles and published campaigns; use the donate redirect |
| Org manager = site admin **or** a member of the org (`organization_members`, added by an admin) | Edit the org's fundraising profile; create/edit campaigns; post progress updates |
| Site admin only | Turn fundraising on/off for an org; set and verify charity status, CRA BN, Alberta CFA registration |

A profile is **public only when `enabled` (admin-set) is true, `donation_url`, `purpose` and `contact_email` are set, and an admin has set `charity_status` to something other than `unknown`.** The last rule means an admin must actually check the CRA List of Charities before an org goes live, which keeps the disclosure text accurate.

## Types

Copy these into the frontend (e.g. `src/lib/types.ts`).

```ts
export type DonationProvider =
  | "stripe" | "zeffy" | "canadahelps" | "paypal" | "donorbox"
  | "gofundme" | "raisely" | "square" | "other";

export type CharityStatus = "registered_charity" | "nonprofit" | "unknown";

/** v1.1: an image or short video shown with a profile, scene or campaign. */
export interface MediaAsset {
  kind: "image" | "video";
  url: string;                  // https; see "Media rules" for allowed formats
  poster_url: string | null;    // image shown before/instead of a video. REQUIRED when kind = "video"
  alt: string;                  // what the image or scene shows, 1..200 chars. Required, including for video
  credit: string | null;        // e.g. "Photo: Partner Up Foundation" or "Footage: Pexels / J. Doe", <= 120
  illustrative: boolean;        // true = stock/representative, NOT the actual people or dogs helped
  captions_url: string | null;  // WebVTT (.vtt) for a video with speech; null for silent loops
}

/** v1.1: one beat of the storytelling sequence on an org profile. */
export interface StoryScene {
  media: MediaAsset;
  heading: string;              // 1..80 chars, e.g. "Some days, the front door is the hardest part."
  body: string | null;          // <= 280
}

/** v1.2: one entry on the org's public thank-you list. */
export interface Supporter {
  name: string;                 // 1..80 chars, unique per list (case-insensitive)
  tier: "presenting" | "sponsor" | "supporter"; // returned grouped in this order
  recognition: string | null;   // e.g. "Presenting sponsor", "Mystery game sponsor", <= 60
  url: string | null;           // optional https link to the supporter, <= 300
}

export interface SuggestedAmount {
  amount_cents: number;      // 500..10_000_000
  label: string;             // outcome it pays for, <= 120 chars, e.g. "One week of training sessions"
}

/** Public shape. Present on GET /api/organizations/:slug as `fundraising` (null when not public). */
export interface FundraisingProfile {
  organization_id: number;
  organization_slug: string;
  organization_name: string;
  donation_url: string;          // the org's own page; prefer the redirect below for clicks
  donate_href: string;           // "/api/fundraising/donate/<slug>": use this as the button href
  monthly_donate_href: string | null; // "/api/fundraising/donate/<slug>?type=monthly" when a monthly link is set
  provider: DonationProvider;    // detected from donation_url host
  provider_label: string;        // "Stripe", "Zeffy", "CanadaHelps", ... ("their donation page" for other)
  monthly_provider: DonationProvider | null;   // detected from monthly_donation_url
  monthly_provider_label: string | null;
  monthly_disclosure: string | null; // show THIS next to the monthly button (may name a different provider)
  purpose: string;               // what donations pay for (required before enabling), <= 600 chars
  cost_context: string | null;   // e.g. "A qualified service dog can cost $20,000–$50,000." <= 300
  contact_email: string;         // for donor questions (required before enabling)
  suggested_amounts: SuggestedAmount[]; // 0..6, display-only (donor enters amount on provider page)
  charity_status: CharityStatus; // informational; branch on receipt_eligible, never on this
  receipt_eligible: boolean;     // true ONLY for admin-verified registered charities
  cra_business_number: string | null;   // only returned when receipt_eligible
  disclosure: string;            // server-built text: MUST be shown next to every donate button
  hero_media: MediaAsset | null; // v1.1
  scenes: StoryScene[];          // v1.1: 0..5, in display order
  supporters: Supporter[];       // v1.2: 0..150, presenting → sponsor → supporter, org's order within a tier
  campaigns: FundraisingCampaignSummary[]; // published, not ended; newest first
  updated_at: string;
}

export interface FundraisingCampaignSummary {
  id: number;
  organization_slug: string;
  title: string;                 // <= 100
  summary: string;               // <= 280
  goal_cents: number | null;
  raised_cents: number;          // SELF-REPORTED by the org (see below)
  donor_count: number | null;    // self-reported, optional
  raised_updated_at: string | null;
  starts_at: string | null;
  ends_at: string | null;
  status: "draft" | "published" | "closed"; // don't show "published" to visitors; "closed" may show as "Ended"
  donate_href: string;           // "/api/fundraising/donate/<slug>?campaign=<id>"
  donation_url: string | null;   // the campaign's own donation page override (null = org default)
  cover_media: MediaAsset | null; // v1.1: card image and campaign-page hero
  cover_line: string | null;     // v1.1: one emotive line over the cover, <= 120
}

export interface FundraisingCampaign extends FundraisingCampaignSummary {
  story: string;                 // markdown-free plain text, <= 4000; render with line breaks
  organization_name: string;
  disclosure: string;
  receipt_eligible: boolean;
  can_donate: boolean;           // show the donate button only when true (org public, campaign active, text compliant)
  progress: ProgressUpdate[];    // newest first, max 20; a note with stale tax wording comes back as null
}

export interface ProgressUpdate {
  raised_cents: number;
  donor_count: number | null;
  note: string | null;           // <= 280
  created_at: string;
}

/** Manager view adds private/admin fields. */
export interface FundraisingManageView {
  organization_id: number;
  organization_slug: string;
  enabled: boolean;              // admin-controlled
  public: boolean;               // enabled && donation_url && purpose && contact_email && charity_status !== "unknown"
  donation_url: string | null;
  monthly_donation_url: string | null;
  provider: DonationProvider | null;
  purpose: string | null;
  cost_context: string | null;
  contact_email: string | null;
  suggested_amounts: SuggestedAmount[];
  hero_media: MediaAsset | null; // v1.1
  scenes: StoryScene[];          // v1.1
  supporters: Supporter[];       // v1.2
  charity_status: CharityStatus;
  charity_verified_at: string | null;
  cra_business_number: string | null;
  ab_cfa_registered: boolean;    // Alberta Charitable Fund-raising Act registration (admin-set)
  receipt_eligible: boolean;
  missing: string[];             // what blocks `public`: any of "enabled","donation_url","purpose","contact_email","charity_status","remove_tax_wording"
  campaigns: Array<FundraisingCampaignSummary & {
    hidden_reason: "remove_tax_wording" | null; // why a published campaign isn't shown publicly
  }>;                            // all statuses
  click_count_30d: number;       // donate-redirect clicks, last 30 days (no personal data)
  viewer_is_admin: boolean;
}
```

### Media rules (v1.1)

The server checks these on every write and returns `400 { error }` on failure.

- **No uploads in v1.1.** Media is given as an `https:` URL; an upload endpoint (Cloudflare R2) may come later. The URL must not contain a username or password, and must be at most 500 characters.
- **Formats** are checked by the URL path's extension. A query string is allowed.
  - `kind: "image"`, and every `poster_url`: `.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`.
  - `kind: "video"`: `.mp4` or `.webm`. Use a short muted loop, not a long film. HLS/Stream embeds aren't accepted yet.
  - `captions_url`: `.vtt`, and only allowed on video.
- **Video needs a `poster_url`.** It's what visitors with reduced motion, data saver or a failed load see. On an image, `poster_url` and `captions_url` must be `null` or omitted.
- **`alt` is required** on every asset (1–200 characters). For a video, describe the scene.
- **Consent attestation.** Every write that sets or changes media must include `"media_consent_confirmed": true` in the request body: *"Everyone identifiable in this media has agreed to appear, and we have the right to use it."* Without it the write fails. The server records who confirmed it and when; that record isn't returned publicly.
- **Honesty.** Set `illustrative: true` for stock or representative media. When it's true the UI shows an "Illustrative" label beside the credit. Stock or AI-generated people must never be presented as the people helped.
- **Compliance text rules apply** to `alt`, `credit`, scene `heading` and `body`, and campaign `cover_line`.
- **Limits:** `scenes` can have up to 5 entries; a profile has one `hero_media`; a campaign has one `cover_media`.
- **When consent is required:** any write whose `hero_media`, `scenes` or `cover_media` is non-empty must include `media_consent_confirmed: true` (the literal boolean), even if the media is unchanged. Clearing media (`null` or `[]`) needs no consent.

**Other server limits:**
- `goal_cents` between 100 and 100,000,000;
- `raised_cents` between 0 and 100,000,000;
- `donor_count` between 0 and 1,000,000;
- `contact_email` up to 254 characters, stored lower-cased;
- donation URLs up to 500 characters. A trailing dot on the host is ignored when checking for grandeprairie.dev and `grandeprairie-dev.pages.dev`, which are both refused.

**Front-end rules for media** (not enforced by the server):
- Videos use `muted`, `loop`, `playsinline`, `preload="metadata"` and the `poster`. Off-screen videos are paused (IntersectionObserver).
- With `prefers-reduced-motion: reduce` or Save-Data on, render the poster image and don't load the video.
- Any moving video longer than 5 seconds gets a visible pause/play button (WCAG 2.2.2).
- No autoplay audio. Load `captions_url` as a `<track kind="captions">`.
- Images use `alt` and are lazy-loaded below the fold. Show `credit` when it's set.
- Load media with `referrerpolicy="no-referrer"`, because it may be hosted on third-party domains.

### Supporters (v1.2)

A thank-you list the org maintains: sponsors, local businesses and people who helped. It is shown on the giving profile under a heading such as "Thank you to our supporters".

- `PUT /api/organizations/:slug/fundraising` takes `supporters` (the array replaces the whole list; `[]` clears it).
- A non-empty list needs **`supporters_consent_confirmed: true`**: *"Everyone on this list has agreed to be thanked publicly by name."* The server records who confirmed it and when; that record isn't returned publicly. Clearing the list needs no consent.
- **Validation:**
  - names are required, unique and up to 80 characters;
  - `tier` defaults to `supporter`;
  - `recognition` is up to 60 characters;
  - `url` is optional, `https:` only, up to 300 characters.
- **The compliance text rules apply** to `name` and `recognition`. For a non-charity, stale tax wording in either one hides the profile, as with other text.
- **UI:** group by tier. Presenting sponsors get the most prominence, then sponsors, then a compact list of supporters. Show `recognition` under the name, and link the name only when `url` is set (`rel="noopener noreferrer"`, new tab).

### Self-reported totals

The platform cannot see donations, so `raised_cents` and `donor_count` are **entered by the org**.
Whenever you show a total or a progress bar, also show "Reported by <org> · updated <raised_updated_at>".
Don't present it as a live or verified figure.

### Disclosure text

`disclosure` is built by the server. Example for Partner Up (not a registered charity):

> Donations go directly to Partner Up Foundation through Stripe. GrandePrairie.dev does not
> process or hold donations and takes no fee. Partner Up Foundation is a non-profit organization,
> not a registered charity, so donations are not eligible for an official tax receipt.
> Questions: partnerupfdn@gmail.com

Show it verbatim near every donate button and on the campaign page. Don't paraphrase it. The monthly button uses `monthly_disclosure`, because the monthly link can be on a different provider. A campaign's `disclosure` names the campaign's own provider when it has a `donation_url` override.

## Endpoints

### Public

#### `GET /api/organizations/:slug` (existing, extended)
Adds `fundraising: FundraisingProfile | null`. Everything else is unchanged.

#### `GET /api/fundraising`
Directory for a "Give" page.
Query: `q` (search org name/purpose/campaign title, <= 80 chars, optional).
→ `200 FundraisingProfile[]`, only public profiles, sorted by most recently updated campaign and then org name.

#### `GET /api/fundraising/campaigns/:id`
→ `200 FundraisingCampaign`. Draft campaigns and campaigns of non-public orgs are `404` unless the viewer is a manager.

#### `GET /api/fundraising/donate/:orgSlug[?campaign=<id>|?type=monthly]`
If both `type=monthly` and `campaign` are given, `type=monthly` wins. Click counts are approximate (anonymous, not deduplicated).
Logs an anonymous click (org, campaign, day; no IP, no cookie, no user id) and returns
**`302 Location: <url>`**: the campaign override if `campaign` is given and has one, the monthly link for `type=monthly`, otherwise the org's `donation_url`. Returns `404` if the org isn't public (or `type=monthly` with no monthly link).
Use it as a plain `<a href={donate_href} target="_blank" rel="noopener noreferrer">`.
No JS needed, and the destination is never taken from the query string (no open redirect).

### Org managers

All need a session; `403` if the viewer isn't a manager of that org.

#### `GET /api/organizations/:slug/fundraising`
→ `200 FundraisingManageView`. Works even when fundraising is disabled, so managers can prepare before an admin enables it.

#### `PUT /api/organizations/:slug/fundraising`
Body (all optional; omitted fields are kept, `null` clears):
```json
{
  "donation_url": "https://donate.stripe.com/...",
  "monthly_donation_url": "https://donate.stripe.com/...",
  "purpose": "Helps Peace Country residents cover the cost of a qualified service dog.",
  "cost_context": "A qualified service dog can cost $20,000-$50,000.",
  "contact_email": "partnerupfdn@gmail.com",
  "suggested_amounts": [{ "amount_cents": 2500, "label": "..." }],
  "hero_media": { "kind": "video", "url": "https://.../hero.mp4", "poster_url": "https://.../hero.webp",
                  "alt": "A golden retriever in harness waits by a frosted front door at dawn",
                  "credit": "Footage: Partner Up Foundation", "illustrative": false, "captions_url": null },
  "scenes": [{ "media": { "kind": "image", "url": "https://.../paws.webp", "poster_url": null,
                          "alt": "Paws in fresh snow beside a harness", "credit": null,
                          "illustrative": true, "captions_url": null },
               "heading": "A trained service dog changes what's possible.", "body": null }],
  "media_consent_confirmed": true,
  "supporters": [{ "name": "Woody Creek Homes", "tier": "presenting", "recognition": "Presenting sponsor", "url": null }],
  "supporters_consent_confirmed": true
}
```
→ `200 FundraisingManageView`.

Validation (`400 { error }`):
- `donation_url` and `monthly_donation_url` must be `https:`, must not point at grandeprairie.dev, and must be at most 500 characters. `provider` is detected from `donation_url`'s host.
- `monthly_donation_url` is optional. It exists because a Stripe "customers choose what to pay" link cannot recur, so orgs that want monthly giving make a separate recurring Payment Link (or a Zeffy/CanadaHelps monthly form).
- `contact_email` must be a valid email.
- `purpose` is limited to 600 characters and `cost_context` to 300.
- `suggested_amounts` takes 0 to 6 entries; each amount must be between 500 and 10,000,000 cents, with a label of 120 characters or fewer.
- Compliance text rules apply (see below).
- v1.1: `hero_media` (object or `null` to clear) and `scenes` (array replaces the whole list; `[]` clears) follow the media rules above. `media_consent_confirmed: true` is required whenever either field is set to something non-empty.

#### `POST /api/organizations/:slug/fundraising/campaigns`
Body:
```json
{ "title": "...", "summary": "...", "story": "...", "goal_cents": 2500000,
  "donation_url": null, "starts_at": null, "ends_at": "2027-03-31", "status": "draft",
  "cover_media": null, "cover_line": null, "media_consent_confirmed": false }
```
- `title` is required.
- `status` is `draft` or `published`. Publishing requires the org profile to be `public`.
- `donation_url` is an optional per-campaign override and follows the same rules as the profile URL.
- `ends_at`, if given, must be today or later.
- v1.1: `cover_media` follows the media rules, and needs `media_consent_confirmed: true` when it's non-null. `cover_line` is limited to 120 characters and the compliance text rules apply.
→ `201 FundraisingCampaign`.

#### `PATCH /api/fundraising/campaigns/:id`
Status transitions: draft → published needs a public org profile. A campaign that is already published can be edited (and stays published) even while the profile isn't public, though it isn't shown publicly. published → draft, any → closed, and closed → published (reopen, with the same public-profile rule) are all allowed.
Takes the same fields as create, all optional, plus `status: "closed"`, including v1.1's `cover_media` and `cover_line`. → `200 FundraisingCampaign`.

#### `POST /api/fundraising/campaigns/:id/progress`
Body: `{ "raised_cents": 1250000, "donor_count": 48, "note": "Thank you, mystery dinner guests!" }`
- An omitted `donor_count` keeps the current count, and `null` clears it.
- Totals may go down, since a later update can correct an earlier one. Progress can be posted to a campaign in any status.
- Appends to the progress history and updates the campaign total.
- `raised_cents` is between 0 and 100,000,000.
- `note` is optional.
→ `201 FundraisingCampaign`.

### Site admin

#### `PATCH /api/admin/organizations/:id/fundraising`
Body (all optional):
```json
{ "enabled": true, "charity_status": "nonprofit",
  "cra_business_number": null, "charity_verified": false, "ab_cfa_registered": false }
```
- `charity_verified: true` requires `charity_status: "registered_charity"` and a CRA BN in the form `123456789RR0001`. Spaces are removed and letters upper-cased before checking. Sending a non-null BN while the status is anything else is `400`; changing the status away from `registered_charity` clears a stored BN. It stamps `charity_verified_at`. The admin is confirming they checked the CRA List of Charities.
- Changing `charity_status` or the BN clears the verification.
- `enabled: true` is allowed while fields are still missing; the profile simply stays non-public until `missing` is empty.
→ `200 FundraisingManageView`.

## Compliance text rules (server-enforced, mirror them in the UI)

These apply to `purpose`, `cost_context`, suggested-amount labels, campaign `title`, `summary`, `story` and progress `note`, plus (v1.1) media `alt` and `credit`, scene `heading` and `body`, and campaign `cover_line`. A violation returns `400 { error }` with a human-readable message, so show it inline.

Text is normalized first: Unicode NFKC, zero-width characters removed, Unicode dashes folded to `-`, whitespace collapsed.

1. **Raffle and lottery wording is always rejected.** That covers:
   - `raffle` and its stems (`raffling`, `Rafflebox`), `lottery`, `lotto`, `sweepstake(s)` and `bingo`;
   - `50/50`, `50-50` and `50:50`, plus `fifty-fifty` and `fifty/fifty`;
   - `enter to win`, and `chance(s) to/of/at win(ning)`;
   - `prize draw(ing)`, and `draw`/`drawn`/`drawing` near `win`/`winner`/`prize`.
2. **Tax-receipt wording is rejected unless `receipt_eligible`.** That covers:
   - `tax receipt`, `tax-deductible`/`tax deductable`, `tax credit`, `tax-exempt` and `tax-free`;
   - a bare `deductible`;
   - `charitable`, `official`, `donation`, `CRA` or `income tax` receipt;
   - `receipt for tax` and `for tax purposes`.

The patterns target what a careless but honest manager would type. They are a guardrail, not a guarantee.

The UI should never add its own "tax-deductible" or "receipt" copy. Branch on `receipt_eligible`.

If an admin clears charity verification after tax wording was saved, nothing is deleted. Instead the
profile drops out of public view with `missing: ["remove_tax_wording"]`, and any campaign whose
title, summary or story still has that wording stops being public (and its donate link falls back to
the org link) until a manager edits it. In v1.1 the same applies to media text: the profile's hero and
scene text, and a campaign's `cover_line` and cover `alt` and `credit`.

## UI expectations (suggested; Codex owns the design)

- An org detail page (`/orgs/:slug`) with a donate panel when `fundraising` is non-null. The panel shows the purpose, cost context, suggested amounts as outcome tiers (informational), the donate button (`donate_href`, new tab, labelled e.g. "Donate on Stripe ↗"), the disclosure, and active campaigns with self-reported progress.
- A `/give` directory built from `GET /api/fundraising`.
- A campaign page at `/give/:id` built from `GET /api/fundraising/campaigns/:id`.
- A manager editor on the org page when `GET /api/organizations/:slug/fundraising` returns 200. Use `missing[]` to show a setup checklist.
- An admin panel with the fields from the admin PATCH, labelled with a link to the CRA List of Charities: https://apps.cra-arc.gc.ca/ebci/hacc/srch/pub/dsplyBscSrch
- Suggested amounts don't pre-fill the provider's page in v1. Say "you'll choose your amount on <provider_label>".
- v1.1: put the dramatic scene sequence (`hero_media` and `scenes`) on org profiles and campaign pages. Keep `/give` calm, with one `cover_media` per card. `AGENTS.md` asks the community platform for restraint; the full cinematic treatment belongs on an org's own microsite.
- v1.1: drama should come from everyday obstacles and the relief a dog brings, not from pity. Show independence and the community showing up.

## What may still change

- **Stripe research (landed):** it confirms v1. Stripe treats charity-fundraising/crowdfunding
  platforms as restricted (extra due diligence), and only direct charges on the org's own account
  keep money off the platform balance. Pre-filling a Payment Link amount was not verified, so it is
  not in v1. Any later addition will be backwards compatible (new optional fields only).
- **On-site Stripe Connect (v2):** blocked until the owner decides on the FINTRAC question. No v1 field depends on it.
