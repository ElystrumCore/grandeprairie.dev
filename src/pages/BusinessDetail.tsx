import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, Link } from "wouter";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { formatDate } from "@/lib/utils";
import type { BusinessRequest } from "@/lib/types";
import { NOTE_LIMIT, offerStarters, readDraft, readHandoff, saveDraft } from "@/lib/businessOffer";

type Detail = BusinessRequest & { interest_count: number; user_has_interest: boolean };
type Change = "submit" | "withdraw";
class OfferError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export default function BusinessDetail() {
  const { id } = useParams<{ id: string }>();
  return id && /^\d+$/.test(id) ? <RequestDetail key={id} id={id} /> : <p>Request not found.</p>;
}

function RequestDetail({ id }: { id: string }) {
  const { isLoggedIn, isLoading: authLoading, login } = useAuth();
  const queryClient = useQueryClient();
  const url = `/api/business-requests/${id}`;
  const [handoff] = useState(() => readHandoff(window.location.hash));
  const [note, setNote] = useState(() => handoff.note ?? readDraft(id));
  const [message, setMessage] = useState("");
  const [storageWarning, setStorageWarning] = useState(false);
  const [starter, setStarter] = useState("");
  const [expired, setExpired] = useState(false);
  const [closed, setClosed] = useState(false);
  const focusRef = useRef<HTMLHeadingElement>(null);
  const focusAfterLoad = useRef(handoff.focus);
  const templates = offerStarters[id] ?? [];
  const { data: request, isLoading, refetch } = useQuery<Detail>({
    queryKey: [url], refetchOnMount: "always",
  });

  useLayoutEffect(() => {
    if (handoff.note !== null) saveDraft(id, handoff.note);
    if (handoff.focus && window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, [handoff, id]);

  useEffect(() => {
    if (request && focusAfterLoad.current && focusRef.current) {
      focusAfterLoad.current = false;
      focusRef.current.focus();
    }
  }, [request]);

  const update = (value: string) => {
    const next = value.slice(0, NOTE_LIMIT);
    setNote(next);
    setStorageWarning(false);
    setMessage("");
    saveDraft(id, next);
  };
  const signIn = (continueWithoutDraft = false) => {
    if (!saveDraft(id, note) && note && !continueWithoutDraft) {
      setStorageWarning(true);
      return;
    }
    login(`/business/${id}#offer`);
  };
  const patchInterest = (hasInterest: boolean) => {
    queryClient.setQueryData<Detail>([url], old => old ? {
      ...old, user_has_interest: hasInterest,
      interest_count: Math.max(0, old.interest_count + Number(hasInterest) - Number(old.user_has_interest)),
    } : old);
    void queryClient.invalidateQueries({ queryKey: [url] });
  };

  const mutation = useMutation({
    retry: false,
    mutationFn: async (change: Change) => {
      const submitting = change === "submit";
      const res = await fetch(`${url}/interests${submitting ? "" : "/me"}`, {
        method: submitting ? "POST" : "DELETE",
        credentials: "same-origin",
        ...(submitting && { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: note.trim() }) }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new OfferError(res.status, body?.code ?? "", body?.error ?? "");
      }
      const body = await res.json();
      if (body?.success !== true) throw new Error("Offer confirmation missing");
    },
    onSuccess: (_, change) => {
      const sent = change === "submit";
      patchInterest(sent);
      setMessage(sent ? "Your offer was submitted." : "Your offer was withdrawn.");
      setNote(""); setStarter(""); saveDraft(id, "");
    },
    onError: (err, change) => {
      if (err instanceof OfferError && err.status === 401) {
        setExpired(true);
        setMessage("Your session ended. Sign in again to continue.");
      } else if (err instanceof OfferError && (err.status === 410 || err.code === "request_closed" || /closed|completed/i.test(err.message))) {
        setClosed(true);
        setMessage("This request is no longer accepting offers.");
        void refetch();
      } else if (change === "submit" && err instanceof OfferError && err.status === 409 && (err.code === "already_interested" || /already|duplicate/i.test(err.message))) {
        patchInterest(true);
        setMessage("You already have an offer on this request.");
      } else {
        setMessage(`We couldn't confirm your ${change === "submit" ? "offer" : "withdrawal"}. Refresh the request to check its status before trying again.`);
        void refetch();
      }
    },
  });

  if (isLoading) return <div className="p-4 md:p-6 max-w-3xl space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-40 w-full" /></div>;
  if (!request) return <div className="p-4 space-y-3"><p>This request could not be loaded.</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button><Link href="/business">All business requests</Link></div>;

  const isClosed = closed || ["completed", "closed"].includes(request.status);
  const hasOffer = !!request.user_has_interest;
  const needsLogin = !isLoggedIn || expired;
  const pending = mutation.isPending;
  return (
    <div className="p-4 md:p-6 max-w-3xl space-y-6">
      <Link href="/business"><span className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft aria-hidden="true" className="w-4 h-4" /> Back to business requests</span></Link>
      <Card><CardContent className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div><h1 className="text-xl font-display font-bold">{request.business_name}</h1>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {request.category && <Badge variant="secondary" className="text-xs capitalize">{request.category}</Badge>}
              <Badge variant="outline" className="text-xs capitalize">{request.status?.replace(/_/g, " ")}</Badge>
              <span className="text-xs text-muted-foreground">{formatDate(request.created_at)}</span>
            </div>
          </div>
          {request.interest_count > 0 && <span className="text-xs text-muted-foreground">{request.interest_count} interested</span>}
        </div>
        <p className="text-base leading-relaxed">{request.problem}</p>
      </CardContent></Card>
      <section id="offer" aria-labelledby="offer-heading">
        <Card><CardContent className="p-5 space-y-4">
          <h2 id="offer-heading" ref={focusRef} tabIndex={-1} className="text-xl font-display font-semibold">Offer to help</h2>
          {isClosed ? <p>This request is closed to new offers.</p>
            : hasOffer && !needsLogin ? <>
              <p>Your interest is already recorded for this request.</p>
              <Button type="button" variant="outline" disabled={pending} onClick={() => mutation.mutate("withdraw")}>{pending ? "Withdrawing…" : "Withdraw offer"}</Button>
            </> : <>
              <p className="text-sm text-muted-foreground">Tell {request.business_name} what you can contribute and suggest a first step. You can also send an offer without a note.</p>
              {templates.length > 0 && <div className="space-y-1">
                <label htmlFor="offer-starter" className="block text-sm font-semibold">Starting point</label>
                <select id="offer-starter" disabled={pending} value={starter} onChange={event => { const value = event.target.value; setStarter(value); const template = templates.find(t => t.label === value); if (template) update(template.note); }} className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-base">
                  <option value="">Choose a note starter</option>
                  {templates.map(t => <option key={t.label} value={t.label}>{t.label}</option>)}
                </select>
                <p className="text-xs text-muted-foreground">Choosing a starter replaces the note below. You can edit it before sending.</p>
              </div>}
              <div className="space-y-1">
                <label htmlFor="offer-note" className="block text-sm font-semibold">Your note (optional)</label>
                <Textarea id="offer-note" value={note} maxLength={NOTE_LIMIT} disabled={pending} rows={4} onChange={e => update(e.target.value)} />
              </div>
              {needsLogin ?
                <><p className="text-sm text-muted-foreground">Sign in to GrandePrairie.dev to review and submit your offer.</p>
                  <Button type="button" disabled={authLoading || pending} onClick={() => signIn()}>Sign in to offer help</Button>
                </> :
                <Button type="button" disabled={pending || authLoading} onClick={() => mutation.mutate("submit")}>{pending ? "Submitting…" : "Submit offer"}</Button>}
              {storageWarning && <div role="alert" className="space-y-2"><p>This browser cannot keep your draft during sign-in. Copy your note first.</p><Button variant="outline" onClick={() => signIn(true)}>Continue to sign in</Button></div>}
            </>}
          <p role="status" className="text-sm" aria-live="polite">{message}</p>
        </CardContent></Card>
      </section>
    </div>
  );
}
