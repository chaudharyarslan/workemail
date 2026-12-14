#!/usr/bin/env bash
# Compatibility entry point. Never combine a branch push with a deployment.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${1:-}" == --check ]]; then
  npm run check
  npm run worker:check
  npm run site:check
else
  echo "Use bash scripts/push.sh, then merge the PR before running bash scripts/deploy.sh --publish." >&2
  exit 2
fi
