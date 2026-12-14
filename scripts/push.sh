#!/usr/bin/env bash
# Publish committed changes to a review branch. Never deploy or update main.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $# -eq 0 ]] || { echo "Usage: bash scripts/push.sh" >&2; exit 2; }
remote=git@github.com:chaudharyarslan/workemail.git
root=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/workemail-push.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
git clone --quiet --no-tags --single-branch --branch main "$remote" "$work/review"
cd "$work/review"
if [[ -f "$root/workemail-planning.bundle" ]]; then
  git fetch --quiet "$root/workemail-planning.bundle" \
    refs/heads/workemail/planning:refs/workemail/tip \
    refs/heads/release-base:refs/workemail/base
  base=$(git rev-parse refs/workemail/base)
else
  [[ -e "$root/.git" ]] || { echo "Missing local checkout or release bundle." >&2; exit 1; }
  git fetch --quiet "$root" HEAD:refs/workemail/tip
  base=$(git merge-base origin/main refs/workemail/tip)
fi
tip=$(git rev-parse refs/workemail/tip)
git merge-base --is-ancestor "$base" "$tip"
branch=workemail/update-${tip:0:12}
if git merge-base --is-ancestor "$tip" origin/main; then
  echo "Already merged into main."
  exit 0
fi
git switch -qc "$branch"
if git merge-base --is-ancestor origin/main "$tip"; then
  git merge --ff-only "$tip"
else
  # A merge or squash on GitHub can change commit IDs. Replay only the handoff range.
  if [[ -n "$(git rev-list --merges "$base..$tip")" ]]; then
    echo "Unexpected merge in handoff. Review the commit range before pushing." >&2
    exit 1
  fi
  git cherry origin/main "$tip" "$base" > "$work/commits"
  while read -r action commit; do
    if [[ "$action" == + ]]; then
      git cherry-pick --empty=drop "$commit" || {
        echo "Cannot apply $commit cleanly to main. Nothing pushed." >&2
        exit 1
      }
    fi
  done < "$work/commits"
fi
if git diff --quiet origin/main HEAD; then
  echo "No pending changes relative to main."
  exit 0
fi
git diff --check origin/main HEAD
git log --oneline origin/main..HEAD
url="https://github.com/chaudharyarslan/workemail/compare/main...$branch?expand=1"
if git ls-remote --exit-code --heads origin "refs/heads/$branch" > /dev/null; then
  git fetch --quiet origin "refs/heads/$branch"
  git diff --quiet FETCH_HEAD HEAD || {
    echo "The review branch already exists with different content. Nothing overwritten." >&2
    exit 1
  }
  echo "Already published. $url"
  exit 0
fi
git push origin "HEAD:refs/heads/$branch"
sha=$(git ls-remote origin "refs/heads/$branch" | awk '{print $1}')
[[ "$sha" == "$(git rev-parse HEAD)" ]] || { echo "Remote verification failed." >&2; exit 1; }
echo "Verified $sha"
echo "Open a pull request: $url"
