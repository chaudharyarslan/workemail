# Proposed architecture

The pilot runs on Cloudflare without a VPS. Keep the same D1 database and R2 bucket throughout the native client rollout. See the [architecture review](research.md) and WE-06 feasibility tests.

## Data ownership

```text
Browser → Access → Web Worker → Hono mailbox API → D1 metadata + private R2 objects
Email Routing → Mail Worker → R2 original + D1 receipt → inbound queue → mailbox API
Web send → D1 outbox → outbound queue → local mailbox or managed HTTPS delivery
```

D1 owns mailboxes, message IDs, folders, flags, drafts, recipients, grants, assignments, notes and delivery state. R2 holds raw MIME, bodies, attachments and exports. Keep mail processing isolated from web releases. All clients use the same mailbox operations. Authorize each operation and scope every object read to its mailbox.

Persist stable folder IDs, per-folder UIDVALIDITY and monotonic UIDs, internal dates, change versions and deletion records from day one. Allocate UIDs and record changes atomically in D1. Never recycle deleted UIDs. Keep protocol clients independent of object keys and team notes.

## Stack

| Layer | Selection | Reason |
| --- | --- | --- |
| Toolchain | [Node 26 LTS](https://nodejs.org/en/blog/release/v26.13.0), pnpm workspaces, [TypeScript 7.0](https://www.typescriptlang.org/) strict | Share request types and validation across UI and Workers. Node runs build tools. |
| Web | Next.js App Router with [React](https://react.dev/versions), evaluated on [Cloudflare Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) | Test vinext compatibility in preview. Its beta status requires an explicit exception. Keep Vite SPA as fallback if preview fails. |
| UI | [Tailwind CSS 4.3](https://tailwindcss.com/blog), Radix primitives, Lucide, TanStack Query | Accessible controls, shareable routes and explicit cache invalidation. |
| API | Workers, Hono, Zod, Wrangler | Separate HTTP and mail deployments with shared application rules. Use generated binding types. |
| Access | [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) and an external MFA identity provider | Validate JWT signature, issuer, audience and expiry. Link issuer and subject to an active member. Keep recovery independent of WorkEmail. |
| Storage | D1 prepared SQL and migrations, private R2 Standard | Mailbox and application state in D1, durable message content in R2. |
| Jobs and presence | Queues, scheduled reconciliation, one [Durable Object](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) per active shared mailbox | Move parsing out of the receive path. Push invalidations and short-lived typing indicators over WebSockets. |
| Quality | Biome, Vitest with Workers runtime integration, Playwright, axe-core, GitHub Actions | Exercise real bindings in staging and verify browser flows on each release. |

At bootstrap check current stable tags and peer ranges, build in workerd and pin the tested versions, lockfile and Workers compatibility date. Exclude prereleases from production unless explicitly approved after testing. These are documented release lines, not an installed dependency set.

## Mail flows

### Receive

1. Configure explicit [Email Routing](https://developers.cloudflare.com/email-service/get-started/route-emails/) rules to an Email Worker. Route by envelope recipient. Default catch-all off. Document that [sender authentication](https://developers.cloudflare.com/changelog/post/2025-06-30-mail-authentication/) can prevent delivery before the Worker runs.
2. Stream raw MIME to private R2 under an opaque key. Record mailbox, object key, receipt time and processing state in D1 before success. Use a bounded replay window keyed by mailbox, envelope and payload digest. Never trust Message-ID alone. For transient persistence failures [propagate the error](https://developers.cloudflare.com/workers/runtime-apis/handlers/email/). Clean up orphaned objects after reconciliation.
3. Enqueue the receipt ID. A scheduled sweep recovers unqueued records. [Queues may redeliver](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), so claim jobs conditionally and enforce unique receipt-to-message mapping. Parse MIME under size and nesting limits. Quarantine failures. Index headers and object references in D1. Preserve the original R2 object through retries and notify readers after commit.
4. Enforce the [25 MiB total inbound limit](https://developers.cloudflare.com/email-service/platform/limits/). Test encoded messages at the boundary. Start with 10 MiB combined outgoing attachments and enforce the transport's encoded size limit too.

### Send

- Use [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/reference/faq/) for transactional app notifications such as invitations. Keep system mail on a separate authenticated subdomain. Cloudflare documents transactional use only.
- For human mail, validate active membership, sender grant, domain, recipient caps and attachment scan results. Persist an immutable send intent keyed by mailbox and client request ID. Use a [D1 batch](https://developers.cloudflare.com/d1/sql-api/sql-statements/) with a conditional thread revision update and dependent insert. Return a conflict on stale replies. Never include internal notes.
- Deliver local recipients once via the mailbox API. Use a managed HTTPS provider for external recipients only after verifying that its terms cover interpersonal mail. Require delivery events, domain authentication and bounce handling. Protect Bcc. Until validated, disable external sends and retain drafts.
- Dispatch through a separate outbound queue. Track results per recipient, reconcile ambiguous responses before retrying and retain one Sent copy. Never include private notes.

## Native client access after the pilot

Add a VPS for real IMAP and authenticated SMTP submission. The protocol layer must use the existing mailbox API over authenticated HTTPS. IMAP reads and mutates the same D1 records and streams existing R2 content. SMTP submission must enforce sender grants and enter the same outbox. Keep inbound MX unchanged for this milestone.

[Stalwart storage backends](https://stalw.art/docs/storage/backends/) do not list D1. Test whether a custom integration can satisfy this contract. A stock installation cannot be assumed to read WorkEmail tables. Reject designs requiring a second authoritative store, mailbox mirror or bulk migration. If Stalwart fails the test, evaluate a protocol gateway backed directly by the Worker API.

After validation, expose [client listeners](https://stalw.art/docs/server/clients/) on the VPS. Use IMAP over TLS on 993 and authenticated SMTP submission over TLS on 465. Explicitly configure 587 with mandatory STARTTLS before authentication for compatibility. Follow [RFC 8314](https://www.rfc-editor.org/rfc/rfc8314.html). Issue revocable per-device app passwords after MFA. Enforce mailbox grants, sender restrictions, rate limits and suspension on the mail host independently of browser login.

## Boundaries and operations

Proposed layout is `apps/web`, `apps/worker`, `packages/core`, `packages/adapters`, `migrations` and `tests/fixtures`. Keep identity, object storage, job dispatch and transport behind interfaces. App-owned data remains exportable independent of Stalwart.

- Index grants by member and mailbox, jobs by state and next attempt. Scope thread references, drafts, search, attachments and exports to authorized mailboxes. Recheck grants on socket events and disconnect on revocation. Reject cross-origin mutations and disable alternate public Worker URLs.
- Sanitize HTML with an allowlist, isolate in a scriptless sandbox with restrictive CSP and block remote content by default. Evaluate a managed malware scanner with approved data handling. Block downloads until scanning succeeds. Quarantine pending or failed scans. Serve authorized downloads as attachments with nosniff.
- Store secrets in Worker secrets. Log opaque IDs, timing and outcomes only. Audit administrative changes. Back up identity configuration, D1 and referenced R2 objects together daily to separately controlled encrypted storage, retain 30 days, reconcile deletion records on restore. Pilot recovery targets are 24 hours of potential data loss and four hours to restore.
- Alert on dead letters, oldest pending job over five minutes, unusual send volume and 70% of the [10 GB paid D1 database limit](https://developers.cloudflare.com/d1/platform/limits/). Reassess indexing or partitioning before increasing team size.

## Pilot budget

[Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) starts at $5/month per account. [Transactional sending](https://developers.cloudflare.com/email-service/platform/pricing/) includes 3,000 monthly on Paid, then $0.35 per thousand. At 5,000 billable notifications the incremental cost is $0.70. [R2 Standard](https://developers.cloudflare.com/r2/pricing/) at $0.015/GB-month adds $0.75 for 50 billable GB-months at the December rate. Recheck the announced 2027 rate change.

The $6.45 example excludes managed delivery, scanning, domain, backups, identity provider, operations and usage overages. Budget for the VPS only after the pilot. Measure cost per active mailbox during the pilot before setting prices.
