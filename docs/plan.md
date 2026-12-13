# Development plan

Estimate for two experienced full-stack engineers with part-time design and mail operations support. Twelve weeks to a limited pilot, subject to the transport and recovery tests below. No public launch date is assumed.

| Weeks | Deliverable | Exit test |
| --- | --- | --- |
| 1–2 | Feasibility and UX · P01, P04, P05 | On an isolated subdomain, store MIME in R2, index in D1, read via the Worker API, submit through an approved managed provider and receive a reply. Inspect SPF, DKIM and DMARC at two independent recipient providers. Verify bounces, duplicate handling, mixed local and external recipients, and replay recovery. Review the prototype with three administrators. |
| 3–4 | Installation, directory and grants · P01–03 | Bootstrap the monorepo, CI, preview environment and migrations. Install from a clean account using documented steps. Test last-owner protection and private mailbox denial through every access path. |
| 5–6 | Inbound mail and reading · P04, P06 | Implement jobs, safe MIME rendering, scanning, thread list and search. Replay a fixture corpus including nested MIME, malicious HTML and boundary sizes. Recover after forced queue failure. |
| 7–8 | Compose and contacts · P05, P08 | Restore a draft after reload. Verify alias permissions, reply-all, Bcc privacy, export fidelity and explicit failure states. Simulate a timeout after provider acceptance without resending. |
| 9–10 | Shared inbox and mobile · P07 | Two users assign, annotate and answer one thread. A stale reply requires review. Verify notes never leave the mailbox. Test touch, keyboard, dark theme and assistive technology. |
| 11–12 | Operations and pilot · P09 and regression | Restore an encrypted snapshot, rehearse rollback, complete installation and incident guides, then invite up to three consenting teams on separate deployments. |

## First implementation tickets

1. **WE-01 · Platform** — record domain ownership, test addresses, Cloudflare bindings, provider terms, cost ceiling and rollback owner. Confirm an independent recovery login.
2. **WE-02 · Platform** — create a minimal disposable Worker, D1 receipt table, private bucket and local MIME fixtures. Prove recovery on storage failure.
3. **WE-03 · Mail** — provision a restricted test identity and prove submission, signed delivery and bounce correlation. Capture redacted results in a decision record.
4. **WE-04 · Design** — observe testers switching inboxes, assigning and replying on desktop and phone. Resolve sender confusion before building components.
5. **WE-05 · Engineering** — test Next.js on Workers and record the adapter decision. Pin dependencies and automate checks in WE-07.

WE-02 and WE-03 depend on WE-01. Design can proceed independently. Do not start production onboarding until the mail path works end to end.

## Required post-pilot milestone · P10 and P11

Outside the 12-week estimate, deliver IMAP and SMTP together. Provision the VPS only at this stage. Rehearse the explicit D1 to PostgreSQL upgrade and Stalwart mailbox import with interrupted batches and buffered inbound mail. Rehearse listener activation and rollback against existing pilot mailboxes. Compare message counts, content hashes, folders and flags before and after activation. Verify rollback before switching MX.

Test Thunderbird, Apple Mail and Outlook against webmail. Verify offline reconciliation, stable IMAP UIDs across restarts, alias submission, reply threading and a single Sent copy. Reject cleartext authentication and unauthorized relay. Revoke a device credential and verify that its active sessions close and reconnect fails. Publish tested versions and setup instructions before release.

## Pilot release checklist

- Run negative authorization tests for all roles and mailbox types. Require zero cross-mailbox leaks, duplicate sends in retry tests or open critical defects. Include aliases, removed users, cached views and direct object URLs.
- Seed 10,000 messages per mailbox. Target p95 under 500 ms for list API and one second for metadata search. Target 95% of normal messages under 1 MiB visible within 10 seconds of Worker receipt. Record environment and sample sizes.
- Run a seven-day test-domain soak. Account for every accepted test message. Demonstrate alerting, dead-letter replay and restoration within the stated recovery targets.
- Before switching a real domain, export prior DNS settings, verify backup and history access, lower TTL in advance and schedule a staffed change window. Existing MX records can [block routing](https://developers.cloudflare.com/email-service/get-started/route-emails/). Obtain explicit authorization for the cutover.
- If delivery tests fail, stop new sends, disable the new route and restore previous MX and authentication records. Keep both stores accessible during propagation. Reconcile mail received by either provider before retiring any account.
- Before publishing, confirm license choice, dependency notices, security reporting process and contributor setup. Keep fixture data fictional.
