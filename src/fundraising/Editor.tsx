import { useRef, useState, type FormEvent, type ReactNode, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import {
  cents,
  checkCopy,
  donationUrl,
  FundraisingError,
  request,
  write,
  todayLocal,
} from "./api";
import type {
  FundraisingCampaign,
  FundraisingManageView,
  SuggestedAmount,
} from "./types";
import "./fundraising.css";

type Manage = FundraisingManageView;
type FormValues = FormData;
const field = (form: FormValues, key: string) =>
  String(form.get(key) ?? "").trim();
const managePath = (state: Manage) =>
  "/api/organizations/" +
  encodeURIComponent(state.organization_slug) +
  "/fundraising";
const campaignPath = (id: number) => "/api/fundraising/campaigns/" + id;
function changes(values: Record<string, unknown>, original: object) {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(Reflect.get(original, key)),
    ),
  );
}

function SaveForm({
  title,
  action,
  children,
  save,
  afterSave,
}: {
  title: string;
  action: string;
  children: ReactNode;
  save: (form: FormValues) => Promise<unknown>;
  afterSave?: () => void;
}) {
  const client = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current) return;
    const values = new FormData(e.currentTarget);
    busy.current = true;
    setPending(true);
    setSuccess(false);
    setError("");
    try {
      await save(values);
      await client.invalidateQueries({
        predicate: (q) => {
          const key = String(q.queryKey[0]);
          return (
            key.startsWith("fundraising-") ||
            key.startsWith("/api/organizations/")
          );
        },
      });
      setSuccess(true);
      afterSave?.();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not save. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <form
      className="give-form"
      aria-label={title}
      onSubmit={submit}
      onChange={() => {
        setSuccess(false);
        setError("");
      }}
    >
      <fieldset disabled={pending}>
        <legend>{title}</legend>
        {children}
        {error && <p role="alert">{error}</p>}
        <button>{pending ? "Saving…" : action}</button>
        {success && <p role="status">Saved.</p>}
      </fieldset>
    </form>
  );
}

function ProfileForm({ state }: { state: Manage }) {
  const [baseline, setBaseline] = useState(state);
  const [rows, setRows] = useState(() =>
    state.suggested_amounts.map((s, i) => ({
      id: i,
      amount: (s.amount_cents / 100).toFixed(2),
      label: s.label,
    })),
  );
  const next = useRef(rows.length);
  async function save(form: FormValues) {
    const amounts: SuggestedAmount[] = rows.map((row) => {
      const amount = cents(row.amount);
      if (
        amount === null ||
        amount < 500 ||
        amount > 10000000 ||
        !row.label.trim()
      )
        throw new Error(
          "Each suggestion needs an outcome and an amount from $5 to $100,000 CAD.",
        );
      return { amount_cents: amount, label: row.label.trim() };
    });
    const purpose = field(form, "purpose"),
      cost = field(form, "cost_context");
    checkCopy(
      [purpose, cost, ...amounts.map((a) => a.label)],
      state.receipt_eligible,
    );
    const patch = changes(
      {
        donation_url: donationUrl(field(form, "donation_url")),
        monthly_donation_url: donationUrl(field(form, "monthly_donation_url")),
        purpose: purpose || null,
        cost_context: cost || null,
        contact_email: field(form, "contact_email") || null,
        suggested_amounts: amounts,
      },
      baseline,
    );
    if (Object.keys(patch).length) {
      await write(managePath(state), "PUT", patch);
      setBaseline({ ...baseline, ...patch });
    }
  }
  return (
    <SaveForm title="Giving profile" action="Save giving profile" save={save}>
      <label>
        Organization donation page
        <input
          name="donation_url"
          type="url"
          maxLength={500}
          defaultValue={baseline.donation_url ?? ""}
        />
      </label>
      <p className="give-note">
        Need a donation page? Create a Payment Link in your organization’s own
        Stripe account and choose “customers choose what to pay”.
      </p>
      <label>
        Monthly giving page (optional)
        <input
          name="monthly_donation_url"
          type="url"
          maxLength={500}
          defaultValue={baseline.monthly_donation_url ?? ""}
        />
      </label>
      <label>
        What donations pay for
        <textarea
          name="purpose"
          maxLength={600}
          defaultValue={baseline.purpose ?? ""}
        />
      </label>
      <label>
        Cost context
        <textarea
          name="cost_context"
          maxLength={300}
          defaultValue={baseline.cost_context ?? ""}
        />
      </label>
      <label>
        Contact email
        <input
          name="contact_email"
          type="email"
          defaultValue={baseline.contact_email ?? ""}
        />
      </label>
      <h4>Suggested gifts</h4>
      {rows.map((row, i) => (
        <div className="give-tier" key={row.id}>
          <label>
            Gift {i + 1} (CAD)
            <input
              type="number"
              required
              min="5"
              max="100000"
              step=".01"
              value={row.amount}
              onChange={(e) =>
                setRows(
                  rows.map((r) =>
                    r.id === row.id ? { ...r, amount: e.target.value } : r,
                  ),
                )
              }
            />
          </label>
          <label>
            What gift {i + 1} pays for
            <input
              required
              maxLength={120}
              value={row.label}
              onChange={(e) =>
                setRows(
                  rows.map((r) =>
                    r.id === row.id ? { ...r, label: e.target.value } : r,
                  ),
                )
              }
            />
          </label>
          <button
            type="button"
            onClick={() => setRows(rows.filter((r) => r.id !== row.id))}
          >
            Remove gift {i + 1}
          </button>
        </div>
      ))}
      {rows.length < 6 && (
        <button
          type="button"
          onClick={() =>
            setRows([...rows, { id: next.current++, amount: "", label: "" }])
          }
        >
          Add suggested gift
        </button>
      )}
    </SaveForm>
  );
}

