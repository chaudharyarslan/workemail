# Architecture decisions and references

WorkEmail is designed as an open-source workspace for small teams using their own domain. These decisions draw on public platform documentation and published mail-system architectures. They focus on the capabilities WorkEmail needs and can evolve as the project is tested with pilot teams.

## Cloudflare pilot

The initial deployment uses Cloudflare Workers, D1, R2, Queues and Cloudflare Access. D1 stores mailbox metadata and permissions; R2 stores original message content; a separate Worker processes inbound mail asynchronously. This keeps web releases independent from mail receipt and gives queued work a retry and recovery path.

Cloudflare Access provides sign-in for the web workspace. WorkEmail also checks an active member identity and explicit mailbox grants before returning mailbox data. Domain setup previews DNS and requires a clear confirmation before making changes.

## Mail service boundaries

Cloudflare Email Routing is the planned inbound path. Email Sending is reserved for transactional notifications. Human-to-human outbound delivery remains a provider decision and will be enabled only after terms, domain authentication, delivery events and bounce handling are validated.

Inbound attachments are designed to pass through a private ClamAV service before they become available. Routing stays gated until the isolated Worker, queue, scanner and retry flows pass acceptance checks.

## Growth path

The first mode uses D1 and R2 without a VPS. A later Full Server mode is planned around PostgreSQL for WorkEmail data and Stalwart for mail protocols and mailbox storage. The two modes use an explicit, rehearsed migration so routine deployments never switch data stores. IMAP synchronization and authenticated SMTP submission are planned for that later mode.

## Public technical references

- [Mailflare documentation](https://mailflare.co/docs) and [source repository](https://github.com/hieunc229/mailflare)
- [EmailFlare architecture overview](https://www.emailflare.dev/docs/introduction/) and [source repository](https://github.com/0xdps/emailflare)
- [Cloudflare Agentic Inbox](https://github.com/cloudflare/agentic-inbox)
- [Stalwart architecture](https://stalw.art/architecture/) and [mail protocols](https://stalw.art/docs/server/clients/)

These links provide examples of different approaches to hosted mail and collaboration. WorkEmail's implementation details and release readiness are documented in the [architecture](architecture.md), [product requirements](product.md) and [operations guide](operations.md).
