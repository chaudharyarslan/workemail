#!/usr/bin/env bash
# Read-only. No pushes, workflow launches, settings changes or deployments.
set -uo pipefail
cd "$(dirname "$0")/.."
repo=chaudharyarslan/workemail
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
for branch in workemail/initial-release main; do
  echo "Branch $branch"
  sha=$(gh api "repos/$repo/commits/$branch" --jq .sha) || { failed=1; continue; }
  echo "Head $sha"
  run=$(gh api "repos/$repo/actions/runs?head_sha=$sha&branch=$branch&event=push&per_page=100" \
    --jq '[.workflow_runs[] | select(.path == ".github/workflows/checks.yml")][0].id // empty') || { failed=1; continue; }
  if [[ -z "$run" ]]; then echo "No matching push workflow"; failed=1; continue; fi
  echo "https://github.com/$repo/actions/runs/$run"
  gh api "repos/$repo/actions/runs/$run/jobs?filter=latest" | node --input-type=module -e '
    import { readFileSync } from "node:fs";
    const jobs = JSON.parse(readFileSync(0,"utf8")).jobs;
    const gate = jobs.find(j => j.name === "Check deployment configuration");
    const deferred = process.argv[1] === "main" && gate?.conclusion === "success" &&
      gate.steps?.some(s => s.name === "Deployment deferred" && s.conclusion === "success");
    if (deferred) console.log("Automated release deferred. No deployment expected.");
    const expected = {
      "Tests and production builds": "success",
      "Homepage desktop and mobile": "success",
      "Publish workemail.dev": process.argv[1] === "main" && !deferred ? "success" : "skipped"
    };
    for (const [name, want] of Object.entries(expected)) {
      const job = jobs.find(j => j.name === name);
      const actual = job?.conclusion ?? job?.status ?? "missing";
      console.log(name, actual);
      if (actual !== want) process.exitCode = 1;
      for (const step of job?.steps ?? []) if (step.conclusion === "failure") console.log("Failed step:", step.name);
    }
  ' "$branch" || failed=1
done
exit "$failed"
