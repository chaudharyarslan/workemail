# WorkEmail

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chaudharyarslan/workemail)

An open-source workspace for small teams that want to run business email on their own domain. One person can manage a private inbox and help answer a shared address without sharing a password.

[**Try the live demo →**](https://workemail.dev/#preview) · [Good first issues](https://github.com/chaudharyarslan/workemail/labels/good%20first%20issue) · [Discussions](https://github.com/chaudharyarslan/workemail/discussions)

In the demo, assign a Support conversation to yourself, find it under **Assigned to me**, then switch to your personal inbox. All messages are fictional. You can try it without an account and nothing is sent.

## Why WorkEmail?

Small teams often need two things from the same inbox. Each person needs a private address, and everyone on duty needs to see who is handling a message to `support@workemail.dev`. WorkEmail puts those workflows together and lets you deploy the pilot in your own Cloudflare account.

| Project | Where it fits |
| --- | --- |
| [Google Workspace](https://workspace.google.com/) | A managed suite with Gmail, Calendar, Drive and Docs. |
| [UnInbox](https://github.com/un/inbox) | A team communication app that can work with existing email infrastructure. |
| [mailcow](https://docs.mailcow.email/) | A Docker-based mail server stack for teams that operate their own servers. |
| WorkEmail | An open-source, email-first preview built on Workers, D1 and R2. You can try the web workspace without running a mail server. |

**Early pilot development · December 2026** — WorkEmail is building a team workspace on Cloudflare Workers, D1 and R2. The repository includes first-run organization setup, mailbox access controls and an inbound mail processing path. Pilot deployment and isolated mail acceptance are still required before enabling live routing. IMAP synchronization and authenticated SMTP submission are planned for a later Stalwart and PostgreSQL mode.

[**Try the live demo →**](https://workemail.dev/#preview) — explore the sample inbox with fictional messages; no account is needed and no email is sent.

## Maintainer commands

Run `bash scripts/push.sh` to publish committed changes to a review branch. Merge the PR after checks pass. To release the homepage from GitHub main, run `bash scripts/deploy.sh --publish`. See the [release guide](docs/release.md) for the dry run and recovery steps.

## Public homepage

[Open the site preview](apps/site/public/index.html) or run `npm run site:dev`. The [release guide](docs/release.md) describes the GitHub Actions checks, production settings, HTTPS verification and rollback. The homepage deployment script publishes only the static site; the workspace and mail Workers have separate configuration and deployment requirements.

## Local development

Use Node.js 22.19+ and npm 11 with Python 3 for the documentation checks. The current lockfile was generated offline on Apple Silicon. Refresh platform-specific optional packages with an online install before using other platforms.

```sh
npm ci
npm run dev
```

Open http://localhost:3000 for the Next.js demo. Explore search, starring, archiving and draft replies with fictional messages; the demo state resets on reload and does not connect to production mail.

| Command | Purpose |
| --- | --- |
| `npm test` | Exercise configuration, Hono health responses, SQLite migration, mailbox isolation and documentation. |
| `npm run check` | Run tests, strict TypeScript checks and the Next.js static build. |
| `npm run worker:check` | Package the Worker after a build without uploading. |
| `npm run db:local` | Apply D1 migrations in Wrangler's local emulator. |
| `npm run preview` | Build and serve the web UI and Worker locally. Check `/api/health` for storage readiness. |

For a fresh Worker preview run `npm run build`, `npm run db:local`, then `npm run preview`. The local Wrangler configuration uses a placeholder database ID. Never deploy this demo as production mail.

## Structure and deployment

- `apps/web` contains the Next.js App Router UI. `apps/worker` serves static assets and the Hono API.
- `packages/core` validates provider combinations. `packages/database` holds the mailbox repository and separate D1 and PostgreSQL starter schemas. The [Drizzle adapters](packages/database/README.md) share mailbox grant tests. The Worker uses D1.
- Cloudflare mode uses D1 and R2. Full Server mode is planned as a separate deployment with an explicit data migration. Follow the upgrade design in [architecture](docs/architecture.md).
- Deploy the current web/API pilot to your Cloudflare account with the button above. Read the [Cloudflare deployment guide](docs/deploy-cloudflare.md) before enabling Access or connecting a mail domain. Inbound mail routing is not enabled by this deployment.
- Keep secrets, real messages and local Wrangler state out of commits.

## Project documents

- [Product requirements and release criteria](docs/product.md)
- [Architecture decisions and technical references](docs/research.md)
- [Technology stack, mail flow and operating costs](docs/architecture.md)
- [Product roadmap and readiness criteria](docs/plan.md)
- [Interactive inbox example](docs/inbox.html) — uses sample data and sends nothing.

## Contributing and security

- [Contributing guide](CONTRIBUTING.md) — local setup, checks and pull request expectations.
- [Code of conduct](CODE_OF_CONDUCT.md)
- [Security policy](SECURITY.md) — report vulnerabilities privately.

## License

WorkEmail is licensed under the GNU Affero General Public License v3.0. See [LICENSE](LICENSE).
