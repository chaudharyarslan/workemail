# WorkEmail

An open-source workspace for small teams that want to run business email on their own domain. One person can manage a private inbox and help answer a shared address without sharing a password.

**Development scaffold · December 2026** — Start with one organization per Cloudflare deployment using Workers, D1 and R2 without a VPS. Full Server mode adds a VPS, PostgreSQL and Stalwart through an explicit deployment migration. The post-pilot roadmap requires both IMAP mailbox sync and authenticated SMTP submission for desktop and mobile clients. Calendar, booking and file sharing follow mail. No production mail service is included yet.

## Maintainer commands

Run `bash scripts/push.sh` to publish committed changes to a review branch. Merge the PR after checks pass. To release the homepage from GitHub main, run `bash scripts/deploy.sh --publish`. See the [release guide](docs/release.md) for the dry run and recovery steps.

## Public homepage

[Open the site preview](apps/site/public/index.html) or run `npm run site:dev`. The [release guide](docs/release.md) describes the GitHub Actions checks, production settings, HTTPS verification and rollback. Only the static homepage is eligible for public release.

## Local development

Use Node.js 22.19+ and npm 11 with Python 3 for the documentation checks. The current lockfile was generated offline on Apple Silicon. Refresh platform-specific optional packages with an online install before using other platforms.

```sh
npm ci
npm run dev
```

Open http://localhost:3000 for the Next.js demo. Search, star, archive and draft replies using fictional messages. All UI changes reset on reload. No authentication, real mail or persistent inbox is wired up yet.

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
- Cloudflare mode uses D1 and R2. Full Server mode is planned and returns HTTP 503 until implemented. Changing settings cannot migrate data. Follow the explicit upgrade design in [architecture](docs/architecture.md).
- Use the [task workflow](TODO.md) for each change. Keep secrets, real messages and local Wrangler state out of commits.

## Project documents

- [Task checklist and per-task delivery workflow](TODO.md)
- [Product requirements and release criteria](docs/product.md)
- [Competitor research and product decisions](docs/research.md)
- [Technology stack, mail flow and operating costs](docs/architecture.md)
- [Development plan and release checklist](docs/plan.md)
- [Interactive inbox concept](docs/inbox.html) — download and open locally. Uses sample data and sends nothing.

The proposed license is AGPL-3.0. Confirm the license and add its text before distributing code.
