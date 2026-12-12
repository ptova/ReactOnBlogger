#!/usr/bin/env bash
# Push dist/ to the deploy remote's svil branch and purge the jsDelivr version.json pointer.
#
# Two-commit shape so version.json can name a reachable commit that already
# contains the hashed assets:
#   1) New commit with dist/ (version.json.commit = PLACEHOLDER)
#   2) Follow-up commit setting version.json.commit to that asset SHA
#   3) Force-push; purge @svil/dist/version.json
#
# Do not amend the tip: after a pointer commit, amending dist back to PLACEHOLDER
# often matches the parent tree and Git errors with "amend would make it empty".
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION_FILE="dist/version.json"
PURGE_URL="https://purge.jsdelivr.net/gh/ptova/ReactOnBlogger@svil/dist/version.json"

set_version_commit() {
  local commit="$1"
  if command -v jq >/dev/null 2>&1; then
    local tmp
    tmp="$(mktemp)"
    jq --arg c "$commit" '.commit = $c' "$VERSION_FILE" > "$tmp"
    mv "$tmp" "$VERSION_FILE"
  else
    python3 - "$VERSION_FILE" "$commit" <<'PY'
import json, sys
path, commit = sys.argv[1], sys.argv[2]
with open(path) as f:
    data = json.load(f)
data["commit"] = commit
with open(path, "w") as f:
    json.dump(data, f, indent=2)
    f.write("\n")
PY
  fi
}

if [[ ! -f "$VERSION_FILE" ]]; then
  echo "Error: $VERSION_FILE missing. Run npm run build first."
  exit 1
fi

set_version_commit "PLACEHOLDER"
git add -f dist

if git diff --cached --quiet; then
  echo "No dist changes to deploy (index matches HEAD). Build may be unchanged."
  exit 1
fi

git commit -m "deploy: update dist assets"

ASSET_COMMIT="$(git rev-parse HEAD)"
echo "Asset commit: $ASSET_COMMIT"

set_version_commit "$ASSET_COMMIT"
git add -f "$VERSION_FILE"
git commit -m "chore: point version.json at ${ASSET_COMMIT}"

echo "Pointer commit: $(git rev-parse HEAD) -> assets @ $ASSET_COMMIT"

git fetch deploy || echo "Warning: Failed to fetch from deploy remote, continuing anyway..."

GIT_SSH_COMMAND="ssh -i ~/.ssh/deploy_key -o IdentitiesOnly=yes" \
  git push --progress --porcelain deploy refs/heads/svil:svil --force-with-lease

echo "Purging jsDelivr pointer: $PURGE_URL"
purge_status="$(curl -sS -o /tmp/jsdelivr-purge-body.txt -w '%{http_code}' "$PURGE_URL" || true)"
if [[ "$purge_status" != "200" && "$purge_status" != "201" && "$purge_status" != "204" ]]; then
  echo "Error: jsDelivr purge failed (HTTP ${purge_status:-curl-error}). version.json may stay stale."
  cat /tmp/jsdelivr-purge-body.txt 2>/dev/null || true
  exit 1
fi
echo "Purge ok (HTTP $purge_status)."
echo "Pointer: https://cdn.jsdelivr.net/gh/ptova/ReactOnBlogger@svil/dist/version.json"
