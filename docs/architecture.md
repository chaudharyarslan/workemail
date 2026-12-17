# WorkEmail architecture · accepted decision

The pilot runs on Cloudflare without a VPS. Use D1 by default. Switch to PostgreSQL when enabling Full Server mode. Keep R2 available in both modes. See the [architecture decisions and references](research.md).

## Cloudflare mode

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
| Toolchain | Node.js 22.19+, npm workspaces, TypeScript 5.9 | Shared TypeScript packages and repeatable builds across the web app and Workers. |
| Web | Next.js 16.5, React 19.3, static export and Workers Static Assets | A static workspace UI served alongside the same-origin Hono API. |
| API | Cloudflare Workers, Hono 4, Wrangler 4 | The application API and inbound mail processor deploy independently. |
| Access | Cloudflare Access with signed identity validation | The API checks identity, active membership and explicit mailbox grants. |
| Storage | D1, R2 and Drizzle; PostgreSQL is planned for Full Server mode | Structured mailbox metadata stays separate from original message content. |
| Inbound processing | Cloudflare Email Routing, a separate Worker, Queues and a private ClamAV Container | Receive and scan mail asynchronously; live routing requires pilot acceptance checks. |
| Quality | Node test runner, TypeScript checks, Next.js production build and GitHub Actions | Validate core behavior and builds on each change. |

## Mail flows

### Receive

The separate Email Worker's receive and queue code is local-only. No Email Routing rule or live inbound route is deployed; enable routing only after retry-key and MIME-scanning tests pass.

