# Deploy WorkEmail to Cloudflare

The Deploy to Cloudflare button creates a copy of this repository in your GitHub account and deploys the current WorkEmail web/API pilot to your Cloudflare account. The root Wrangler configuration lets Cloudflare create the D1 database and R2 bucket; the deployment script builds the static Next.js site, applies D1 migrations, and deploys the Worker.

## Deploy

1. Select **Deploy to Cloudflare** in the repository README and sign in to Cloudflare and GitHub when prompted.
2. Choose a Git repository name and Worker name. Keep the generated resource names or choose names that are available in your account.
3. Review the build and deploy commands. Set the build command to `npm run build` and the deploy command to `npm run deploy`, then select **Deploy**. If Cloudflare fills in `npx wrangler deploy`, replace it with `npm run deploy` so the D1 migrations run as part of setup.
4. When the build completes, open the generated `workers.dev` URL. The public interface and API are deployed, but authenticated workspace pages require Cloudflare Access configuration.

## Branch previews

Workers Builds runs `npm run build` and `npx wrangler preview` for review branches. The empty [`previews` block](https://developers.cloudflare.com/workers/previews/configuration/) in the root `wrangler.jsonc` lets Wrangler upload the branch’s web assets without copying production bindings. Open the preview root to try the fictional inbox. With no preview storage, `/api/health` returns HTTP 503 and the live workspace is unavailable.

Keep production resources and secrets out of the dashboard’s Previews Base settings. For database-backed testing, use the [local Worker preview](../README.md#local-development) with local D1 and R2.

## Protect the workspace with Access

Create a Cloudflare Access self-hosted application for the generated Worker hostname. Add an allow policy for your intended initial administrator. In the WorkEmail Worker settings, set `ACCESS_TEAM_DOMAIN` to your Access team origin and `ACCESS_AUD` to the application's audience tag. Set `BOOTSTRAP_OWNER_EMAIL` to the allowed administrator's email, then visit `/workspace/setup` and create the first organization. Remove `BOOTSTRAP_OWNER_EMAIL` and redeploy after setup. Cloudflare Access manages sign-in and MFA; WorkEmail does not create a separate password.

## Mail setup status

This button deploys the web/API pilot with D1 and R2. The root Wrangler config leaves the D1 ID unset so Cloudflare can provision a database in the deploying account instead of attempting to use a placeholder ID. The deploy command applies migrations to the `DB` binding. The button does not deploy or configure the inbound mail Worker, ClamAV container, Cloudflare Email Routing, domain DNS, SPF, or DKIM. Keep inbound routing disabled until the mail Worker, scanner, queue, and retry behavior have passed isolated acceptance checks. See [Cloudflare domain onboarding](cloudflare-preview.md#cloudflare-domain-onboarding) for the later manual setup requirements.

Each installation is an independent copy and Cloudflare deployment. Updates to WorkEmail's public repository do not automatically update that copy; maintainers can pull upstream changes through GitHub.
