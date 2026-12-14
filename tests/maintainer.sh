#!/usr/bin/env bash
# Exercise both commands against file-only Git repositories and a fake Wrangler.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(mktemp -d "${TMPDIR:-/tmp}/we-maintainer.XXXXXXXX")
trap 'rm -rf "$root"' EXIT
export GIT_CONFIG_GLOBAL="$root/gitconfig" GIT_CONFIG_NOSYSTEM=1 GIT_ALLOW_PROTOCOL=file
export GIT_AUTHOR_NAME="Test" GIT_AUTHOR_EMAIL="test@example.com"
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
remote="$root/upstream.git"
git init -q --bare --object-format=sha256 -b main "$remote"
git config --global url."file://$remote".insteadOf git@github.com:chaudharyarslan/workemail.git
src="$root/source"
git init -q --object-format=sha256 -b workemail/planning "$src"
mkdir -p "$root/files/scripts" "$src/tests" "$root/bin"
cp scripts/{push,deploy}.sh "$root/files/scripts"
touch "$src/tests/"{lockfile,site}.test.mjs
echo original > "$src/file"
git -C "$src" add .
git -C "$src" commit -qm "Base"
git -C "$src" branch release-base
git -C "$src" switch -qc main
echo upstream > "$src/other"
git -C "$src" add other
git -C "$src" commit -qm "Change on main"
git -C "$src" push -q "$remote" main
git -C "$src" switch -q workemail/planning
echo local > "$src/file"
git -C "$src" commit -qam "Local change"
git -C "$src" bundle create "$root/files/workemail-planning.bundle" HEAD workemail/planning release-base
branch=workemail/update-$(git -C "$src" rev-parse HEAD | cut -c1-12)
cd "$root/files"
bash scripts/push.sh
[[ "$(git --git-dir="$remote" show main:file)" == original ]]
[[ "$(git --git-dir="$remote" show "$branch:file")" == local ]]
[[ "$(git --git-dir="$remote" show "$branch:other")" == upstream ]]
bash scripts/push.sh | grep 'Already published'
git -C "$src" switch -q workemail/planning
echo follow-up >> "$src/file"
git -C "$src" commit -qam "Follow-up fix"
git -C "$src" bundle create "$root/files/workemail-planning.bundle" HEAD workemail/planning release-base
bash scripts/push.sh --branch "$branch"
[[ "$(git --git-dir="$remote" show "$branch:file")" == $'local\nfollow-up' ]]
bash scripts/push.sh --branch "$branch" | grep 'Already published'
git -C "$src" switch -q main
echo conflict > "$src/file"
git -C "$src" commit -qam "Conflicting change"
git -C "$src" push -q "$remote" main
git -C "$src" switch -q workemail/planning
echo later >> "$src/file"
git -C "$src" commit -qam "Unrelated follow-up"
git -C "$src" bundle create "$root/files/workemail-planning.bundle" HEAD workemail/planning release-base
if bash scripts/push.sh > "$root/conflict" 2>&1; then exit 1; fi
grep 'Nothing pushed' "$root/conflict"
cat > "$root/bin/npm" <<'STUB'
#!/usr/bin/env bash
set -eu
echo "$*" >> "$LOG"
if [[ "$1" == ci ]]; then
  mkdir -p node_modules/.bin
  cat > node_modules/.bin/wrangler <<'WRANGLER'
#!/usr/bin/env bash
set -eu
[[ "$(cat file)" == conflict ]]
echo "$*" >> "$LOG"
WRANGLER
  chmod +x node_modules/.bin/wrangler
fi
STUB
chmod +x "$root/bin/npm"
export LOG="$root/commands" PATH="$root/bin:$PATH"
if bash scripts/deploy.sh 2>/dev/null; then exit 1; fi
bash scripts/deploy.sh --check > /dev/null
if grep -qE 'deploy|site:smoke' "$LOG"; then exit 1; fi
bash scripts/deploy.sh --publish > /dev/null
grep -qx 'deploy --config apps/site/wrangler.jsonc' "$LOG"
grep -qx 'run site:smoke' "$LOG"
echo "Maintainer workflow passed using only fixtures."
