# Proposed architecture

Baseline reviewed 13 December 2026. The pilot runs in the organization's Cloudflare account. Based on the [architecture review](research.md), test Stalwart as the authoritative mailbox and delivery service from the first pilot. Final approval depends on the WE-06 feasibility review. This requires operating mail infrastructure. A Cloudflare-only deployment cannot be assumed to support this use case.

## Data ownership

```text
Browser → Cloudflare Access → Web Worker → Hono API → Stalwart JMAP
                                              ↳ D1 grants, team state and jobs
Email Routing → Mail Worker → R2 staging → inbound queue → Stalwart mailbox
Web send → D1 outbox → outbound queue → Stalwart submission → local or external
Later IMAP and SMTP clients → Stalwart → same mailbox and sender policies
```

Keep web assets and the API separate from the mail Worker handling inbound delivery, background queues and scheduled recovery. Store canonical messages, drafts, folders, flags and search state in Stalwart. Key D1 team metadata by deployment, mailbox and stable server IDs. D1 owns notes, assignments and app permissions. R2 holds temporary mail staging and exports. Losing the mail host interrupts webmail reads and submissions. Show degraded status and preserve pending work.

## Stack

| Layer | Selection | Reason |
| --- | --- | --- |
| Toolchain | [Node 26 LTS](https://nodejs.org/en/blog/release/v26.13.0), pnpm workspaces, [TypeScript 7.0](https://www.typescriptlang.org/) strict | Share request types and validation across UI and Workers. Node runs build tools. |
| Web | Next.js App Router with [React](https://react.dev/versions), evaluated on [Cloudflare Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/) | Test vinext compatibility in preview. Its beta status requires an explicit exception. Keep Vite SPA as fallback if preview fails. |
| UI | [Tailwind CSS 4.3](https://tailwindcss.com/blog), Radix primitives, Lucide, TanStack Query | Accessible controls, shareable routes and explicit cache invalidation. |
| API | Workers, Hono, Zod, Wrangler | Separate HTTP and mail deployments with shared application rules. Use generated binding types. |
| Access | [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) and an external MFA identity provider | Validate JWT signature, issuer, audience and expiry. Link issuer and subject to an active member. Keep recovery independent of WorkEmail. |
| Storage | D1 prepared SQL and migrations, private R2 Standard | App metadata and job receipts in D1, short-lived private blobs in R2. |
| Jobs and presence | Queues, scheduled reconciliation, one [Durable Object](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) per active shared mailbox | Move parsing out of the receive path. Push invalidations and short-lived typing indicators over WebSockets. |
| Quality | Biome, Vitest with Workers runtime integration, Playwright, axe-core, GitHub Actions | Exercise real bindings in staging and verify browser flows on each release. |

At bootstrap check current stable tags and peer ranges, build in workerd and pin the tested versions, lockfile and Workers compatibility date. Exclude prereleases from production unless explicitly approved after testing. These are documented release lines, not an installed dependency set.

## Mail flows

### Receive

1. Configure explicit [Email Routing](https://developers.cloudflare.com/email-service/get-started/route-emails/) rules to an Email Worker. Route by envelope recipient. Default catch-all off. Document that [sender authentication](https://developers.cloudflare.com/changelog/post/2025-06-30-mail-authentication/) can prevent delivery before the Worker runs.
2. Stream raw MIME to private R2 under an opaque key. Record mailbox, object key, receipt time and processing state in D1 before success. Use a bounded replay window keyed by mailbox, envelope and payload digest. Never trust Message-ID alone. For transient persistence failures [propagate the error](https://developers.cloudflare.com/workers/runtime-apis/handlers/email/). Clean up orphaned objects after reconciliation.
3. Enqueue the receipt ID. A scheduled sweep recovers unqueued records. [Queues may redeliver](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), so claim jobs conditionally and enforce unique receipt-to-message mapping. Scan and import MIME into the target mailbox via JMAP. Quarantine failures. Persist the returned server ID before removing staging data. If import succeeds but recording the ID fails, reconcile the staged content against the mailbox before retrying. Hold ambiguous matches for review. Notify authorized readers after confirmation.
4. Enforce the [25 MiB total inbound limit](https://developers.cloudflare.com/email-service/platform/limits/). Test encoded messages at the boundary. Start with 10 MiB combined outgoing attachments and enforce the transport's encoded size limit too.

### Send

- Use [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/reference/faq/) for transactional app notifications such as invitations. Keep system mail on a separate authenticated subdomain. Cloudflare documents transactional use only.
- For human mail, validate active membership, sender grant, domain, recipient caps and attachment scan results. Persist an immutable send intent keyed by mailbox and client request ID. Use a [D1 batch](https://developers.cloudflare.com/d1/sql-api/sql-statements/) with a conditional thread revision update and dependent insert. Return a conflict on stale replies. Never include internal notes.
- Dispatch through a separate outbound queue. Submit a restricted sender’s stored draft via [Stalwart JMAP](https://stalw.art/docs/email/jmap/mail/) over HTTPS. Stalwart owns local delivery and external routing. Do not also inject a second local copy through the Worker. Preserve visible To/Cc headers and protect Bcc.
- Record draft and submission IDs. Reconcile ambiguous timeouts before retrying. Surface unresolved cases to the operator. Track bounces per recipient, limit abuse and validate signed delivery, reverse DNS and mixed local/external delivery before pilot. Require a relay permitting interpersonal mail if direct delivery fails.
- Reconcile JMAP changes with D1 on a schedule so local deliveries and future IMAP changes also update team state. Persist a cursor per account. Rebuild derived state if the cursor expires. Never send internal notes to the mail server.

## Native client access after the pilot

Keep client listeners private during the pilot. Test against a disposable account before locking the architecture. Confirm web and native edits share one state, including deletions and Sent copies. Restrict direct client access to mailboxes whose grants can be enforced on the host. Human review of stale replies applies only in the WorkEmail UI. Native clients cannot rely on that guard.

Expose [Stalwart client listeners](https://stalw.art/docs/server/clients/) on a dedicated mail host. Use IMAP over TLS on 993 and authenticated SMTP submission over TLS on 465. Explicitly configure 587 with mandatory STARTTLS before authentication for compatibility. Follow [RFC 8314](https://www.rfc-editor.org/rfc/rfc8314.html). Issue revocable per-device app passwords after MFA. Enforce mailbox grants, sender restrictions, rate limits and suspension on the mail host independently of browser login.

## Boundaries and operations

Proposed layout is `apps/web`, `apps/worker`, `packages/core`, `packages/adapters`, `migrations` and `tests/fixtures`. Keep identity, object storage, job dispatch and transport behind interfaces. App-owned data remains exportable independent of Stalwart.

- Index grants by member and mailbox, jobs by state and next attempt. Scope thread references, drafts, search, attachments and exports to authorized mailboxes. Recheck grants on socket events and disconnect on revocation. Reject cross-origin mutations and disable alternate public Worker URLs.
- Sanitize HTML with an allowlist, isolate in a scriptless sandbox with restrictive CSP and block remote content by default. Scan attachments using a private ClamAV service on the mail host. Quarantine pending or failed scans. Serve authorized downloads as attachments with nosniff.
- Store secrets in Worker secrets. Log opaque IDs, timing and outcomes only. Audit administrative changes. Back up Stalwart messages, metadata, identity configuration, D1 and referenced R2 objects together daily to separately controlled encrypted storage, retain 30 days, reconcile deletion records on restore. Pilot recovery targets are 24 hours of potential data loss and four hours to restore.
- Alert on dead letters, oldest pending job over five minutes, unusual send volume and 70% of the [10 GB paid D1 database limit](https://developers.cloudflare.com/d1/platform/limits/). Reassess indexing or partitioning before increasing team size.

## Pilot budget

[Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/) starts at $5/month per account. [Transactional sending](https://developers.cloudflare.com/email-service/platform/pricing/) includes 3,000 monthly on Paid, then $0.35 per thousand. At 5,000 billable notifications the incremental cost is $0.70. [R2 Standard](https://developers.cloudflare.com/r2/pricing/) at $0.015/GB-month adds $0.75 for 50 billable GB-months at the December rate. Recheck the announced 2027 rate change.

The $6.45 example excludes the mail host, domain, backups, identity provider, operations and usage overages. Quote the mailbox server and measure cost per active mailbox during the pilot before setting prices.
