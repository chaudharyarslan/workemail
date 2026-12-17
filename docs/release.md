# Releases and deployment

WorkEmail has separate deployments for the public homepage, the authenticated workspace and inbound mail processing. Each deployment uses its own reviewed configuration and Cloudflare resources.

## Public homepage

The `workemail-site` Worker publishes only `apps/site/public`. It does not include the workspace API, mailbox data or inbound mail service.

After merging a change to `main`, run the release checks from the project directory:

```sh
bash scripts/deploy.sh --check
bash scripts/deploy.sh --publish
```

The publish command builds from GitHub `main`, deploys the static site, and checks the live HTTPS response. It requires Wrangler authentication. Review the output and confirm the site before announcing a release.

## Workspace and mail Workers

The workspace and inbound mail Worker are deployed separately from the public site. Follow [Cloudflare app and domain setup](cloudflare-preview.md) for Access, isolated D1/R2/Queue resources, migrations, secrets, and staged verification. Do not point the homepage deployment script at these Workers.

Enable live Email Routing only for a dedicated test domain after receive, retry, queue, malware scanning, and recovery checks pass. Preserve existing mail records during pilot setup.

## Checks and recovery

Run `npm run check`, `npm run worker:check` and `npm run site:check` before a release. GitHub Actions validates changes on pull requests; production deployment is a separate maintainer action.

If a homepage release fails its smoke check, inspect the deployment and TLS status in Cloudflare. Restore the previous healthy `workemail-site` deployment, then fix the issue through a reviewed change. For a first release with no prior version, remove the new custom domain and restore its previous DNS state. Do not change mailbox records during homepage recovery.
