import { useState, type FormEvent } from "react";
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { DonateLink, Reported } from "@/fundraising/Public";
import { dollars, FundraisingError, request } from "@/fundraising/api";
import type {
  FundraisingCampaign,
  FundraisingProfile,
} from "@/fundraising/types";
import { useAuth } from "@/hooks/useAuth";

export default function Give() {
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const directory = useQuery({
    queryKey: ["fundraising-directory", term],
    queryFn: ({ signal }) =>
      request<FundraisingProfile[]>(
        "/api/fundraising" + (term ? "?q=" + encodeURIComponent(term) : ""),
        { signal },
      ),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    setTerm(search.trim());
  }
  return (
    <div className="give-ui give-page">
      <h1>Give locally</h1>
      <p>Explore organizations raising funds in the Peace Region.</p>
      <form className="give-search" onSubmit={submit}>
        <label>
          Search organizations or campaigns
          <input
            type="search"
            maxLength={80}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button>Search</button>
      </form>
      {directory.isPending ? (
        <p role="status">Loading organizations…</p>
      ) : directory.isError ? (
        <p role="alert">
          Fundraising information is unavailable.{" "}
          <button onClick={() => directory.refetch()}>Try again</button>
        </p>
      ) : directory.data.length === 0 ? (
        <p>
          {term
            ? "No fundraising profiles match your search."
            : "There are no public fundraising profiles yet."}
        </p>
      ) : (
        directory.data.map((profile) => (
          <article className="give-panel" key={profile.organization_id}>
            <h2>
              <Link href={`/orgs/${profile.organization_slug}`}>
                {profile.organization_name}
              </Link>
            </h2>
            <p>{profile.purpose}</p>
            {profile.campaigns.map((c) => (
              <p key={c.id}>
                <Link href={`/give/${c.id}`}>{c.title}</Link>
              </p>
            ))}
            <Link href={`/orgs/${profile.organization_slug}`}>
              View giving options
            </Link>
          </article>
        ))
      )}
    </div>
  );
}

export function CampaignPage() {
  const { id } = useParams<{ id: string }>();
  const { user, isLoading } = useAuth();
  const campaign = useQuery({
    queryKey: ["fundraising-campaign", id, user?.id ?? null],
    enabled: !isLoading,
    queryFn: ({ signal }) =>
      request<FundraisingCampaign>(
        "/api/fundraising/campaigns/" + encodeURIComponent(id),
        { signal },
      ),
    retry: false,
  });
  const c = campaign.data;
  const organization = useQuery({
    queryKey: [`/api/organizations/${c?.organization_slug}`],
    enabled: !!user && c?.status === "published",
    queryFn: ({ signal }) =>
      request<{ fundraising?: FundraisingProfile | null }>(
        `/api/organizations/${encodeURIComponent(c!.organization_slug)}`,
        { signal },
      ),
  });
  const active =
    c?.status === "published" &&
    (!c.ends_at ||
      c.ends_at.slice(0, 10) >= new Date().toISOString().slice(0, 10)) &&
    (!user || !!organization.data?.fundraising);

  return (
    <div className="give-ui give-page">
      <Link href="/give">Back to Give</Link>
      {campaign.isPending ? (
        <p>Loading campaign…</p>
      ) : !c ? (
        <p role="alert">
          {campaign.error instanceof FundraisingError &&
          campaign.error.status === 404
            ? "Campaign not found."
            : "Campaign information is unavailable."}
        </p>
      ) : (
        <>
          <p>
            <Link href={`/orgs/${c.organization_slug}`}>
              {c.organization_name}
            </Link>{" "}
            · {c.status}
          </p>
          <h1>{c.title}</h1>
          <p>{c.summary}</p>
          <p className="give-story">{c.story}</p>
          {c.goal_cents !== null && <p>Goal of {dollars(c.goal_cents)} CAD</p>}
          <Reported
            name={c.organization_name}
            at={c.raised_updated_at}
            raised={c.raised_cents}
            donors={c.donor_count}
          />
          {active ? (
            <DonateLink
              href={c.donate_href}
              slug={c.organization_slug}
              label="Donate to this campaign"
              disclosure={c.disclosure}
            />
          ) : (
            <p className="give-disclosure">{c.disclosure}</p>
          )}
          {!!c.progress.length && (
            <section>
              <h2>Progress updates</h2>
              {c.progress.map((p, i) => (
                <article className="give-entry" key={i}>
                  <Reported
                    name={c.organization_name}
                    at={p.created_at}
                    raised={p.raised_cents}
                    donors={p.donor_count}
                  />
                  {p.note && <p>{p.note}</p>}
                </article>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
