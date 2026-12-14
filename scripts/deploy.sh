#!/usr/bin/env bash
# Publish only the reviewed homepage from the current GitHub main branch.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  --check|--publish) ;;
  *) echo "Usage: bash scripts/deploy.sh --check | --publish" >&2; exit 2 ;;
esac
[[ $# -eq 1 ]] || exit 2
remote=git@github.com:chaudharyarslan/workemail.git
work=$(mktemp -d "${TMPDIR:-/tmp}/workemail-site.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
git clone --quiet --no-tags --single-branch --branch main --depth 1 "$remote" "$work/main"
cd "$work/main"
sha=$(git rev-parse HEAD)
echo "Checking workemail.dev from main at $sha"
node --test tests/lockfile.test.mjs
npm ci --ignore-scripts --no-audit --no-fund
node --test tests/site.test.mjs
npm run site:check
if [[ "$1" == --check ]]; then
  echo "Dry run passed. No deployment requested."
  exit 0
fi
./node_modules/.bin/wrangler whoami
latest=$(git ls-remote origin refs/heads/main | awk '{print $1}')
[[ "$latest" == "$sha" ]] || { echo "main changed. Run again to verify the new revision." >&2; exit 1; }
./node_modules/.bin/wrangler deploy --config apps/site/wrangler.jsonc
echo "Upload complete. Verifying the live site."
npm run site:smoke
echo "Verified https://workemail.dev/ at $sha"