function AdminForm({ state, onSaved }: { state: Manage; onSaved?: () => void }) {
  async function save(form: FormValues) {
    const status = field(form, "charity_status"),
      bn = field(form, "cra_business_number") || null;
    const verify = form.has("verify"),
      clear = form.has("clear");
    if (verify && clear)
      throw new Error("Choose either verification or removal.");
    if (
      verify &&
      (status !== "registered_charity" ||
        !/^\d{9}RR\d{4}$/.test((bn ?? "").replace(/\s+/g, "").toUpperCase()))
    )
      throw new Error(
        "Verification requires registered charity status and a CRA number such as 123456789RR0001.",
      );
    const patch = changes(
      {
        enabled: form.has("enabled"),
        charity_status: status,
        cra_business_number: bn,
        ab_cfa_registered: form.has("ab_cfa_registered"),
      },
      state,
    );
    if (verify || clear) patch.charity_verified = verify;
    if (Object.keys(patch).length)
      await write(
        "/api/admin/organizations/" + state.organization_id + "/fundraising",
        "PATCH",
        patch,
      );
  }
  return (
    <SaveForm
      title="Site administrator settings"
      action="Save administrator settings"
      save={save}
      afterSave={onSaved}
    >
      <label>
        <input type="checkbox" name="enabled" defaultChecked={state.enabled} />{" "}
        Enable fundraising
      </label>
      <label>
        Charity status
        <select
          aria-label="Charity status"
          name="charity_status"
          defaultValue={state.charity_status}
        >
          <option value="unknown">Unknown</option>
          <option value="nonprofit">Nonprofit</option>
          <option value="registered_charity">Registered charity</option>
        </select>
      </label>
      <label>
        CRA business number
        <input
          name="cra_business_number"
          defaultValue={state.cra_business_number ?? ""}
        />
      </label>
      <a
        href="https://apps.cra-arc.gc.ca/ebci/hacc/srch/pub/dsplyBscSrch"
        target="_blank"
        rel="noopener noreferrer"
      >
        Check the CRA List of Charities
      </a>
      <p>CRA verification: {state.charity_verified_at ?? "Unverified"}</p>
      <label>
        <input type="checkbox" name="verify" /> I checked the current CRA
        listing and verify this registration.
      </label>
      {state.charity_verified_at && (
        <label>
          <input type="checkbox" name="clear" /> Remove existing verification
        </label>
      )}
      <label>
        <input
          type="checkbox"
          name="ab_cfa_registered"
          defaultChecked={state.ab_cfa_registered}
        />{" "}
        Alberta fundraising registration recorded
      </label>
    </SaveForm>
  );
}

