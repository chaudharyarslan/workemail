# WorkEmail

An open-source workspace for small teams that want to run business email on their own domain. One person can manage a private inbox and help answer a shared address without sharing a password.

**Planning stage · December 2026** — Start with one organization per Cloudflare deployment using Workers, D1 and R2 without a VPS. Later, add a VPS for native clients while retaining the same D1 database. Stalwart compatibility remains unproven. The post-pilot roadmap requires both IMAP mailbox sync and authenticated SMTP submission for desktop and mobile clients. Calendar, booking and file sharing follow mail. No production mail service is included yet.

- [Task checklist and per-task delivery workflow](TODO.md)
- [Product requirements and release criteria](docs/product.md)
- [Competitor research and product decisions](docs/research.md)
- [Technology stack, mail flow and operating costs](docs/architecture.md)
- [Development plan and release checklist](docs/plan.md)
- [Interactive inbox concept](docs/inbox.html) — download and open locally. Uses sample data and sends nothing.

The proposed license is AGPL-3.0. Confirm the license and add its text before distributing code.
