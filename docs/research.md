# Where WorkEmail can compete

Reviewed 13 December 2026. This compares vendors' published capabilities. No accounts were created or delivery rates measured. The names Mailflare and EmailFlare refer to the sites linked below.

| Product | Published capabilities | WorkEmail decision |
| --- | --- | --- |
| [Mailflare](https://mailflare.co/) · [deployment docs](https://mailflare.co/docs) | Custom-domain inbox, shared addresses, calendar, booking, Drive and AI. Cloudflare and Docker deployment. The site lists a paid team license for self-hosting. | Include team permissions and shared inboxes in the community release. Build scheduling after mail reliability. Document the operational cost of self-hosting. |
| [EmailFlare](https://www.emailflare.dev/) · [docs](https://www.emailflare.dev/docs/introduction/) | Runs in the customer's Cloudflare account. Combines a live team inbox with scoped sending keys, templates, logs and suppression handling. Blocks remote images by default. | Adopt guided DNS checks and safe reading. Prioritize private mail and team handoffs ahead of a public developer API. |
| [Fastmail](https://www.fastmail.com/pricing/us/) | Business domains, shared addresses, personal and shared contacts, calendars and file storage. | Make sender identity obvious and keep directory entries separate from private contacts. |
| [Front](https://help.front.com/en/articles/2403) | Shows teammates working on a conversation in real time. | Show who's replying and check thread version again on send. A stale tab can miss presence events. |
| [Google Workspace](https://workspace.google.com/) | Integrated mail, storage, calendars, meetings, chat, document editing and administration. | Use one directory, consistent permissions and shared navigation. Integrate meeting links before investing in video infrastructure. |
| [Stalwart](https://stalw.art/docs/email/jmap/mail/) | Mail server with JMAP access to messages, drafts, identities and submission over HTTP. | Evaluate after the pilot as a protocol layer only. Verify identity mapping and recovery. |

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
| Stalwart · [storage and protocols](https://stalw.art/architecture/) and [JMAP mail](https://stalw.art/docs/email/jmap/mail/) | A mail server exposes multiple protocols over common storage. JMAP submits a stored draft through the mail pipeline. | Verify whether a custom integration can serve the existing D1 mailbox model. Budget for mail host uptime, credential management and backup. |

### Decision criteria

Start on Cloudflare without operating a mail server. Keep D1 and R2 authoritative when adding native access. This trades an easier initial deployment for later protocol integration work. [Stalwart’s storage matrix](https://stalw.art/docs/storage/backends/) does not list D1. Its embedded SQLite option does not provide access to an existing D1 database. A second mailbox store synchronized by JMAP would violate the shared database requirement.

Use these projects as design references. Implement original code and check licenses before reusing any upstream material.
