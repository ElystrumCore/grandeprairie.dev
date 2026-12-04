"""End-to-end checks for the fundraising API (docs/fundraising-api.md).

Run through scripts/fundraising-e2e.sh, which builds the site, seeds a throwaway LOCAL D1/KV
state and serves it with `wrangler pages dev` on 127.0.0.1:8788. Never point this at production.
"""
import http.client
import json
import sys

HOST, PORT = "127.0.0.1", 8788
SLUG = "partner-up-foundation"
results = []


def call(method, path, body=None, who=None):
    conn = http.client.HTTPConnection(HOST, PORT, timeout=15)
    headers = {"Content-Type": "application/json"}
    if who:
        headers["Cookie"] = f"gp-session={who}"
    conn.request(method, path, body=json.dumps(body) if body is not None else None, headers=headers)
    resp = conn.getresponse()
    raw = resp.read().decode()
    try:
        data = json.loads(raw)
    except ValueError:
        data = raw
    return resp.status, data, dict(resp.getheaders())


def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  -> {detail}"))


# --- permissions before setup
s, d, _ = call("GET", f"/api/organizations/{SLUG}/fundraising")
check("manage view needs login", s == 401, s)
s, d, _ = call("GET", f"/api/organizations/{SLUG}/fundraising", who="stranger")
check("non-member forbidden", s == 403, s)
s, d, _ = call("GET", f"/api/organizations/{SLUG}/fundraising", who="member")
check("member can open manage view", s == 200 and d["public"] is False, d)
check("missing lists all blockers", s == 200 and set(d["missing"]) == {"enabled", "donation_url", "purpose", "contact_email", "charity_status"}, d)

# --- validation and compliance
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"donation_url": "http://donate.stripe.com/x"}, who="member")
check("rejects non-https donation url", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"donation_url": "https://grandeprairie.dev/donate"}, who="member")
check("rejects own-domain donation url", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": "Buy tickets for our 50/50 draw!"}, who="member")
check("rejects 50/50 wording", s == 400 and "AGLC" in d.get("error", ""), d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": "Enter the raffle to support service dogs"}, who="member")
check("rejects raffle wording", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": "All gifts are tax-deductible."}, who="member")
check("rejects tax wording for non-charity", s == 400 and "registered charity" in d.get("error", ""), d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"contact_email": "not-an-email"}, who="member")
check("rejects bad email", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"suggested_amounts": [{"amount_cents": 100, "label": "x"}]}, who="member")
check("rejects amount below $5", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"suggested_amounts": [{"amount_cents": 2500.5, "label": "x"}]}, who="member")
check("rejects fractional cents", s == 400, d)

# --- member fills in profile
profile = {
    "donation_url": "https://donate.stripe.com/test_abc123",
    "monthly_donation_url": "https://buy.stripe.com/test_monthly",
    "purpose": "Helps Peace Country residents cover the cost of a qualified service dog.",
    "cost_context": "A qualified service dog can cost $20,000-$50,000.",
    "contact_email": "PartnerUpFdn@Gmail.com",
    "suggested_amounts": [{"amount_cents": 2500, "label": "A therapy-dog visit"}, {"amount_cents": 10000, "label": "Part of an assessment fee"}],
}
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", profile, who="member")
check("member saves profile", s == 200 and d["provider"] == "stripe" and d["contact_email"] == "partnerupfdn@gmail.com", d)
check("still not public (admin steps)", s == 200 and set(d["missing"]) == {"enabled", "charity_status"}, d)
check("member is not admin", s == 200 and d["viewer_is_admin"] is False, d)

s, d, _ = call("GET", f"/api/organizations/{SLUG}")
check("org detail fundraising null before enabled", s == 200 and d["fundraising"] is None, d)
s, d, _ = call("GET", f"/api/fundraising/donate/{SLUG}")
check("redirect 404 before public", s == 404, s)

# --- admin endpoint
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
org_id = d["id"]
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"enabled": True}, who="member")
check("member cannot use admin endpoint", s == 403, s)
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "nonprofit", "charity_verified": True}, who="admin")
check("cannot verify a nonprofit", s == 400, d)
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"enabled": True, "charity_status": "nonprofit"}, who="admin")
check("admin enables as nonprofit -> public", s == 200 and d["public"] is True and d["missing"] == [] and d["receipt_eligible"] is False, d)
check("admin enable kept member fields", s == 200 and d["donation_url"] == profile["donation_url"], d)

