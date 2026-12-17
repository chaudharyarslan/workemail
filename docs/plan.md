# Product roadmap

WorkEmail is being developed in measured stages. Each stage has acceptance checks so teams can evaluate reliability and data safety before moving real mail.

## Pilot foundation

- Complete secure first-run setup, domain verification, organization membership and mailbox grants.
- Deploy the web workspace behind Cloudflare Access with isolated D1 and R2 resources.
- Verify that each user can access only explicitly granted mailboxes.

**Ready when:** setup works on a test domain, authorization tests show no cross-mailbox access, and backup restoration has been rehearsed.

## Inbound mail

- Receive mail through explicit Cloudflare Email Routing rules.
- Store original MIME privately, index mailbox metadata, and process queue jobs safely across retries.
- Scan messages and attachments, quarantine unsafe or unscannable content, and verify recovery from failed jobs.

**Ready when:** a dedicated test domain passes receive, duplicate, retry, queue, malware scan and recovery checks. Live routing remains off until those checks pass.

## Everyday team mail

- Build reading, composing, drafts, contacts, search and shared inbox workflows.
- Validate a suitable outbound provider, domain authentication, bounce handling and Bcc privacy before enabling human email delivery.
- Test mobile, keyboard and assistive-technology workflows with pilot teams.

**Ready when:** pilot teams can complete core workflows reliably and operators can monitor and restore the service.

## Full Server and native clients

When the pilot is ready for desktop and mobile mail clients, add a VPS running Stalwart and migrate WorkEmail application data to PostgreSQL through a rehearsed, explicit upgrade. Deliver IMAP synchronization and authenticated SMTP submission together. Validate stable folder/message state, alias permissions, device credentials, import counts and rollback before changing production routing.

## Longer-term workspace

After mail is dependable, evaluate calendar and booking, file storage, imports, rules and integrations based on pilot feedback. Publish scope and acceptance criteria before committing to release dates.
