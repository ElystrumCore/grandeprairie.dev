import { Link } from "wouter";
import { displayDate, dollars } from "./api";
import type { FundraisingCampaignSummary, FundraisingProfile } from "./types";
import "./fundraising.css";

export function DonateLink({
  href,
  slug,
  disclosure,
  label,
}: {
  href: string;
  slug: string;
  disclosure: string;
  label: string;
}) {
  const path = "/api/fundraising/donate/" + encodeURIComponent(slug);
  if (
    !disclosure?.trim() ||
    !(
      href === path ||
      (href.startsWith(path + "?") &&
        /^\?(?:type=monthly|campaign=\d+)$/.test(href.slice(path.length)))
    )
  )
    return null;
  return (
    <div className="give-action">
      <a
        className="give-button"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
      >
        {label}
        <span aria-hidden="true"> ↗</span>
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      <p className="give-disclosure">{disclosure}</p>
    </div>
  );
}

export function Reported({
  name,
  at,
  raised,
  donors,
}: {
  name: string;
  at: string | null;
  raised: number;
  donors: number | null;
}) {
  if (!at) return <p>Awaiting the organization’s first progress update.</p>;
  return (
    <div>
      <strong>{dollars(raised)} CAD raised</strong>
      {donors !== null && <> · {donors} donors</>}
      <p className="give-note">
        Reported by {name} · updated {displayDate(at)}
      </p>
    </div>
  );
}

export function CampaignSummary({
  campaign,
  name,
}: {
  campaign: FundraisingCampaignSummary;
  name: string;
}) {
  return (
    <article className="give-entry">
      <h3>
        <Link href={`/give/${campaign.id}`}>{campaign.title}</Link>
      </h3>
      <p>{campaign.summary}</p>
      {campaign.goal_cents !== null && (
        <p>Goal of {dollars(campaign.goal_cents)} CAD</p>
      )}
      <Reported
        name={name}
        at={campaign.raised_updated_at}
        raised={campaign.raised_cents}
        donors={campaign.donor_count}
      />
    </article>
  );
}

export function GivingPanel({ profile }: { profile: FundraisingProfile }) {
  const provider =
    profile.provider === "other"
      ? "the organization’s donation page"
      : profile.provider_label;
  return (
    <section
      className="give-ui give-panel"
      aria-label="Organization fundraising"
    >
      <h2>Support {profile.organization_name}</h2>
      <p>{profile.purpose}</p>
      {profile.cost_context && <p>{profile.cost_context}</p>}
      {!!profile.suggested_amounts.length && (
        <div>
          <h3>What your gift could support</h3>
          <ul>
            {profile.suggested_amounts.map((amount, i) => (
              <li key={i}>
                <strong>{dollars(amount.amount_cents)} CAD</strong> ·{" "}
                {amount.label}
              </li>
            ))}
          </ul>
          <p className="give-note">You’ll choose your amount on {provider}.</p>
        </div>
      )}
      <DonateLink
        href={profile.donate_href}
        slug={profile.organization_slug}
        disclosure={profile.disclosure}
        label={`Donate on ${provider}`}
      />
      {profile.monthly_donate_href && profile.monthly_disclosure && (
        <DonateLink
          href={profile.monthly_donate_href}
          slug={profile.organization_slug}
          disclosure={profile.monthly_disclosure}
          label={
            profile.monthly_provider === "other" || !profile.monthly_provider_label
              ? "Give monthly"
              : `Give monthly on ${profile.monthly_provider_label}`
          }
        />
      )}
      {!!profile.campaigns.length && (
        <div>
          <h3>Current campaigns</h3>
          {profile.campaigns.map((campaign) => (
            <CampaignSummary
              key={campaign.id}
              campaign={campaign}
              name={profile.organization_name}
            />
          ))}
        </div>
      )}
    </section>
  );
}