# --- public views
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
f = d.get("fundraising") or {}
check("org detail has fundraising", s == 200 and f.get("donate_href") == f"/api/fundraising/donate/{SLUG}", d)
check("monthly href present", f.get("monthly_donate_href") == f"/api/fundraising/donate/{SLUG}?type=monthly", f)
check("disclosure says not a registered charity", "not a registered charity" in f.get("disclosure", "") and "takes no fee" in f.get("disclosure", ""), f.get("disclosure"))
check("no BN exposed for non-charity", f.get("cra_business_number") is None and f.get("receipt_eligible") is False, f)
check("provider label Stripe", f.get("provider_label") == "Stripe", f)
s, d, _ = call("GET", "/api/fundraising")
check("directory lists org", s == 200 and len(d) == 1 and d[0]["organization_slug"] == SLUG, d)
s, d, _ = call("GET", "/api/fundraising?q=service%20dog")
check("directory search by purpose", s == 200 and len(d) == 1, d)
s, d, _ = call("GET", "/api/fundraising?q=zzzz")
check("directory search no match", s == 200 and d == [], d)

# --- redirect
s, d, h = call("GET", f"/api/fundraising/donate/{SLUG}")
check("donate redirects to org link", s == 302 and h.get("Location") == profile["donation_url"], (s, h))
s, d, h = call("GET", f"/api/fundraising/donate/{SLUG}?type=monthly")
check("monthly redirects to monthly link", s == 302 and h.get("Location") == profile["monthly_donation_url"], (s, h))
s, d, h = call("GET", f"/api/fundraising/donate/{SLUG}?campaign=99999")
check("unknown campaign falls back to org link", s == 302 and h.get("Location") == profile["donation_url"], (s, h))
s, d, h = call("GET", f"/api/fundraising/donate/{SLUG}?url=https://evil.example")
check("query string cannot set destination", s == 302 and h.get("Location") == profile["donation_url"], (s, h))

# --- campaigns
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Win a prize in our draw"}, who="member")
check("campaign rejects prize draw wording", s == 400, d)
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "x", "ends_at": "2020-01-01"}, who="member")
check("campaign rejects past end date", s == 400, d)
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "x", "status": "closed"}, who="member")
check("campaign create rejects closed status", s == 400, d)
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"summary": "no title"}, who="member")
check("campaign requires title", s == 400, d)
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "x"}, who="stranger")
check("stranger cannot create campaign", s == 403, s)
camp = {"title": "Help Sam get a service dog", "summary": "Sam needs a qualified service dog.", "story": "Line one\nLine two",
        "goal_cents": 2500000, "ends_at": "2027-03-31", "donation_url": "https://www.zeffy.com/en-CA/donation-form/sam"}
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", camp, who="member")
check("member creates draft campaign", s == 201 and d["status"] == "draft" and d["raised_cents"] == 0, d)
cid = d.get("id")
s, d, _ = call("GET", f"/api/fundraising/campaigns/{cid}")
check("draft hidden from public", s == 404, s)
s, d, _ = call("GET", f"/api/fundraising/campaigns/{cid}", who="member")
check("draft visible to manager", s == 200 and d["story"] == camp["story"], d)
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
check("draft not in public profile", s == 200 and d["fundraising"]["campaigns"] == [], d["fundraising"])
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{cid}", {"status": "published"}, who="member")
check("member publishes campaign", s == 200 and d["status"] == "published", d)
check("campaign disclosure names its provider", "through Zeffy" in d.get("disclosure", ""), d.get("disclosure"))
s, d, _ = call("GET", f"/api/fundraising/campaigns/{cid}")
check("published campaign public", s == 200 and d["organization_name"] == "Partner Up Foundation", d)
s, d, h = call("GET", f"/api/fundraising/donate/{SLUG}?campaign={cid}")
check("campaign redirect uses campaign url", s == 302 and h.get("Location") == camp["donation_url"], (s, h))
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{cid}", {"starts_at": "2027-04-01"}, who="member")
check("rejects start after end", s == 400, d)
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{cid}", {"title": None}, who="member")
check("cannot clear title", s == 400, d)

# --- progress
s, d, _ = call("POST", f"/api/fundraising/campaigns/{cid}/progress", {"raised_cents": -5}, who="member")
check("progress rejects negative", s == 400, d)
s, d, _ = call("POST", f"/api/fundraising/campaigns/{cid}/progress", {"raised_cents": 1000, "note": "Thanks! Your tax receipt is coming"}, who="member")
check("progress note rejects tax wording", s == 400, d)
s, d, _ = call("POST", f"/api/fundraising/campaigns/{cid}/progress", {"raised_cents": 1250000, "donor_count": 48, "note": "Thank you, mystery dinner guests!"}, who="member")
check("progress update recorded", s == 201 and d["raised_cents"] == 1250000 and d["donor_count"] == 48 and d["raised_updated_at"] and len(d["progress"]) == 1, d)
s, d, _ = call("POST", f"/api/fundraising/campaigns/{cid}/progress", {"raised_cents": 1300000}, who="stranger")
check("stranger cannot post progress", s == 403, s)

