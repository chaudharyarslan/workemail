#!/usr/bin/env bash
# One-time bootstrap for the offline project bundle. No production changes by default.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  --publish|--check) ;;
  *) echo "Usage: bash scripts/first-release.sh --check | --publish" >&2; exit 2 ;;
esac
remote=git@github.com:chaudharyarslan/workemail.git
scratch=$(mktemp -d "${TMPDIR:-/tmp}/workemail-release.XXXXXXXX")
echo "Release checkout: $scratch/project"
git clone --quiet "$PWD/workemail-planning.bundle" "$scratch/project"
git -C "$scratch/project" fsck --full
git -C "$scratch/project" ls-files -z > "$scratch/files"
while IFS= read -r -d '' path; do
  cmp "$path" "$scratch/project/$path" || { echo "Bundle mismatch: $path" >&2; exit 1; }
done < "$scratch/files"
export NEXT_TELEMETRY_DISABLED=1 WRANGLER_SEND_METRICS=false
npm run check
npm run worker:check
npm run site:check
if [[ "$1" == --check ]]; then exit 0; fi

node_modules/.bin/wrangler whoami
bash scripts/publish-history.sh "$scratch/project" "$remote" "$scratch/destination"
node_modules/.bin/wrangler deploy --config apps/site/wrangler.jsonc
npm run site:smoke
