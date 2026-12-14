#!/usr/bin/env bash
# Read-only. No pushes, workflow launches, settings changes or deployments.
set -uo pipefail
cd "$(dirname "$0")/.."
repo=chaudharyarslan/workemail
work=$(mktemp -d "${TMPDIR:-/tmp}/workemail-verify.XXXXXXXX") || exit 1
trap 'rm -rf "$work"' EXIT
git clone -q --depth 1 --single-branch --branch main "git@github.com:$repo.git" "$work/main" || exit 1
cd "$work/main" || exit 1
failed=0
echo "Production HTTPS"
node --input-type=module <<'JS' || failed=1
import { verify } from "./scripts/verify-site.mjs";
try {
  await verify(async (url, options) => {
    const response = await fetch(url, options);
    console.log(response.status, url);
    return response;
  });
  console.log("PASS: assets, CSP and private route isolation");
} catch (error) {
  console.error("FAIL:", error.message, error.cause?.code ?? "");
  process.exitCode = 1;
}
JS
echo "GitHub Actions"
sha=$(git rev-parse HEAD) || exit 1
echo "Main head $sha"
run=$(gh api "repos/$repo/actions/runs?head_sha=$sha&branch=main&event=push&per_page=100" \
  --jq '[.workflow_runs[] | select(.path == ".github/workflows/checks.yml")][0].id // empty') || exit 1
if [[ -z "$run" ]]; then echo "No matching push workflow"; exit 1; fi
echo "https://github.com/$repo/actions/runs/$run"
gh api "repos/$repo/actions/runs/$run/jobs?filter=latest" | node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const jobs = JSON.parse(readFileSync(0,"utf8")).jobs;
    const expected = {
      "Tests and production builds": "success",
      "Homepage desktop and mobile": "success",
      "PostgreSQL grant contract": "success",
      "Publish workemail.dev": "skipped"
    };
    for (const [name, want] of Object.entries(expected)) {
      const job = jobs.find(j => j.name === name);
      const actual = job?.conclusion ?? job?.status ?? "missing";
      console.log(name, actual);
      if (actual !== want) process.exitCode = 1;
      for (const step of job?.steps ?? []) if (step.conclusion === "failure") console.log("Failed step:", step.name);
    }
  ' || failed=1
exit "$failed"
