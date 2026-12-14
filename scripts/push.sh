#!/usr/bin/env bash
# Publish committed changes to a review branch. Never deploy or update main.
set -euo pipefail
cd "$(dirname "$0")/.."
branch_override=""
case $# in
  0) ;;
  2)
    [[ "$1" == "--branch" && "$2" =~ ^workemail/[A-Za-z0-9._/-]+$ ]] || {
      echo "Usage: bash scripts/push.sh [--branch workemail/existing-review-branch]" >&2
      exit 2
    }
    branch_override=$2
    ;;
  *) echo "Usage: bash scripts/push.sh [--branch workemail/existing-review-branch]" >&2; exit 2 ;;
esac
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
branch=${branch_override:-workemail/update-${tip:0:12}}
if git merge-base --is-ancestor "$tip" origin/main; then
  echo "Already merged into main."
  exit 0
fi
remote_tip=""
if git ls-remote --exit-code --heads origin "refs/heads/$branch" > /dev/null; then
  git fetch --quiet origin "refs/heads/$branch:refs/remotes/origin/$branch"
  remote_tip=$(git rev-parse "refs/remotes/origin/$branch")
  if git merge-base --is-ancestor "$remote_tip" origin/main; then
    if [[ -n "$branch_override" ]]; then
      echo "The requested review branch is already merged. Choose a new branch for this task." >&2
      exit 1
    fi
    echo "The generated review branch is already merged."
    exit 0
  fi
  git switch -qc "$branch" "$remote_tip"
  replay_base=$remote_tip
else
  git switch -qc "$branch"
  replay_base=origin/main
fi
# Replay only handoff commits whose changes are not already on the target branch.
if [[ -n "$(git rev-list --merges "$base..$tip")" ]]; then
  echo "Unexpected merge in handoff. Review the commit range before pushing." >&2
  exit 1
fi
git cherry "$replay_base" "$tip" "$base" > "$work/commits"
while read -r action commit; do
  if [[ "$action" == + ]]; then
    git cherry-pick --empty=drop "$commit" || {
      echo "Cannot apply $commit cleanly to the review branch. Nothing pushed." >&2
      exit 1
    }
  fi
done < "$work/commits"
if [[ -n "$remote_tip" && "$(git rev-parse HEAD)" == "$remote_tip" ]]; then
  echo "Already published."
  exit 0
fi
if git diff --quiet origin/main HEAD; then
  echo "No pending changes relative to main."
  exit 0
fi
git diff --check origin/main HEAD
git log --oneline origin/main..HEAD
url="https://github.com/chaudharyarslan/workemail/compare/main...$branch?expand=1"
git push origin "HEAD:refs/heads/$branch"
sha=$(git ls-remote origin "refs/heads/$branch" | awk '{print $1}')
[[ "$sha" == "$(git rev-parse HEAD)" ]] || { echo "Remote verification failed." >&2; exit 1; }
echo "Verified $sha"
echo "Open or review the pull request: $url"
