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
git -C "$scratch/project" remote remove origin
git -C "$scratch/project" remote add origin "$remote"
(
  cd "$scratch/project"
  source_sha=$(git rev-parse HEAD)
  git fetch --no-tags origin
  refs=$(git ls-remote --symref origin HEAD 'refs/heads/*')
  branch=workemail/initial-release
  if [[ -z "$refs" ]]; then
    branch=main
  elif git show-ref --verify --quiet "refs/remotes/origin/$branch"; then
    git merge --ff-only "origin/$branch"
  else
    base=$(printf '%s\n' "$refs" | awk '$1=="ref:" && $3=="HEAD" {sub("refs/heads/","",$2); print $2}')
    [[ -n "$base" ]] || { echo "No default branch found. Stopping." >&2; exit 1; }
    # Preserve an existing project description when both histories have a README.
    if ! git merge-base HEAD "origin/$base" >/dev/null && git cat-file -e "origin/$base:README.md" 2>/dev/null; then
      git show "origin/$base:README.md" > docs/github-original-readme.md
      git add docs/github-original-readme.md
      git commit -m "Preserve original GitHub project description"
    fi
    if ! git merge --no-edit --allow-unrelated-histories "origin/$base"; then
      conflicts=$(git diff --name-only --diff-filter=U)
      [[ "$conflicts" == README.md && -f docs/github-original-readme.md ]] || {
        echo "Resolve conflicts in $PWD before publishing. No push attempted." >&2; exit 1;
      }
      git checkout --ours -- README.md
      git add README.md
      git commit --no-edit
    fi
  fi
  git diff --exit-code HEAD "$source_sha" -- apps/site
  git push origin "HEAD:refs/heads/$branch"
  published=$(git ls-remote origin "refs/heads/$branch" | awk '{print $1}')
  [[ "$published" == "$(git rev-parse HEAD)" ]]
  echo "Verified GitHub branch $branch at $published"
)
node_modules/.bin/wrangler deploy --config apps/site/wrangler.jsonc
npm run site:smoke
