# Pilot operations plan

This is a proposed checklist for an isolated feasibility pilot. It does not provision resources or authorize DNS changes. The maintainer must complete the owner-only checks before accepting test mail.

## Test domain and Cloudflare resources

- Candidate namespace: `pilot.workemail.dev`, with test-only addresses. Confirm control of the domain and choose a separate subdomain before use. Do not change apex records or production mail routing.
- Create isolated pilot resources only after approval: Worker `workemail-pilot`, D1 database `workemail-pilot`, private R2 bucket `workemail-pilot-mail`, and a queue for inbound receipts. Current `apps/worker/wrangler.jsonc` names are local placeholders, not production bindings. Keep the public `workemail-site` Worker separate.
- Bind the application Worker to `DB` (D1), `MAIL` (R2), and the receipt queue. Bind the mail-receive Worker only to its required storage and queue. Use separate preview resources; never point local development at pilot data. Keep API tokens in local secrets or GitHub Actions secrets, with only the permissions required for their task.

## Budget and alerts

- Pilot target: no more than **$25 USD per month** for WorkEmail test infrastructure, excluding domain registration and any separately approved mail delivery, scanning, backup, or identity provider. This is a planning ceiling, not a Cloudflare account-wide hard cap.
- Before provisioning, record the account plan, enabled products, current price sheet, expected traffic, storage and message volume, and the person receiving billing notices. Review actual charges weekly and stop the pilot before exceeding the target. Re-estimate before adding a provider or VPS.
- Cloudflare's Workers spending limit covers eligible Workers request and CPU overage and can block Workers across the account; it excludes the plan fee and separate product charges. Do not set it without checking its impact on `workemail-site`. Set billing alerts and track D1 and R2 separately. Recheck current [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/) and [R2](https://developers.cloudflare.com/r2/pricing/) pricing before launch.

## Account recovery and backup

- Require MFA on the Cloudflare owner account. Store recovery codes offline in the maintainer's password manager or other separately controlled recovery location. Record a second authorized account owner and verify they can access Cloudflare without WorkEmail. **This independent recovery login is still an owner action and has not been verified by this repository.** Do not store credentials or recovery codes here.
- Before test mail: enable daily encrypted backups of D1, referenced R2 objects, identity configuration and pending-job metadata to separately controlled storage; retain 30 days. Record the backup location and restore operator outside the application account.
- Rehearse a restore into an isolated environment. Compare mailbox/message counts, object references and hashes, grants, and queued receipts. Record duration and recovery point; pilot objectives are restore within four hours and at most 24 hours of data loss. Do not route real mail until the rehearsal passes.

## DNS change and rollback

- Export the zone file and capture current MX, SPF, DKIM, DMARC, CAA and relevant TXT records before any change. Record the previous values, TTLs, change window, operator and a second reviewer. Lower TTL in advance only with explicit authorization.
- For a test subdomain, add only the records required for the isolated test. Verify observed records and send/receive results before proceeding. Never replace apex or existing mailbox MX records as part of a pilot test.
- On failure, stop test sends and new routing, restore the recorded DNS values, confirm public DNS from independent resolvers, then reconcile mail accepted by either route. Keep the previous provider active until the reconciliation is complete. For a homepage-only release, follow [release recovery](release.md); do not change mail records.
