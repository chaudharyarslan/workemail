#!/usr/bin/env bash
# Import the offline branch into a fresh clone in the remote's native object format.
set -euo pipefail
source_repo=$1
remote=$2
target=$3
git clone --no-tags --no-checkout "$remote" "$target"
format=$(git -C "$target" rev-parse --show-object-format)
source_format=$(git -C "$source_repo" rev-parse --show-object-format)
echo "Git object formats: bundle $source_format, destination $format"
source_ref=refs/heads/workemail/planning
import_ref=refs/workemail/import
if [[ "$format" == "$source_format" ]]; then
  git -C "$target" fetch --no-tags "$source_repo" "$source_ref:$import_ref"
else
  git -C "$source_repo" fast-export --use-done-feature \
    --refspec="$source_ref:$import_ref" "$source_ref" |
    git -C "$target" fast-import --quiet
fi
git -C "$target" checkout --quiet --detach "$import_ref"
git -C "$target" fsck --full
# Compare exported trees including executable bits and every file's bytes.
for tree in "$source_repo" "$target"; do
  git -C "$tree" ls-files --stage | awk '{print $1}' > "$tree.modes"
  git -C "$tree" ls-files -z > "$tree.paths"
done
cmp "$source_repo.modes" "$target.modes"
cmp "$source_repo.paths" "$target.paths"
while IFS= read -r -d '' path; do
  cmp "$source_repo/$path" "$target/$path"
done < "$target.paths"
[[ "$(git -C "$source_repo" rev-list --count HEAD)" == "$(git -C "$target" rev-list --count HEAD)" ]]
(
  cd "$target"
  source_sha=$(git rev-parse HEAD)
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
      mkdir -p docs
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
