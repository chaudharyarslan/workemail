# Releasing workemail.dev

The public homepage is an independent static Worker named `workemail-site`. Only `apps/site/public` ships. No account sign-in, incoming mail, DB bindings, migrations, app endpoints or production messages belong on this host. The Next.js inbox and Hono API remain local until the pilot has authentication, isolation and recovery tests.

## First launch

For the offline bundle, run `bash scripts/first-release.sh --check` before publishing. After checking the target domain and credentials, `bash scripts/first-release.sh --publish` imports the bundle into a fresh SSH clone, verifies the push and deploys the public site directly with Wrangler. An initialized remote receives a review branch named `workemail/initial-release`. Merge it to enable the default-branch workflow. A SHA-256 remote receives new commit IDs for the imported SHA-1 history. The original bundle is retained.


1. Compare the planning branch with the existing GitHub default branch. The offline Git bundle has independent history. If necessary, clone the existing remote and cherry-pick the planning commits in order on a new branch. Resolve conflicting README and license changes explicitly. Never force-push the bundle over remote history.
2. Verify the active Cloudflare zone and inspect existing apex records, custom domains, redirects and Workers. Stop if another site occupies the hostname. Preserve mail MX, SPF, DKIM and DMARC records. The [Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) configuration targets only `workemail.dev`. Treat www as a separate future decision.
3. When ready for automatic deployment, in [repository environments](https://github.com/chaudharyarslan/workemail/settings/environments), create **production**. Restrict deployments to the default branch. Set a **variable** named `CLOUDFLARE_ACCOUNT_ID` and a **secret** named `CLOUDFLARE_API_TOKEN`. Use the [Cloudflare GitHub Actions instructions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) and scope the Worker deployment token to the intended account and zone. Keep tokens out of source, logs and chat.
4. Enable Actions. Open a pull request and require **Tests and production builds** and **Homepage desktop and mobile** in branch protection. Review workflow changes carefully. If the repository is private, the GitHub links require authentication. Confirm visibility before launch.
5. Merge after checks pass. Default-branch pushes and manual runs on that branch always require both test jobs. A configuration job checks for both settings without creating a deployment. Missing settings defer publishing and the production smoke test. When both settings are present, publishing runs automatically on the next eligible run. Invalid credentials still fail the release. The production job rejects outdated commits, serializes releases and exposes the Cloudflare token only to Wrangler.
6. Monitor [Actions](https://github.com/chaudharyarslan/workemail/actions). The smoke test checks the HTML, CSS, JavaScript and logo against the checkout, requires the framing policy and expects HTTP 404 at /api/health. Allow time for the first certificate to issue. Confirm the public URL and record the successful SHA before closing WE-31.

## Local and CI checks

Open `apps/site/public/index.html` directly for a preview, or run `npm run site:dev` for local asset routing. Run `npm run check`, `npm run worker:check` and `npm run site:check` before pushing. Use `npm run site:smoke` against production only after publishing the matching checkout.

The build and release jobs use macOS ARM runners to match the initial offline lockfile. Monitor Actions minutes. Move these jobs to Linux after WE-28 validates native dependencies. Chrome checks run on Ubuntu at 360, 768 and 1440 px. They use fictional data. Pull requests get no deployment credentials.

## Recovery

A smoke-test failure can occur after a release is live. Inspect the release logs and TLS status. For a broken release, restore the previous healthy version of workemail-site in Cloudflare Workers deployments. Revert the faulty change through a pull request so future releases retain the fix. Check out the restored revision before rerunning the smoke test. For the very first launch, if no previous version exists, disable the new custom domain and restore its prior DNS state. Do not touch mailbox records.

## Read-only release audit

Run `bash scripts/verify-release.sh` from a machine with GitHub CLI access. It compares the live site to the local public files and checks the current push runs for the initial release branch and main. The initial release branch should skip publishing. Main must pass both checks. A skipped publish is expected only when the configuration job explicitly reports a deferral. The independent HTTPS audit still checks the live site. A manual Wrangler deployment by itself does not confirm GitHub automation. This first-launch audit expects both branches to exist.
