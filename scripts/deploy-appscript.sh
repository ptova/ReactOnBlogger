#!/usr/bin/env bash
# Deploy Apps Script via clasp (OAuth). No browser session cookies required.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SCRIPT_DIR="$ROOT/resources/apps-script"

if [[ -f "$ROOT/.env" ]]; then
  # shellcheck disable=SC1091
  source "$ROOT/.env"
fi

IMPLEMENTATION_ID="${IMPLEMENTATION_ID:?Set IMPLEMENTATION_ID in .env (existing web-app deployment id)}"

if ! command -v clasp >/dev/null 2>&1; then
  echo "ERROR: clasp not found. Install with: npm i -g @google/clasp"
  exit 1
fi

if [[ ! -f "$HOME/.clasprc.json" ]]; then
  echo "ERROR: Not logged in to clasp. Run: clasp login"
  exit 1
fi

if [[ ! -f "$SCRIPT_DIR/.clasp.json" ]]; then
  echo "ERROR: Missing $SCRIPT_DIR/.clasp.json"
  exit 1
fi

cd "$SCRIPT_DIR"

echo "=== clasp push ==="
clasp push --force

echo "=== clasp deploy (update existing web app) ==="
clasp deploy -i "$IMPLEMENTATION_ID" -d "ReactOnBlogger proxy $(date -u +%Y-%m-%dT%H:%MZ)"

echo "Done. Web-app URL is unchanged; ScriptProperties are untouched."