s, d, _ = call("GET", f"/api/organizations/{SLUG}")
cs = d["fundraising"]["campaigns"]
check("public profile shows campaign with total", len(cs) == 1 and cs[0]["raised_cents"] == 1250000 and cs[0]["donate_href"].endswith(f"?campaign={cid}"), cs)

# --- close campaign
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{cid}", {"status": "closed"}, who="member")
check("close campaign", s == 200 and d["status"] == "closed", d)
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
check("closed campaign leaves active list", d["fundraising"]["campaigns"] == [], d["fundraising"])
s, d, _ = call("GET", f"/api/fundraising/campaigns/{cid}")
check("closed campaign still readable", s == 200, s)
s, d, h = call("GET", f"/api/fundraising/donate/{SLUG}?campaign={cid}")
check("closed campaign redirect falls back to org link", s == 302 and h.get("Location") == profile["donation_url"], (s, h))

# --- clicks
s, d, _ = call("GET", f"/api/organizations/{SLUG}/fundraising", who="member")
check("click count recorded", s == 200 and d["click_count_30d"] >= 6, d.get("click_count_30d"))

# --- registered charity path
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "registered_charity", "cra_business_number": "12345", "charity_verified": True}, who="admin")
check("rejects malformed BN", s == 400, d)
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "registered_charity", "cra_business_number": "123456789 rr 0001", "charity_verified": True}, who="admin")
check("verifies registered charity", s == 200 and d["receipt_eligible"] is True and d["cra_business_number"] == "123456789RR0001" and d["charity_verified_at"], d)
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
f = d["fundraising"]
check("receipt-eligible disclosure + BN public", f["receipt_eligible"] is True and f["cra_business_number"] == "123456789RR0001" and "registered charity (CRA registration" in f["disclosure"], f)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": "Official tax receipts are issued for gifts over $20."}, who="member")
check("tax wording allowed once verified", s == 200, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": "Join our raffle"}, who="member")
check("raffle still rejected for charity", s == 400, d)
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Receipted spring appeal", "story": "Every gift gets a charitable receipt.", "status": "published"}, who="member")
check("charity can publish campaign with receipt wording", s == 201, d)
taxcid = d.get("id")
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"cra_business_number": "987654321RR0001"}, who="admin")
check("changing BN clears verification", s == 200 and d["receipt_eligible"] is False and d["charity_verified_at"] is None, d)
check("stale tax wording blocks public", s == 200 and d["public"] is False and "remove_tax_wording" in d["missing"], d)
s, d, _ = call("GET", "/api/fundraising")
check("stale-wording org leaves directory", d == [], d)
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
check("stale-wording org detail fundraising null", d["fundraising"] is None, d.get("fundraising"))
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": "Helps Peace Country residents cover the cost of a qualified service dog."}, who="member")
check("fixing purpose restores public", s == 200 and d["public"] is True, d)
s, d, _ = call("GET", f"/api/fundraising/campaigns/{taxcid}")
check("stale-wording campaign hidden from public", s == 404, s)
s, d, _ = call("GET", f"/api/fundraising/campaigns/{taxcid}", who="member")
check("stale-wording campaign visible to manager", s == 200, s)
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
check("stale-wording campaign not listed", all(c["id"] != taxcid for c in d["fundraising"]["campaigns"]), d["fundraising"]["campaigns"])
s, d, h = call("GET", f"/api/fundraising/donate/{SLUG}?campaign={taxcid}")
check("stale-wording campaign redirect falls back", s == 302 and h.get("Location") == profile["donation_url"], (s, h))
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{taxcid}", {"story": "Every gift helps."}, who="member")
check("fixing campaign story", s == 200, d)
s, d, _ = call("GET", f"/api/fundraising/campaigns/{taxcid}")
check("fixed campaign public again", s == 200, s)
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"enabled": False}, who="admin")
check("admin disables", s == 200 and d["public"] is False, d)
s, d, _ = call("GET", "/api/fundraising")
check("disabled org leaves directory", d == [], d)

# --- v1.1 media
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"enabled": True, "charity_status": "nonprofit"}, who="admin")
check("re-enable for media tests", s == 200 and d["public"] is True, d)
HERO = {"kind": "video", "url": "https://media.example.org/hero.mp4", "poster_url": "https://media.example.org/hero.webp",
        "alt": "A retriever in harness waits by a frosted front door at dawn", "credit": "Footage: Partner Up Foundation",
        "illustrative": False, "captions_url": None}
