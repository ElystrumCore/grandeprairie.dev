"""DOM regression for builder offers. All requests are intercepted; no network, D1 or login required.

Build with npm run build. Install Python Playwright and Chromium, then run
python scripts/business-offer-e2e.py [--chromium /path/to/chromium].
"""
import argparse
import json
import mimetypes
import re
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

from playwright.sync_api import expect, sync_playwright

ORIGIN = "https://preview.test"
DIST = Path(__file__).resolve().parents[1] / "dist"
REQUESTS = {1: ("Prairie Mechanical Ltd", "automation", "work order|offline|glove|completed order"),
            2: ("Northern Grounds Coffee", "website", "menu|café|hours|phone|website"),
            3: ("GP Grain Co-op", "ai", "grain|bin|drone|imagery")}
BUILDER = dict(id=91, name="Test builder", username="test", role="developer",
               skills='["testing"]', links='{"example":"local"}', title="Test", bio="Test",
               avatar_url=None, auth_provider="github", is_admin=False)


class LocalApp:
    def __init__(self, browser, mobile=False):
        self.context = browser.new_context(service_workers="block",
            viewport={"width": 390 if mobile else 1280, "height": 865})
        self.page = self.context.new_page()
        self.page.set_default_timeout(5000)
        self.posts = []
        self.unexpected = []
        self.errors = []
        self.page.on("pageerror", lambda err: self.errors.append(str(err)))
        self.active = set()
        self.status = 201
        self.logged_in = False
        self.closed = False
        self.context.route("**/*", self.route)

    def route(self, route):
        req = route.request
        u = urlsplit(req.url)
        path = u.path
        if u.netloc != "preview.test":
            return route.abort()
        if path == "/api/auth/me":
            return route.fulfill(status=200, content_type="application/json",
                                 body=json.dumps(BUILDER if self.logged_in else None))
        if path == "/api/auth/login":
            return route.fulfill(status=200, content_type="text/html", body="<title>Simulated login</title>")
        m = re.fullmatch(r"/api/business-requests/([123])(/interests)?", path)
        if m:
            n = int(m[1])
            if req.method == "GET" and not m[2]:
                return route.fulfill(json=dict(id=n, business_name=REQUESTS[n][0], category=REQUESTS[n][1],
                    problem="Fixture business request", status="completed" if self.closed else "new",
                    created_at="2026-03-14T12:00:00Z", user_has_interest=n in self.active,
                    interest_count=int(n in self.active)))
            if m[2] and req.method == "POST":
                self.posts.append((n, req.post_data_json))
                if self.status in (201, 409):
                    self.active.add(n)
                return route.fulfill(status=self.status, json=({"success": True} if self.status == 201
                    else {"error": "Already expressed interest" if self.status == 409 else "Please try again"}))
        if path.startswith("/api/") or req.method != "GET":
            self.unexpected.append((req.method, path))
            return route.fulfill(status=404, body="Unmocked API request")
        # Serve the built release in memory. Unknown files and hostnames never fall through.
        asset = DIST / path.lstrip("/")
        if re.fullmatch(r"/business/[123]", path):
            asset = DIST / "index.html"
        if not asset.is_file() or not asset.resolve().is_relative_to(DIST.resolve()):
            return route.fulfill(status=404)
        return route.fulfill(body=asset.read_bytes(), content_type=mimetypes.guess_type(asset.name)[0]
                             or "application/octet-stream")

    def open(self, n, note=None):
        path = f"/business/{n}"
        self.page.goto(ORIGIN + path + ("#" + urlencode({"offer-note": note}) if note else "#offer"))
        expect(self.page.get_by_role("heading", name=REQUESTS[n][0], exact=True)).to_be_visible()

    def finish(self):
        try:
            assert not self.unexpected, self.unexpected
            assert not self.errors, self.errors
        finally:
            self.context.close()


def exercise(browser, n):
    app = LocalApp(browser, mobile=n == 2)
    page = app.page
    note = f"Builder draft #{n} · A&B + 20% / café"
    app.open(n, note)
    box = page.get_by_label("Your note (optional)")
    expect(box).to_have_value(note)
    assert "offer-note" not in page.url
    selector = page.get_by_label("Starting point")
    options = selector.locator("option").evaluate_all("(rows) => rows.map(r => r.value).filter(Boolean)")
    assert len(options) == 3 and len(set(options)) == 3, options
    for opt in options:
        selector.select_option(opt)
        expect(box).to_have_value(re.compile(REQUESTS[n][2], re.I))
    box.fill(note)
    page.get_by_role("button", name="Sign in to offer help").click()
    page.wait_for_url("**/api/auth/login?**")
    target = parse_qs(urlsplit(page.url).query)["return_to"]
    assert target == [f"/business/{n}#offer"], target
    assert app.posts == [], "Login must not submit an offer"
    app.logged_in = True
    page.goto(ORIGIN + target[0])
    expect(box).to_have_value(note)
    submit = page.get_by_role("button", name="Submit offer", exact=True)
    expect(submit).to_be_enabled()
    assert app.posts == [], "Auth return must not submit an offer"
    # Draft remains isolated when the user visits a different request and comes back.
    app.open(n % 3 + 1)
    expect(box).to_have_value("")
    app.open(n)
    expect(box).to_have_value(note)
    assert app.posts == []
    page.get_by_role("button", name="Submit offer", exact=True).click()
    expect(page.get_by_role("button", name="Withdraw offer")).to_be_visible()
    assert app.posts == [(n, {"note": note})], app.posts
    assert not page.evaluate("(id) => sessionStorage.getItem('gp:business-offer:'+id)", n)
    app.finish()
    print(f"PASS {REQUESTS[n][0]}: 3 starters, edited handoff, authenticated return, isolated drafts, explicit 201")


def duplicate_and_retry(browser):
    for status in (409, 503):
        app = LocalApp(browser)
        app.logged_in = True
        app.status = status
        note = "One field pilot from a test builder."
        app.open(3, note)
        page = app.page
        submit = page.get_by_role("button", name="Submit offer", exact=True)
        submit.click()
        if status == 503:
            expect(page.get_by_role("status").filter(has_text=re.compile("confirm|try again", re.I)).first).to_be_visible()
            expect(page.get_by_label("Your note (optional)")).to_have_value(note)
            expect(submit).to_be_enabled()
            assert app.posts == [(3, {"note": note})], app.posts
            app.status = 201
            submit.click()
        expect(page.get_by_role("button", name="Withdraw offer")).to_be_visible()
        assert app.posts == [(3, {"note": note})] * (2 if status == 503 else 1), app.posts
        app.finish()
        print(f"PASS HTTP {status}: " + ("duplicate reconciled without resend" if status == 409
            else "error visible, draft preserved, explicit retry succeeds"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", help="Optional system Chromium executable")
    args = parser.parse_args()
    if not (DIST / "index.html").is_file():
        parser.error("Build the production bundle with npm run build first.")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.chromium)
        try:
            for n in REQUESTS:
                exercise(browser, n)
            duplicate_and_retry(browser)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
