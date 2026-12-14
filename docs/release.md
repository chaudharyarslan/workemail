# Releasing workemail.dev

The public homepage is an independent static Worker named `workemail-site`. Only `apps/site/public` ships. No account sign-in, incoming mail, DB bindings, migrations, app endpoints or production messages belong on this host. The Next.js inbox and Hono API remain local until the pilot has authentication, isolation and recovery tests.

## Routine release

Only the maintainer pushes, merges or deploys. The assistant tests and commits locally, then refreshes the offline Git bundle. Use the Mac Terminal in the project directory with Git 2.45+, Node 22.19+, npm, SSH access to GitHub and Wrangler authentication.

1. Run `bash scripts/push.sh`. It clones GitHub main in a temporary directory and applies the committed handoff from `workemail-planning.bundle`. In a normal checkout without a bundle it uses local HEAD. It never stages workspace edits or force-pushes. A conflict stops the push. Replaying commits can change their IDs.
2. Open the printed compare link. Review the diff, create a PR and wait for the application, PostgreSQL and browser checks. Merge it. Finish one handoff before starting the next. Leave the bundle in place until it has been refreshed for the next change.
3. For fixes to an open PR, keep the same review branch. Run `bash scripts/push.sh --branch workemail/<existing-branch>` to append only the new commits and fast-forward that branch. The script does not force-push and stops on conflicts.
4. For homepage releases only, run `bash scripts/deploy.sh --check` for an optional dry run. Both deployment commands clone GitHub main, install locked dependencies, run site tests and package the static assets.
5. Run `bash scripts/deploy.sh --publish` after merge. It verifies main has not moved, uploads only the public site using your Wrangler login, then checks HTTPS assets, framing policy, private-note paths and API isolation. A failed smoke test may mean the upload already happened. See Recovery below.
6. Optionally run `bash scripts/verify-release.sh` with authenticated GitHub CLI access to compare production against main and inspect the main push checks.

Do not use the old combined first-release command or apply the one-off WE-36 patch separately. The first handoff includes WE-36. GitHub Actions tests pushes and PRs without deploying. If production credentials are configured later, an explicit **Run workflow** on the default branch can also publish. Missing credentials defer that manual Actions deployment. The Mac scripts use local Wrangler authentication independently.

## Configuration

Keep the apex domain on the correct Cloudflare account. Preserve MX, SPF, DKIM and DMARC records. For optional manual GitHub deployment, set `CLOUDFLARE_ACCOUNT_ID` as a variable and `CLOUDFLARE_API_TOKEN` as a secret in the production environment. Restrict that environment to the default branch.

## Local and CI checks

Open `apps/site/public/index.html` directly for a preview, or run `npm run site:dev` for local asset routing. Run `npm run check`, `npm run worker:check` and `npm run site:check` before pushing. Use `npm run site:smoke` against production only after publishing the matching checkout.

The build and release jobs use macOS ARM runners to match the initial offline lockfile. Monitor Actions minutes. Move these jobs to Linux after WE-28 validates native dependencies. Chrome checks run on Ubuntu at 360, 768 and 1440 px. They use fictional data. Pull requests get no deployment credentials.

## Recovery

A smoke-test failure can occur after a release is live. Inspect the release logs and TLS status. For a broken release, restore the previous healthy version of workemail-site in Cloudflare Workers deployments. Revert the faulty change through a pull request so future releases retain the fix. Check out the restored revision before rerunning the smoke test. For the very first launch, if no previous version exists, disable the new custom domain and restore its prior DNS state. Do not touch mailbox records.