SCENE_IMG = {"kind": "image", "url": "https://media.example.org/paws.webp?v=2", "alt": "Paws in fresh snow beside a harness",
             "credit": "Photo: Pexels", "illustrative": True}
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": HERO}, who="member")
check("media write requires consent", s == 400 and "media_consent_confirmed" in d.get("error", ""), d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**HERO, "poster_url": None}, "media_consent_confirmed": True}, who="member")
check("video requires poster", s == 400 and "poster" in d.get("error", ""), d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**HERO, "url": "http://media.example.org/hero.mp4"}, "media_consent_confirmed": True}, who="member")
check("media requires https", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**HERO, "url": "https://media.example.org/hero.mov"}, "media_consent_confirmed": True}, who="member")
check("video extension checked", s == 400 and ".mp4" in d.get("error", ""), d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**HERO, "alt": "  "}, "media_consent_confirmed": True}, who="member")
check("alt required", s == 400 and "alt" in d.get("error", ""), d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**SCENE_IMG, "poster_url": "https://media.example.org/x.webp"}, "media_consent_confirmed": True}, who="member")
check("image rejects poster", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**SCENE_IMG, "captions_url": "https://media.example.org/x.vtt"}, "media_consent_confirmed": True}, who="member")
check("image rejects captions", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**HERO, "captions_url": "https://media.example.org/x.srt"}, "media_consent_confirmed": True}, who="member")
check("captions must be vtt", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**HERO, "alt": "Win a prize in our raffle draw"}, "media_consent_confirmed": True}, who="member")
check("media alt raffle wording rejected", s == 400 and "AGLC" in d.get("error", ""), d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**HERO, "illustrative": "yes"}, "media_consent_confirmed": True}, who="member")
check("illustrative must be boolean", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"scenes": [{"media": SCENE_IMG, "heading": "x"}] * 6, "media_consent_confirmed": True}, who="member")
check("at most 5 scenes", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"scenes": [{"media": SCENE_IMG, "heading": "Every gift is tax-deductible"}], "media_consent_confirmed": True}, who="member")
check("scene heading tax wording rejected", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"scenes": [{"heading": "No media"}], "media_consent_confirmed": True}, who="member")
check("scene requires media", s == 400, d)
scenes = [{"media": SCENE_IMG, "heading": "A trained service dog changes what's possible.", "body": None},
          {"media": HERO, "heading": "Some days, the front door is the hardest part.", "body": "Then there's a partner at your side."}]
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": HERO, "scenes": scenes, "media_consent_confirmed": True}, who="member")
check("hero + scenes saved", s == 200 and d["hero_media"]["kind"] == "video" and len(d["scenes"]) == 2, d)
check("image normalized (poster/captions null, illustrative kept)", s == 200 and d["scenes"][0]["media"]["poster_url"] is None and d["scenes"][0]["media"]["illustrative"] is True and d["scenes"][0]["media"]["captions_url"] is None, d.get("scenes"))
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
f = d["fundraising"]
check("public profile has hero + scenes", f["hero_media"]["url"] == HERO["url"] and f["scenes"][1]["heading"].startswith("Some days"), f)
check("consent record not public", "media_consent_by" not in json.dumps(f) and "media_consent_at" not in json.dumps(f), list(f))
s, d, _ = call("GET", "/api/fundraising")
check("directory has hero media", d and d[0]["hero_media"] is not None and len(d[0]["scenes"]) == 2, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": None, "scenes": []}, who="member")
check("clearing media needs no consent", s == 200 and d["hero_media"] is None and d["scenes"] == [], d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": HERO, "media_consent_confirmed": True}, who="stranger")
check("stranger cannot set media", s == 403, s)

COVER = {"kind": "image", "url": "https://media.example.org/sam-cover.jpg", "alt": "A dog leans into its handler on a park bench", "illustrative": True, "credit": "Photo: Unsplash"}
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Spring fund", "cover_media": COVER}, who="member")
check("campaign cover requires consent", s == 400, d)
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Spring fund", "cover_line": "Join the 50/50 draw", "status": "published"}, who="member")
check("cover line raffle wording rejected", s == 400, d)
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Spring fund", "cover_media": COVER, "cover_line": "Every partnership starts with one neighbour.", "media_consent_confirmed": True, "status": "published"}, who="member")
check("campaign with cover created", s == 201 and d["cover_media"]["url"] == COVER["url"] and d["cover_line"].startswith("Every"), d)
mcid = d.get("id")
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
summ = [c for c in d["fundraising"]["campaigns"] if c["id"] == mcid]
check("campaign summary carries cover", summ and summ[0]["cover_media"]["alt"] == COVER["alt"], summ)
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{mcid}", {"cover_media": {**COVER, "url": "https://media.example.org/new.png"}}, who="member")
check("patch cover requires consent", s == 400, d)
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{mcid}", {"cover_media": {**COVER, "url": "https://media.example.org/new.png"}, "media_consent_confirmed": True}, who="member")
check("patch cover with consent", s == 200 and d["cover_media"]["url"].endswith("new.png"), d)
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{mcid}", {"cover_media": None, "cover_line": None}, who="member")
check("clear cover without consent", s == 200 and d["cover_media"] is None and d["cover_line"] is None, d)

# stale tax wording in media text after verification is cleared
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "registered_charity", "cra_business_number": "123456789RR0001", "charity_verified": True}, who="admin")
check("re-verify charity", s == 200 and d["receipt_eligible"] is True, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": {**HERO, "credit": "Footage courtesy of donors who received a tax receipt"}, "media_consent_confirmed": True}, who="member")
check("charity may use receipt wording in media", s == 200, d)
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{mcid}", {"cover_line": "Gifts earn a charitable receipt."}, who="member")
check("charity may use receipt wording in cover line", s == 200, d)
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "nonprofit"}, who="admin")
check("stale media wording blocks public", s == 200 and "remove_tax_wording" in d["missing"], d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"hero_media": None}, who="member")
check("clearing stale hero restores public", s == 200 and d["public"] is True, d)
s, d, _ = call("GET", f"/api/fundraising/campaigns/{mcid}")
check("stale cover line hides campaign", s == 404, s)
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{mcid}", {"cover_line": "Every partnership starts with one neighbour."}, who="member")
s, d, _ = call("GET", f"/api/fundraising/campaigns/{mcid}")
check("fixed cover line shows campaign", s == 200, s)