1. Configure explicit [Email Routing](https://developers.cloudflare.com/email-service/get-started/route-emails/) rules to an Email Worker. Route by envelope recipient. Default catch-all off. Document that [sender authentication](https://developers.cloudflare.com/changelog/post/2025-06-30-mail-authentication/) can prevent delivery before the Worker runs.
2. Stream raw MIME to private R2 under an opaque key. Record mailbox, object key, receipt time and processing state in D1 before success. Store the raw SHA-256 for integrity only. Provider retry deduplication must use a bounded, recipient-scoped fingerprint over parsed stable content; do not hash raw MIME because transport-added headers can change, and never trust Message-ID alone. Stable internal receipt IDs make queue/index replays idempotent. Keep routing disabled until provider retry behavior has acceptance tests. For transient persistence failures [propagate the error](https://developers.cloudflare.com/workers/runtime-apis/handlers/email/). Clean up orphaned objects after reconciliation.
3. Enqueue the receipt ID. A scheduled sweep recovers unqueued records. [Queues may redeliver](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), so claim jobs conditionally and enforce unique receipt-to-message mapping. Parse MIME under size and nesting limits. Quarantine failures. Index headers and object references in D1. Preserve the original R2 object through retries and notify readers after commit.
4. Enforce the [25 MiB total inbound limit](https://developers.cloudflare.com/email-service/platform/limits/). Test encoded messages at the boundary. Start with 10 MiB combined outgoing attachments and enforce the transport's encoded size limit too.
5. Scan attachments in a separate private Cloudflare Container running the official ClamAV image. Use a 4 GiB standard-1 instance to meet ClamAV's documented memory recommendation. Keep its API reachable only through the mail Worker service binding; never expose the daemon port. Require a successful `clamdscan --ping` and a daily signature database built within the last 48 hours; missing, stale or unavailable signatures are retryable failures and keep the receipt quarantined. Containers have ephemeral local disks, so perform these checks after every cold start. Before production, restrict scanner egress to the signature update service, measure cold-start latency and paid Container cost, and prove the 25 MiB worst case. If these constraints fail, keep inbound routing off; preserve the scanner interface for a future mail-host deployment.

### Send

- Use [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/reference/faq/) for transactional app notifications such as invitations. Keep system mail on a separate authenticated subdomain. Cloudflare documents transactional use only.
- For human mail, validate active membership, sender grant, domain, recipient caps and attachment scan results. Persist an immutable send intent keyed by mailbox and client request ID. Use a [D1 batch](https://developers.cloudflare.com/d1/sql-api/sql-statements/) with a conditional thread revision update and dependent insert. Return a conflict on stale replies. Never include internal notes.
- Deliver local recipients once via the mailbox API. Use a managed HTTPS provider for external recipients only after verifying that its terms cover interpersonal mail. Require delivery events, domain authentication and bounce handling. Protect Bcc. Until validated, disable external sends and retain drafts.
- Dispatch through a separate outbound queue. Track results per recipient, reconcile ambiguous responses before retrying and retain one Sent copy. Never include private notes.

## Native client access after the pilot

### Full Server mode

Add a VPS running Stalwart. Use one PostgreSQL instance with separate databases and least-privileged roles. Workers reach the workemail database via [Hyperdrive](https://developers.cloudflare.com/hyperdrive/). It owns organizations, users, contacts, permissions, notes, assignments and stable ID mappings. Stalwart exclusively manages its [PostgreSQL store](https://stalw.art/docs/storage/backends/postgresql/). Use authenticated JMAP over HTTPS for web mailbox access and submission. Both native clients and webmail see the same Stalwart messages. Keep R2 for application files, exports and recovery.

Use separate SQLite and PostgreSQL Drizzle schemas implementing a shared repository contract. Keep message bytes and mailbox actions behind a separate mail interface. Avoid direct SQL against Stalwart tables. Never assume a D1 SQL dump can be restored as PostgreSQL.

### Deployment migration

Only an explicit Cloudflare → Full Server upgrade runs this migration. A fresh Full Server install starts empty. Routine deployments never switch stores. The initial scaffold supports Cloudflare mode only.

1. Validate credentials, quotas, TLS, target schema and domain routing. Rehearse with an isolated copy. Record a migration ID, source counts and restore point.
2. Pause writes and outbound dispatch. Buffer incoming mail durably with replay IDs. Snapshot D1, R2 references and outstanding jobs. Verify restoration.
3. Transform application rows into PostgreSQL in resumable batches. Preserve IDs and relationships. Import original MIME from R2 via JMAP and map folders, drafts, flags, dates and message IDs. Checkpoint each batch and reconcile uncertain imports before retry.
4. Compare counts, MIME hashes, attachments, grants and thread links. Require zero unexplained discrepancies. Test webmail, IMAP and SMTP on isolated accounts.
5. Switch application bindings, mail transport and MX in a coordinated change window. Drain buffered mail once, reconcile both routes and resume writes. Retain previous stores read-only until acceptance.
6. Before resuming writes, roll back by restoring the old configuration and replaying pending receipts. After writes resume, freeze again and reconcile destination-only changes before restoring old routing. Never silently fall back to D1.

After validation, expose [client listeners](https://stalw.art/docs/server/clients/) on the VPS. Use IMAP over TLS on 993 and authenticated SMTP submission over TLS on 465. Explicitly configure 587 with mandatory STARTTLS before authentication for compatibility. Follow [RFC 8314](https://www.rfc-editor.org/rfc/rfc8314.html). Issue revocable per-device app passwords after MFA. Enforce mailbox grants, sender restrictions, rate limits and suspension on the mail host independently of browser login.

## Boundaries and operations

The repository separates the web UI (`apps/web`), public site (`apps/site`), application API (`apps/worker`), inbound mail processing (`apps/mail-worker`), shared rules (`packages/core`), and storage adapters and migrations (`packages/database`). Keep identity, object storage, job dispatch and transport behind interfaces. App-owned data remains exportable independent of Stalwart.

Follow [the pilot operations plan](operations.md) for test-domain setup, budget monitoring, account recovery, backups and DNS rollback.

- Index grants by member and mailbox, jobs by state and next attempt. Scope thread references, drafts, search, attachments and exports to authorized mailboxes. Recheck grants on socket events and disconnect on revocation. Reject cross-origin mutations and disable alternate public Worker URLs.
- Sanitize HTML with an allowlist, isolate in a scriptless sandbox with restrictive CSP and block remote content by default. In the Cloudflare pilot, scan attachments using a private ClamAV Container. Block downloads until scanning succeeds. Quarantine pending, infected or failed scans. Serve authorized downloads as attachments with nosniff. Keep external scanner egress disabled except for controlled signature updates; no public scanner endpoint is allowed.
- Store secrets in Worker secrets. Log opaque IDs, timing and outcomes only. Audit administrative changes. Back up identity configuration, D1 and referenced R2 objects together daily to separately controlled encrypted storage, retain 30 days, reconcile deletion records on restore. Pilot recovery targets are 24 hours of potential data loss and four hours to restore.
- Alert on dead letters, oldest pending job over five minutes, unusual send volume and 70% of the [10 GB paid D1 database limit](https://developers.cloudflare.com/d1/platform/limits/). Reassess indexing or partitioning before increasing team size.

## Pilot budget

Review current [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [R2](https://developers.cloudflare.com/r2/pricing/) and [Containers](https://developers.cloudflare.com/containers/platform/pricing/) pricing before provisioning. Actual cost depends on account plan, traffic, stored mail, scanning, backups and identity services. The [operations guide](operations.md) sets the pilot's cost controls; WorkEmail will publish service pricing only after usage is measured.
