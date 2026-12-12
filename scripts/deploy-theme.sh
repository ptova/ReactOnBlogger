#!/usr/bin/env bash
# Build resources/toDeploy.html from the theme template + hiddenEnv.json.
# Does not publish to Blogger — paste/upload the file yourself (Theme → Edit HTML / Restore).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

TEMPLATE_FILE="resources/template.html"
OUTPUT_FILE="resources/toDeploy.html"
JSON_ENV_PATH="hiddenEnv.json"

if [[ ! -f "$TEMPLATE_FILE" ]]; then
  echo "Error: missing $TEMPLATE_FILE"
  exit 1
fi

cp "$TEMPLATE_FILE" "$OUTPUT_FILE"

if [[ -f "$JSON_ENV_PATH" ]]; then
  json_content="$(cat "$JSON_ENV_PATH")"
  python3 - "$OUTPUT_FILE" "$json_content" <<'PY'
import sys
path, json_content = sys.argv[1], sys.argv[2]
text = open(path).read()
marker = "TO_REPLACE_ENV"
if marker not in text:
    raise SystemExit(f"Error: {marker} not found in {path}")
open(path, "w").write(text.replace(marker, json_content, 1))
PY
  echo "Injected $JSON_ENV_PATH into #HiddenEnv"
else
  echo "Warning: $JSON_ENV_PATH not found — left TO_REPLACE_ENV placeholder in $OUTPUT_FILE"
fi

echo "Wrote $OUTPUT_FILE"
echo "Next: Blogger → Theme → Edit HTML (or Restore) and paste/upload this file."