# --- review cycle: gap analysis + fixes
import datetime, zoneinfo
TODAY_LOCAL = datetime.datetime.now(zoneinfo.ZoneInfo("America/Edmonton")).date().isoformat()

def raw_call(method, path, body, ctype, who=None):
    conn = http.client.HTTPConnection(HOST, PORT, timeout=15)
    headers = {"Content-Type": ctype}
    if who:
        headers["Cookie"] = f"gp-session={who}"
    conn.request(method, path, body=body, headers=headers)
    resp = conn.getresponse()
    return resp.status, resp.read().decode()

s, _ = raw_call("PUT", f"/api/organizations/{SLUG}/fundraising", json.dumps({"purpose": "x"}), "text/plain", who="member")
check("writes require JSON content type", s == 400, s)
s, _ = raw_call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", "title=x", "application/x-www-form-urlencoded", who="member")
check("form-encoded campaign create rejected", s == 400, s)

for text in ["Buy a 50-50 ticket", "Raffling off a quad", "Prize drawing at the dinner", "Enter to win a truck",
             "r​affle tickets", "50‑50 draw", "chance to win big", "Lotto night", "Bingo fundraiser"]:
    s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": text}, who="member")
    check(f"raffle variant rejected: {text!r}", s == 400, (s, d))
for text in ["Your gift is fully deductible", "Get an official donation receipt", "tax‑deductible gifts",
             "deductible for tax purposes", "CRA receipt available", "Tax-exempt donation"]:
    s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": text}, who="member")
    check(f"tax variant rejected for non-charity: {text!r}", s == 400, (s, d))
for text in ["We draw on volunteers from across the Peace Country.", "Every gift helps a neighbour get a trained dog."]:
    s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": text}, who="member")
    check(f"ordinary wording allowed: {text!r}", s == 200, (s, d))
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": profile["purpose"]}, who="member")

for bad in ["https://grandeprairie.dev./donate", "https://www.grandeprairie.dev./x", "https://grandeprairie-dev.pages.dev/x"]:
    s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"donation_url": bad}, who="member")
    check(f"own-domain bypass rejected: {bad}", s == 400, (s, d))

s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "x", "ends_at": "2027-02-31"}, who="member")
check("impossible date rejected", s == 400, d)
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Ends today", "ends_at": TODAY_LOCAL, "status": "published"}, who="member")
check("today's local date accepted as end date", s == 201, d)
today_cid = d.get("id")
check("campaign ending today (local) can still take donations", d.get("can_donate") is True, d)