function CampaignForm({
  state,
  campaign: initialCampaign,
  onCreated,
}: {
  state: Manage;
  campaign?: FundraisingCampaign;
  onCreated?: (id: number) => void;
}) {
  const [campaign, setCampaign] = useState(initialCampaign);
  const [urlRevision, setUrlRevision] = useState(0);
  async function save(form: FormValues) {
    const title = field(form, "title"),
      summary = field(form, "summary"),
      story = field(form, "story");
    if (!title) throw new Error("Enter a campaign title.");
    checkCopy([title, summary, story], state.receipt_eligible);
    const dates = {
      starts_at: field(form, "starts_at") || null,
      ends_at: field(form, "ends_at") || null,
    };
    const status = field(form, "status"),
      goal = cents(field(form, "goal"));
    const values = {
      title,
      summary,
      story,
      status,
      goal_cents: goal,
      ...dates,
    };
    const patch = campaign
      ? changes(values, {
          ...campaign,
          starts_at: campaign.starts_at?.slice(0, 10) ?? null,
          ends_at: campaign.ends_at?.slice(0, 10) ?? null,
        })
      : { ...values };
    if (
      patch.ends_at &&
      dates.ends_at &&
      dates.ends_at < todayLocal()
    )
      throw new Error("Choose today or a later end date.");
    if (dates.starts_at && dates.ends_at && dates.starts_at > dates.ends_at)
      throw new Error("The end date must be on or after the start date.");
    const override = field(form, "override");
    if (override && form.has("clear_override"))
      throw new Error(
        "Choose either a replacement donation page or the organization’s default page.",
      );
    const body: Record<string, unknown> = { ...patch };
    if (override || form.has("clear_override"))
      body.donation_url = donationUrl(override);
    if (!Object.keys(body).length) return;
    const updated = await write<FundraisingCampaign>(
      campaign ? campaignPath(campaign.id) : managePath(state) + "/campaigns",
      campaign ? "PATCH" : "POST",
      body,
    );
    if (campaign) {
      // The server's response carries fields the patch doesn't (e.g. donation_url).
      setCampaign(updated);
      setUrlRevision((value) => value + 1);
    } else {
      onCreated?.(updated.id);
    }
  }
  return (
    <SaveForm
      title={campaign ? "Edit campaign" : "Create campaign"}
      action={campaign ? "Save campaign" : "Create campaign"}
      save={save}
    >
      <label>
        Title
        <input
          name="title"
          required
          maxLength={100}
          defaultValue={campaign?.title}
        />
      </label>
      <label>
        Summary
        <textarea
          name="summary"
          maxLength={280}
          defaultValue={campaign?.summary}
        />
      </label>
      <label>
        Campaign story
        <textarea
          name="story"
          maxLength={4000}
          defaultValue={campaign?.story}
        />
      </label>
      <label>
        Goal in CAD
        <input
          name="goal"
          type="number"
          min="1"
          max="1000000"
          step=".01"
          defaultValue={
            campaign?.goal_cents != null
              ? (campaign.goal_cents / 100).toFixed(2)
              : ""
          }
        />
      </label>
      <label>
        Start date
        <input
          type="date"
          name="starts_at"
          defaultValue={campaign?.starts_at?.slice(0, 10)}
        />
      </label>
      <label>
        End date
        <input
          type="date"
          name="ends_at"
          defaultValue={campaign?.ends_at?.slice(0, 10)}
        />
      </label>
      <label>
        {campaign
          ? "Replace campaign donation page (leave blank to keep)"
          : "Campaign donation page (optional)"}
        <input key={urlRevision} type="url" maxLength={500} name="override" />
      </label>
      {campaign && (
        <p className="give-note">
          Donate button currently goes to:{" "}
          {campaign.donation_url ?? "the organization’s default donation page"}
        </p>
      )}
      {campaign && (
        <label>
          <input key={urlRevision} type="checkbox" name="clear_override" /> Use
          the organization’s default donation page
        </label>
      )}
      <label>
        Publication status
        <select
          aria-label="Publication status"
          name="status"
          defaultValue={campaign?.status ?? "draft"}
        >
          <option value="draft">Draft</option>
          <option
            disabled={!state.public && campaign?.status !== "published"}
            value="published"
          >
            Published
          </option>
          {campaign && <option value="closed">Closed</option>}
        </select>
      </label>
    </SaveForm>
  );
}

