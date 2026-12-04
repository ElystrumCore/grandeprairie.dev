#!/usr/bin/env bash
# Local-only end-to-end checks for the fundraising API. Uses a temporary --local D1/KV state;
# never touches remote resources.
set -euo pipefail
cd "$(dirname "$0")/.."

if curl -fs -o /dev/null http://127.0.0.1:8788/ 2>/dev/null; then
  echo "Port 8788 is already in use; stop that server first." >&2
  exit 1
fi

STATE="$(mktemp -d)"
SERVER=""
cleanup() {
  if [[ -n "$SERVER" ]]; then
    kill "$SERVER" 2>/dev/null || true
    wait "$SERVER" 2>/dev/null || true
  fi
  rm -rf "$STATE"
}
trap cleanup EXIT
export WRANGLER_SEND_METRICS=false

npm run build >/dev/null

d1() { npx wrangler d1 execute grandeprairie-dev-db --local --persist-to "$STATE" "$@" >/dev/null; }
d1 --file=db/schema.sql
d1 --file=db/seed-orgs.sql
d1 --command "INSERT OR IGNORE INTO organizations (slug, name, type, location) VALUES ('partner-up-foundation', 'Partner Up Foundation', 'community', 'Grande Prairie, AB');
INSERT INTO profiles (id, name, username, is_admin) VALUES (1, 'Admin', 'admin', 1), (2, 'Member', 'member', 0), (3, 'Stranger', 'stranger', 0);
INSERT INTO organization_members (organization_id, profile_id) SELECT id, 2 FROM organizations WHERE slug = 'partner-up-foundation';"

for session in admin:1:true member:2:false stranger:3:false; do
  IFS=: read -r name id admin <<<"$session"
  npx wrangler kv key put --local --persist-to "$STATE" --binding SESSIONS \
    "session:$name" "{\"profileId\":$id,\"isAdmin\":$admin}" >/dev/null
done

# Run wrangler directly (not through npx) so the cleanup trap signals the real server process.
./node_modules/.bin/wrangler pages dev dist --port 8788 --ip 127.0.0.1 --persist-to "$STATE" \
  --compatibility-date=2024-12-01 >"$STATE/dev.log" 2>&1 &
SERVER=$!

for _ in $(seq 1 60); do
  if curl -fs -o /dev/null http://127.0.0.1:8788/api/fundraising; then break; fi
  sleep 1
done

python3 -I scripts/fundraising-e2e.py