# monthly disclosure names the monthly provider
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"monthly_donation_url": "https://www.zeffy.com/en-CA/donation-form/monthly"}, who="member")
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
f = d["fundraising"]
check("one-time disclosure names Stripe", "through Stripe" in f["disclosure"], f["disclosure"])
check("monthly disclosure names Zeffy", f["monthly_disclosure"] and "through Zeffy" in f["monthly_disclosure"] and f["monthly_provider_label"] == "Zeffy", f)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"monthly_donation_url": None}, who="member")
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
check("monthly fields null when no monthly link", d["fundraising"]["monthly_donate_href"] is None and d["fundraising"]["monthly_disclosure"] is None, d["fundraising"])
s, d, h = call("GET", f"/api/fundraising/donate/{SLUG}?type=monthly")
check("monthly redirect 404 after clearing link", s == 404, s)

# campaign override visible; can_donate; exact click count
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Override check", "donation_url": "https://donorbox.org/override", "status": "published"}, who="member")
ocid = d.get("id")
check("campaign detail returns its donation_url override", d.get("donation_url") == "https://donorbox.org/override" and d.get("can_donate") is True, d)
s, d, _ = call("GET", f"/api/organizations/{SLUG}/fundraising", who="member")
before = d["click_count_30d"]
check("manage view campaign summary has donation_url + hidden_reason", any(c["id"] == ocid and c["donation_url"] == "https://donorbox.org/override" and c["hidden_reason"] is None for c in d["campaigns"]), d["campaigns"])
call("GET", f"/api/fundraising/donate/{SLUG}?campaign={ocid}")
s, d, _ = call("GET", f"/api/organizations/{SLUG}/fundraising", who="member")
check("one redirect adds exactly one click", d["click_count_30d"] == before + 1, (before, d["click_count_30d"]))

# progress: omitted donor_count keeps value; null clears
s, d, _ = call("POST", f"/api/fundraising/campaigns/{ocid}/progress", {"raised_cents": 5000, "donor_count": 7}, who="member")
s, d, _ = call("POST", f"/api/fundraising/campaigns/{ocid}/progress", {"raised_cents": 6000}, who="member")
check("omitted donor_count keeps previous count", s == 201 and d["donor_count"] == 7 and d["raised_cents"] == 6000, d)
s, d, _ = call("POST", f"/api/fundraising/campaigns/{ocid}/progress", {"raised_cents": 6000, "donor_count": None}, who="member")
check("null donor_count clears it", s == 201 and d["donor_count"] is None, d)

# stale progress note hidden after verification cleared; hidden_reason flag
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "registered_charity", "cra_business_number": "123456789RR0001", "charity_verified": True}, who="admin")
s, d, _ = call("POST", f"/api/fundraising/campaigns/{ocid}/progress", {"raised_cents": 7000, "note": "Tax receipts have been emailed to all donors"}, who="member")
check("charity may post receipt note", s == 201 and d["progress"][0]["note"].startswith("Tax receipts"), d)
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{today_cid}", {"summary": "Gifts earn a charitable receipt."}, who="member")
s, d, _ = call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "nonprofit"}, who="admin")
check("BN with non-charity status rejected", call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"cra_business_number": "123456789RR0001"}, who="admin")[0] == 400, "")
s, d, _ = call("GET", f"/api/fundraising/campaigns/{ocid}")
check("stale progress note hidden publicly", s == 200 and d["progress"][0]["note"] is None and d["progress"][0]["raised_cents"] == 7000, d.get("progress"))
s, d, _ = call("GET", f"/api/organizations/{SLUG}/fundraising", who="member")
check("manage view flags campaign hidden for stale wording", any(c["id"] == today_cid and c["hidden_reason"] == "remove_tax_wording" for c in d["campaigns"]), d["campaigns"])
s, d, _ = call("GET", f"/api/fundraising/campaigns/{today_cid}", who="member")
check("hidden campaign can_donate false (manager view)", s == 200 and d["can_donate"] is False, d)
call("PATCH", f"/api/fundraising/campaigns/{today_cid}", {"summary": "Ends today."}, who="member")

# auth + tenancy
for method, path in [("PATCH", f"/api/fundraising/campaigns/{ocid}"), ("POST", f"/api/fundraising/campaigns/{ocid}/progress"),
                     ("PUT", f"/api/organizations/{SLUG}/fundraising"), ("PATCH", f"/api/admin/organizations/{org_id}/fundraising"),
                     ("POST", f"/api/organizations/{SLUG}/fundraising/campaigns")]:
    s, d, _ = call(method, path, {"title": "x", "raised_cents": 1}, who=None)
    check(f"anonymous {method} {path.split('/api/')[1]} -> 401", s == 401, s)
