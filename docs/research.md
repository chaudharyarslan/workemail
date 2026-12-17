# Where WorkEmail can compete

Reviewed 13 December 2026. This compares vendors' published capabilities. No accounts were created or delivery rates measured. The names Mailflare and EmailFlare refer to the sites linked below.

| Product | Published capabilities | WorkEmail decision |
| --- | --- | --- |
| [Mailflare](https://mailflare.co/) · [deployment docs](https://mailflare.co/docs) | Custom-domain inbox, shared addresses, calendar, booking, Drive and AI. Cloudflare and Docker deployment. The site lists a paid team license for self-hosting. | Include team permissions and shared inboxes in the community release. Build scheduling after mail reliability. Document the operational cost of self-hosting. |
| [EmailFlare](https://www.emailflare.dev/) · [docs](https://www.emailflare.dev/docs/introduction/) | Runs in the customer's Cloudflare account. Combines a live team inbox with scoped sending keys, templates, logs and suppression handling. Blocks remote images by default. | Adopt guided DNS checks and safe reading. Prioritize private mail and team handoffs ahead of a public developer API. |
| [Fastmail](https://www.fastmail.com/pricing/us/) | Business domains, shared addresses, personal and shared contacts, calendars and file storage. | Make sender identity obvious and keep directory entries separate from private contacts. |
| [Front](https://help.front.com/en/articles/2403) | Shows teammates working on a conversation in real time. | Show who's replying and check thread version again on send. A stale tab can miss presence events. |
| [Google Workspace](https://workspace.google.com/) | Integrated mail, storage, calendars, meetings, chat, document editing and administration. | Use one directory, consistent permissions and shared navigation. Integrate meeting links before investing in video infrastructure. |
| [Stalwart](https://stalw.art/docs/email/jmap/mail/) | Mail server with JMAP access to messages, drafts, identities and submission over HTTP. | Evaluate after the pilot as the Full Server mailbox store. Verify identity mapping and recovery. |

## First audience

A 2–25 person agency owns a domain, has a technical administrator and wants individual mailboxes plus a shared address such as support@example.com. Its biggest migration risks are losing messages, exposing private correspondence and sending duplicate replies. These are hypotheses to validate with three pilot organizations.

## What to measure

Ask an administrator to activate a test subdomain, receive a message and reply without help. Then have two people answer the same thread and a third try to read it after removal. Record setup time excluding DNS propagation, failed steps, duplicate submissions and access failures. Revisit priorities if customers require native mail clients or historical import before they can even pilot.

## Architecture review · 13 December 2026

Evidence comes from published configuration, project READMEs and technical documentation. These links follow upstream development. No competitor was deployed or benchmarked.

| Project and evidence | How it works | Consequence for WorkEmail |
| --- | --- | --- |
| Mailflare · [Worker configuration](https://github.com/hieunc229/mailflare/blob/main/wrangler.jsonc) and [hosting options](https://mailflare.co/docs) | Worker bindings separate inbound, outbound and agent queues. Inbound has a dead-letter queue. D1, object storage and Durable Objects support the app. Docker supplies its own persistence and SMTP listener. | Separate receive retries from sending so a malformed attachment cannot stall outgoing mail. Abstract job and blob storage for Docker. An inbound listener alone does not provide IMAP. |
| EmailFlare · [component map](https://www.emailflare.dev/docs/introduction/) and [repository architecture](https://github.com/0xdps/emailflare) | A single Worker combines a vinext dashboard, Hono API, mail handlers and jobs. D1 holds threads and permissions, R2 takes large payloads, Durable Objects push live updates. | Keep one API for web clients. Give the background mail Worker separate deployment and credentials so frontend releases cannot interrupt receipt. Treat live updates as hints and refetch authorized state. |
| Cloudflare Agentic Inbox · [design](https://github.com/cloudflare/agentic-inbox/blob/main/README.md) and [bindings](https://github.com/cloudflare/agentic-inbox/blob/main/wrangler.jsonc) | Each mailbox uses a Durable Object with SQLite. R2 holds attachments. | A useful isolation boundary for presence. Making these objects authoritative would require an additional protocol bridge for native clients. |
| Stalwart · [storage and protocols](https://stalw.art/architecture/) and [JMAP mail](https://stalw.art/docs/email/jmap/mail/) | A mail server exposes multiple protocols over common storage. JMAP submits a stored draft through the mail pipeline. | Keep Stalwart storage isolated from WorkEmail tables. Budget for mail host uptime, credential management and backup. |

### Decision criteria

Start on Cloudflare without a VPS. [Stalwart’s storage matrix](https://stalw.art/docs/storage/backends/) supports PostgreSQL and does not list D1. The accepted [deployment decision](architecture.md) trades a one-time upgrade migration for simpler operation in each mode.

## Managed delivery review · 13 December 2026

This review checks published terms for outbound mail written by a WorkEmail user to another person. It does not approve a provider or replace a provider's written answer for this exact use case.

| Provider | Published boundary | WorkEmail result |
| --- | --- | --- |
| [Cloudflare Email Service](https://developers.cloudflare.com/email-service/reference/faq/) | Email Sending is for transactional mail only. | Use for account notices such as invitations; do not route human correspondence through it. |
| [Postmark](https://postmarkapp.com/support/article/804-what-are-transactional-emails) | Transactional messages are unique, one-to-one, expected by the recipient, and usually user-triggered. Eligibility depends on the application and message. | Ask Postmark to confirm that customer-authored correspondence from a multi-tenant WorkEmail service qualifies before testing. |
| [Mailgun / Sinch Email](https://www.mailgun.com/legal/aup/) | Non-transactional email requires explicit, provable recipient consent; the AUP also requires a privacy-policy link in each email. | Do not assume ordinary mailbox correspondence is covered. Obtain written approval for this model first. |
| [Amazon SES](https://aws.amazon.com/aup/) | The AUP prohibits unsolicited mass email. SES requires verified sender identities; its terms allow email content to be stored or scanned for security and abuse controls. | Most plausible API candidate for evaluation, but published terms do not expressly approve this multi-tenant, user-to-user product model. Request written confirmation and review data handling before selecting it. |

**Decision:** no managed provider is approved for human correspondence yet. Keep external sending disabled and retain drafts. Cloudflare Email Sending remains suitable for transactional WorkEmail notifications. Do not enable a provider based only on its HTTP API or the absence of an explicit prohibition.

**Before live testing:** obtain provider approval for customer-authored email and delegated sender domains; use a test subdomain, verified recipients controlled by the maintainer, and an explicitly authorized test window. Exercise same-tenant delivery, external delivery, Bcc privacy, SPF/DKIM/DMARC headers, per-recipient bounce correlation, provider acceptance followed by a lost response, and reconciliation before retry. Never retry an ambiguous submission until its provider status or idempotency behavior is known. No messages were sent during this review.

## Malware scanning review · 16 December 2026

| Project | Published scanning approach | WorkEmail decision |
| --- | --- | --- |
| [Mailflare](https://cowork.inc/docs/security) | Its security guidance says it does not run antivirus, flags risky attachment types, and recommends ClamAV or provider scanning for ordinary-looking documents and images. | Risky-extension checks are useful defense in depth, not a substitute for scanning. |
| [EmailFlare](https://www.emailflare.dev/docs/introduction/) | Public documentation describes its Worker, D1, R2 and Queue design but does not specify an antivirus engine. | Treat scanning as undocumented; do not infer that the product lacks private scanning. |
| [Mailu](https://mailu.io/master/antispam.html) | Documents Rspamd spam filtering and optional ClamAV integration. | Keep spam scoring and malware detection as separate controls. |
| [Stalwart](https://stalw.art/docs/mta/filter/) · [Milter integration](https://stalw.art/docs/mta/filter/milter/) | Provides mail filtering and supports an external ClamAV service through Milter. | Reuse the scanner interface when the future Stalwart/VPS mode is introduced. |

**Decision:** use the official [ClamAV container image](https://hub.docker.com/r/clamav/clamav/tags) in a private Cloudflare Container for the pilot. Cloudflare's [standard-1 size](https://developers.cloudflare.com/containers/platform/pricing/) provides 4 GiB, aligned with ClamAV's [recommended container memory](https://docs.clamav.net/manual/Installing/Docker.html). Keep the clamd port private and call it only from the mail Worker. Cloudflare says container disks are [ephemeral](https://developers.cloudflare.com/containers/faq/), so verify signatures are current before returning a clean verdict after each cold start. The worker scaffold is not an approval to route mail: network egress restrictions, freshness checks, cold-start latency, worst-case message sizing, and paid cost still need acceptance tests. If those checks fail, leave inbound routing disabled and evaluate scanning alongside Stalwart instead.
