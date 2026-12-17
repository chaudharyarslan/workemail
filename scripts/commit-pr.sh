#!/usr/bin/env bash
# Verify, commit, push, and open a focused WorkEmail pull request. Never deploy.
set -euo pipefail
cd "$(dirname "$0")/.."

branch="workemail/domain-onboarding-inbound-mail"
commit_message="Add domain onboarding and inbound mail flow"
pr_title="Add domain onboarding and inbound mail support"

if [[ $# -gt 0 ]]; then
  if [[ $# != 2 || "$1" != "--branch" || ! "$2" =~ ^workemail/[A-Za-z0-9._/-]+$ ]]; then
    echo "Usage: bash scripts/commit-pr.sh [--branch workemail/feature-name]" >&2
    exit 2
  fi
  branch=$2
fi

command -v git >/dev/null || { echo "git is required." >&2; exit 1; }
command -v gh >/dev/null || { echo "GitHub CLI (gh) is required to create the PR." >&2; exit 1; }
[[ -n "$(git remote get-url origin 2>/dev/null || true)" ]] || { echo "The origin remote is not configured." >&2; exit 1; }
if ! gh auth status >/dev/null 2>&1; then
  echo "GitHub CLI authentication is missing or expired. Run 'gh auth login' and retry." >&2
  exit 1
fi
[[ -n "$(git config user.name || true)" && -n "$(git config user.email || true)" ]] || {
  echo "Set git user.name and user.email before creating a commit." >&2
  exit 1
}
if [[ -n "$(git diff --name-only --diff-filter=U)" ]]; then
  echo "Resolve all merge conflicts before running this script." >&2
  git diff --name-only --diff-filter=U >&2
  exit 1
fi

current_branch=$(git branch --show-current)
if [[ "$current_branch" == "main" ]]; then
  git fetch --quiet origin main
  if git show-ref --verify --quiet "refs/heads/$branch" || git ls-remote --exit-code --heads origin "$branch" >/dev/null 2>&1; then
    echo "Branch $branch already exists. Switch to it and rerun this script to keep follow-up fixes together." >&2
    exit 1
  fi
  if ! git merge-base --is-ancestor HEAD origin/main; then
    echo "Local main and origin/main have diverged. Reconcile them before preparing this PR." >&2
    exit 1
  fi
  stash_ref=""
  if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
    git stash push --include-untracked -m "commit-pr: preserve worktree before updating main"
    stash_ref=$(git rev-parse stash@{0})
  fi
  if [[ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]]; then
    git merge --ff-only origin/main
  fi
  git switch -c "$branch"
  if [[ -n "$stash_ref" ]]; then
    if ! git stash apply --index "$stash_ref"; then
      echo "The worktree was preserved on $branch, but some changes conflicted with the latest main." >&2
      echo "Resolve the conflicts, then rerun this script. The original stash remains available." >&2
      exit 1
    fi
    git stash drop stash@{0} >/dev/null
  fi
elif [[ "$current_branch" != "$branch" ]]; then
  echo "You are on '$current_branch'. Switch to '$branch' or rerun with --branch workemail/feature-name." >&2
  exit 1
fi

git add -A
if git diff --cached --quiet; then
  echo "There are no changes to commit." >&2
  exit 1
fi

if git diff --cached --name-only | grep -E '(^|/)(AGENTS\.private\.md|TODO\.private\.md|WE-04-study\.private\.md|ONBOARDING\.private\.md|WE-36\.patch)$'; then
  echo "A private roadmap or secret file is staged. Nothing was committed." >&2
  exit 1
fi

git diff --cached --check
printf '\nStaged changes:\n'
git diff --cached --stat
printf '\nRunning project checks...\n'
npm run check
npm ci --dry-run --ignore-scripts --no-audit --no-fund --offline

body_file=$(mktemp "${TMPDIR:-/tmp}/workemail-pr.XXXXXXXX")
trap 'rm -f "$body_file"' EXIT
cat > "$body_file" <<'BODY'
## What changed

- Add a guided first-run setup flow with owner bootstrap, Cloudflare connection, domain checks, and explicit inbound-routing confirmation.
- Add mailbox access, D1/PostgreSQL schema and migrations, private R2 receipt storage, and retry-safe inbound processing.
- Add a separate mail Worker with bounded MIME parsing, recipient-scoped deduplication, queue retries, quarantine handling, and a private ClamAV scanner.
- Keep internal contributor and roadmap notes local; add the workspace preview and operator guidance.

## Verification

- `npm run check` passes, including tests, typecheck, and production build.
- `npm ci --dry-run --ignore-scripts --no-audit --no-fund --offline` confirms the lockfile is synchronized.
- Live Email Routing remains disabled. The Container build and isolated Cloudflare Worker/Queue acceptance still need to pass before inbound mail is enabled.

## Review notes

No live DNS, Cloudflare routing, or production deployment is included in this change.
BODY

git commit -m "$commit_message"
git push --set-upstream origin "$branch"

existing_pr=$(gh pr list --state open --base main --head "$branch" --json url --jq '.[0].url // empty')
if [[ -n "$existing_pr" ]]; then
  gh pr edit "$existing_pr" --title "$pr_title" --body-file "$body_file"
  pr_url=$existing_pr
else
  pr_url=$(gh pr create --base main --head "$branch" --title "$pr_title" --body-file "$body_file")
fi

local_sha=$(git rev-parse HEAD)
remote_sha=$(git ls-remote origin "refs/heads/$branch" | awk 'NR == 1 { print $1 }')
[[ "$remote_sha" == "$local_sha" ]] || { echo "Remote branch verification failed." >&2; exit 1; }
printf '\nPushed %s\nPull request: %s\n' "$local_sha" "$pr_url"