s, d, _ = call("GET", "/api/organizations/nwp")
check("org without fundraising row -> 200, fundraising null", s == 200 and d["fundraising"] is None, d.get("fundraising"))
s, d, _ = call("PUT", "/api/organizations/nwp/fundraising", {"purpose": "x"}, who="member")
check("member of org A cannot edit org B", s == 403, s)
s, d, _ = call("POST", "/api/organizations/nwp/fundraising/campaigns", {"title": "NWP drive"}, who="admin")
nwp_cid = d.get("id")
s, d, _ = call("PATCH", f"/api/fundraising/campaigns/{nwp_cid}", {"title": "hijack"}, who="member")
check("member of org A cannot patch org B campaign", s == 403, s)
s, d, _ = call("POST", f"/api/fundraising/campaigns/{nwp_cid}/progress", {"raised_cents": 1}, who="member")
check("member of org A cannot post progress to org B", s == 403, s)
s, d, _ = call("GET", f"/api/fundraising/campaigns/{nwp_cid}", who="member")
check("member of org A cannot read org B draft", s == 404, s)

# privacy: no private fields in public shapes
s, d, _ = call("GET", f"/api/fundraising/campaigns/{ocid}")
pub = json.dumps(d) + json.dumps(call("GET", "/api/fundraising")[1])
check("no private fields in public shapes", all(k not in pub for k in ["media_consent", "created_by", "updated_by", "charity_verified_by", "click_count", "ab_cfa"]), [k for k in ["media_consent", "created_by", "updated_by", "charity_verified_by", "click_count", "ab_cfa"] if k in pub])

# SEO + sitemap
conn = http.client.HTTPConnection(HOST, PORT, timeout=15); conn.request("GET", f"/give/{ocid}"); r = conn.getresponse(); html = r.read().decode()
check("campaign page SSR title", r.status == 200 and "<title>Override check | Partner Up Foundation" in html, html[:300])
conn = http.client.HTTPConnection(HOST, PORT, timeout=15); conn.request("GET", f"/give/{nwp_cid}"); r = conn.getresponse(); html = r.read().decode()
check("draft campaign page gets no campaign SEO", "NWP drive" not in html, "")
conn = http.client.HTTPConnection(HOST, PORT, timeout=15); conn.request("GET", "/sitemap.xml"); r = conn.getresponse(); xml = r.read().decode()
check("sitemap lists /give and public campaign", "/give</loc>" in xml and f"/give/{ocid}</loc>" in xml and f"/give/{nwp_cid}</loc>" not in xml, xml[-400:])

# re-review fixes: precision corpus, story-only stale wording in directory, SEO escaping
LEGIT = ["We draw on volunteers from across the Peace Country.", "Our award-winning trainers prepare every dog.",
         "A winning team draws a crowd every spring.", "Your insurance deductible won't cover a service dog.",
         "You'll get a payment receipt by email from Stripe.", "Chances are you know someone who could use a service dog.",
         "We hope to win a community grant this year.", "Entry is free; everyone welcome."]
for text in LEGIT:
    s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": text}, who="member")
    check(f"legitimate copy allowed: {text[:40]!r}", s == 200, (s, d))
for text in ["50 50 draw tonight", "Entered to win a quad", "Every ticket is entered into a draw", "You could win a weekend away",
             "Door prizes all night"]:
    s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": text}, who="member")
    check(f"raffle variant rejected: {text!r}", s == 400, (s, d))
for text in ["Receipt for your taxes", "Claim your gift on your taxes", "Gifts are receiptable", "deductible donations welcome"]:
    s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": text}, who="member")
    check(f"tax variant rejected: {text!r}", s == 400, (s, d))
call("PUT", f"/api/organizations/{SLUG}/fundraising", {"purpose": profile["purpose"]}, who="member")

call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "registered_charity", "cra_business_number": "123456789RR0001", "charity_verified": True}, who="admin")
s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Story-only wording", "story": "Tax receipts issued for gifts over $20.", "status": "published"}, who="member")
story_cid = d.get("id")
check("charity campaign with receipt wording in story", s == 201, d)
call("PATCH", f"/api/admin/organizations/{org_id}/fundraising", {"charity_status": "nonprofit"}, who="admin")
s, d, _ = call("GET", "/api/fundraising")
listed = [c["id"] for p in d for c in p["campaigns"]]
check("story-only stale wording hides campaign from directory", story_cid not in listed and ocid in listed, listed)