function ExistingCampaign({
  id,
  state,
  userId,
}: {
  id: number;
  state: Manage;
  userId: number;
}) {
  const [revision, setRevision] = useState(0);
  const query = useQuery({
    queryKey: ["fundraising-campaign", String(id), userId],
    queryFn: ({ signal }) =>
      request<FundraisingCampaign>(campaignPath(id), { signal }),
  });
  if (!query.data)
    return (
      <p>
        {query.isPending ? "Loading campaign…" : "Could not load campaign."}
      </p>
    );
  const campaign = query.data;
  async function progress(form: FormValues) {
    const raised = cents(field(form, "raised")),
      note = field(form, "note"),
      count = field(form, "donors");
    if (raised === null || raised < 0 || raised > 100000000)
      throw new Error("Enter a total from $0 to $1,000,000 CAD.");
    if (count && (!/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))))
      throw new Error("Enter a whole donor count.");
    checkCopy([note], state.receipt_eligible);
    await write(campaignPath(id) + "/progress", "POST", {
      raised_cents: raised,
      donor_count: count ? Number(count) : null,
      note: note || null,
    });
  }
  return (
    <>
      <CampaignForm campaign={campaign} state={state} />
      <SaveForm
        key={revision}
        title="Report campaign progress"
        action="Post progress update"
        save={progress}
        afterSave={() => setRevision((r) => r + 1)}
      >
        <label>
          New cumulative total in CAD
          <input
            required
            type="number"
            step=".01"
            name="raised"
            min="0"
            max="1000000"
          />
        </label>
        <label>
          Donor count (optional)
          <input type="number" step="1" min="0" max="1000000" name="donors" />
        </label>
        <label>
          Update note
          <textarea name="note" maxLength={280} />
        </label>
      </SaveForm>
      {revision > 0 && <p role="status">Progress update posted.</p>}
    </>
  );
}

export default function Editor({ slug }: { slug: string }) {
  const { user } = useAuth();
  const [selected, setSelected] = useState<number | null>(null);
  // Forms that remount after saving (admin, new campaign) report success here instead.
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const manager = useQuery({
    queryKey: ["fundraising-manager", slug, user?.id],
    enabled: !!user,
    retry: false,
    queryFn: ({ signal }) =>
      request<Manage>(
        "/api/organizations/" + encodeURIComponent(slug) + "/fundraising",
        { signal },
      ),
  });
  if (!user || manager.isPending) return null;
  if (manager.isError) {
    if (
      manager.error instanceof FundraisingError &&
      [401, 403, 404].includes(manager.error.status)
    )
      return null;
    return (
      <p>
        Fundraising settings are unavailable.{" "}
        <button onClick={() => manager.refetch()}>Retry</button>
      </p>
    );
  }
  const state = manager.data;
  return (
    <details className="give-ui give-panel">
      <summary>Manage fundraising</summary>
      <p>
        {state.public ? "Public giving profile" : "Giving profile is private"}
      </p>
      {!!state.missing.length && (
        <p>
          Needed before launch:{" "}
          {state.missing.map((m) => m.replaceAll("_", " ")).join(", ")}.
        </p>
      )}
      <p>{state.click_count_30d} donation-link clicks in the last 30 days.</p>
      {notice && <p role="status">{notice}</p>}
      <ProfileForm state={state} />
      {state.viewer_is_admin && (
        <AdminForm
          key={[
            state.charity_verified_at,
            state.cra_business_number,
            state.charity_status,
            state.enabled,
            state.ab_cfa_registered,
          ].join("/")}
          state={state}
          onSaved={() => setNotice("Administrator settings saved.")}
        />
      )}
      <label>
        Choose campaign
        <select
          aria-label="Choose campaign"
          value={selected ?? ""}
          onChange={(e) => {
            setNotice("");
            setSelected(e.target.value ? Number(e.target.value) : null);
          }}
        >
          <option value="">New campaign</option>
          {state.campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title} ({c.status}
              {c.hidden_reason ? ", hidden: remove tax wording" : ""})
            </option>
          ))}
        </select>
      </label>
      {selected === null ? (
        <CampaignForm
          state={state}
          onCreated={(id) => {
            setSelected(id);
            setNotice("Campaign created.");
          }}
        />
      ) : (
        <ExistingCampaign
          key={selected}
          id={selected}
          state={state}
          userId={user.id}
        />
      )}
    </details>
  );
}
