#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(mktemp -d "${TMPDIR:-/tmp}/we-format.XXXXXXXX")
trap 'rm -rf "$root"' EXIT
export GIT_AUTHOR_NAME="Release test" GIT_AUTHOR_EMAIL="release@example.com"
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
src="$root/source"
git init -q --object-format=sha1 -b workemail/planning "$src"
mkdir -p "$src/docs" "$src/apps/site"
echo "New README" > "$src/README.md"
echo "Sample" > "$src/apps/site/index.html"
git -C "$src" add .
git -C "$src" commit -qm "Create site"
echo "Updated" >> "$src/apps/site/index.html"
git -C "$src" commit -qam "Update site"
for hash in sha1 sha256; do
  for state in empty existing; do
    dir="$root/$hash-$state"
    git init -q --bare -b main --object-format="$hash" "$dir/remote.git"
    url="file://$dir/remote.git"
    branch=main
    if [[ "$state" == existing ]]; then
      git init -q -b main --object-format="$hash" "$dir/seed"
      echo "Original" > "$dir/seed/README.md"
      git -C "$dir/seed" add README.md
      git -C "$dir/seed" commit -qm Original
      git -C "$dir/seed" push -q "$url" main
      branch=workemail/initial-release
    fi
    bash scripts/publish-history.sh "$src" "$url" "$dir/release"
    git --git-dir="$dir/remote.git" show "$branch:apps/site/index.html" | cmp - "$src/apps/site/index.html"
    if [[ "$state" == existing ]]; then
      git --git-dir="$dir/remote.git" show "$branch:docs/github-original-readme.md" | cmp - "$dir/seed/README.md"
      git --git-dir="$dir/remote.git" show main:README.md | cmp - "$dir/seed/README.md"
    fi
  done
done