s, d, _ = call("POST", f"/api/organizations/{SLUG}/fundraising/campaigns", {"title": "Fund $& more $' end", "summary": "Pattern $` test", "status": "published"}, who="member")
seo_cid = d.get("id")
conn = http.client.HTTPConnection(HOST, PORT, timeout=15); conn.request("GET", f"/give/{seo_cid}"); r = conn.getresponse(); html = r.read().decode()
check("SEO keeps $& sequences literal", "<title>Fund $&amp; more $&#39; end" in html or "<title>Fund $&amp; more $' end" in html, html[html.find("<title>"):html.find("<title>") + 80])
check("SEO page not duplicated by pattern expansion", html.count("<title>") == 1 and html.count("</head>") == 1, (html.count("<title>"), html.count("</head>")))
conn = http.client.HTTPConnection(HOST, PORT, timeout=15); conn.request("GET", f"/give/{nwp_cid}"); r = conn.getresponse(); html = r.read().decode()
check("draft campaign page is noindex", 'content="noindex, nofollow"' in html, "")

# v1.2 supporters
SUP = [{"name": "Ember Steakhouse", "tier": "sponsor"},
       {"name": "Woody Creek Homes", "tier": "presenting", "recognition": "Presenting sponsor", "url": "https://example.org/woody"},
       {"name": "Owlstone Bakery"},
       {"name": "Reward Oilfield Services", "tier": "sponsor", "recognition": "Mystery game sponsor"}]
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": SUP}, who="member")
check("supporters require naming consent", s == 400 and "supporters_consent_confirmed" in d.get("error", ""), d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": SUP + [{"name": "ember steakhouse"}], "supporters_consent_confirmed": True}, who="member")
check("duplicate supporter rejected", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": [{"name": "X", "tier": "gold"}], "supporters_consent_confirmed": True}, who="member")
check("unknown supporter tier rejected", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": [{"name": "X", "url": "http://x.org"}], "supporters_consent_confirmed": True}, who="member")
check("supporter link must be https", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": [{"name": "X", "recognition": "Raffle sponsor"}], "supporters_consent_confirmed": True}, who="member")
check("supporter recognition raffle wording rejected", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": [{"name": ""}], "supporters_consent_confirmed": True}, who="member")
check("supporter name required", s == 400, d)
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": SUP, "supporters_consent_confirmed": True}, who="member")
check("supporters saved", s == 200 and len(d["supporters"]) == 4, d)
s, d, _ = call("GET", f"/api/organizations/{SLUG}")
sup = d["fundraising"]["supporters"]
check("supporters grouped presenting > sponsor > supporter, order kept", [x["name"] for x in sup] == ["Woody Creek Homes", "Ember Steakhouse", "Reward Oilfield Services", "Owlstone Bakery"], [x["name"] for x in sup])
check("supporter defaults (tier supporter, nulls)", sup[3] == {"name": "Owlstone Bakery", "tier": "supporter", "recognition": None, "url": None}, sup[3])
check("supporters consent record not public", "supporters_consent" not in json.dumps(d), "")
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": []}, who="member")
check("clearing supporters needs no consent", s == 200 and d["supporters"] == [], d)
call("PUT", f"/api/organizations/{SLUG}/fundraising", {"supporters": SUP, "supporters_consent_confirmed": True}, who="member")

# admin member removal
s, d, _ = call("DELETE", f"/api/admin/organizations/{org_id}/members", {"profile_id": 2}, who="member")
check("member cannot remove members", s == 403, s)
s, d, _ = call("DELETE", f"/api/admin/organizations/{org_id}/members", {"profile_id": 2}, who="admin")
check("admin removes member", s == 200, (s, d))
s, d, _ = call("GET", f"/api/organizations/{SLUG}/fundraising", who="member")
check("removed member loses manage access", s == 403, s)
s, d, _ = call("DELETE", f"/api/admin/organizations/{org_id}/members", {"profile_id": 2}, who="admin")
check("removing again -> 404", s == 404, s)
s, d, _ = call("POST", f"/api/admin/organizations/{org_id}/members", {"profile_id": 2}, who="admin")
check("admin re-adds member", s == 201, s)

# --- bad input shapes
s, d, _ = call("PUT", f"/api/organizations/{SLUG}/fundraising", [1, 2], who="member")
check("non-object body rejected", s == 400, d)
s, d, _ = call("GET", "/api/fundraising/campaigns/abc")
check("non-numeric campaign id 404", s == 404, s)
s, d, _ = call("GET", "/api/fundraising/donate/no-such-org")
check("unknown org redirect 404", s == 404, s)

failed = [n for n, ok in results if not ok]
print(f"\n{len(results) - len(failed)}/{len(results)} passed")
sys.exit(1 if failed else 0)
