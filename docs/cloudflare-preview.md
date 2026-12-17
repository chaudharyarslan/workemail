# Cloudflare web preview

## What this preview proves

The Next.js app is built as a static export and served through Workers Static Assets. The `/workspace` page calls the same-origin `GET /api/me` endpoint. The Worker accepts an identity from Cloudflare Access and returns only its subject, name and email; it does not grant mailbox access. D1 and R2 bindings remain present for the existing health check.

The checked-in Wrangler config enables a **local-only** simulated identity (`preview@workemail.test`). For the first local run, copy the example Worker variables, apply migrations and insert fictional mailbox grants:

```sh
cp apps/worker/.dev.vars.example apps/worker/.dev.vars
npm run db:local
npm run db:seed:local
npm run preview
```

Then open `http://localhost:8787/workspace/`. The seeded personal and support inboxes are fictional; no messages or domain records are created. The API is routed through the Worker by `run_worker_first`. Automated tests cover requests without identity, suspended memberships, grants across organizations, wrong issuers and cryptographically invalid Access tokens.

## Production Access requirements

Protect the application hostname with a Cloudflare Access self-hosted application and policy. Do not put Access in front of the public marketing site. The Worker must validate the `Cf-Access-Jwt-Assertion` header because the Static Assets internal router does not pass `ctx.access` to the Worker. Set `ACCESS_TEAM_DOMAIN` to the HTTPS team origin (for example, `https://example.cloudflareaccess.com`) and `ACCESS_AUD` to the application audience tag. Configure these as Worker variables; do not commit real account values. The Worker checks RS256 signature against Cloudflare's rotating Access keys and validates issuer, audience, token type, subject, expiry and not-before time.

Before exposing this preview, configure and test Access on the app hostname, including an allowed identity, a denied identity, expired/wrong-audience assertions and direct refresh of `/workspace/`. Local `access.dev` simulation does not validate production hostname or policy configuration. Mailbox grants resolve only through an active member identity matching the Access issuer and subject. Never treat a verified identity alone as mailbox authorization.

## First organization and domain setup

The authenticated wizard is at `/workspace/setup`. Before enabling it in a production Worker, create a Cloudflare Access application for the workspace hostname and allow only the intended initial owner. Set `BOOTSTRAP_OWNER_EMAIL` to that exact identity in the Worker environment. This is an allowlist value, not a password or API token. The first matching Access identity can create one organization and its owner mapping; then remove the variable and redeploy. WorkEmail has no local admin-password field: Access OTP or the configured OIDC/SAML provider owns sign-in, password, and MFA policy.

The owner/admin can add a domain, publish its `_workemail-verification` TXT challenge manually, or authorize Cloudflare to create that exact TXT record. The wizard reads current MX, SPF, DKIM and DMARC values before offering inbound setup. Cloudflare's Email Routing API supplies and manages its own inbound MX, SPF and DKIM records; WorkEmail does not construct those values.

## Cloudflare domain onboarding

The managed setup requires the user's domain to be an active **full Cloudflare DNS zone**. Domain registration and changing nameservers at the registrar remain owner actions. WorkEmail never asks for a Global API Key; the admin authorizes an OAuth grant for the Cloudflare account holding that zone.

1. Register a Cloudflare OAuth client with the authorization-code and refresh-token grants and the exact callback `https://<app-host>/api/setup/cloudflare/callback`. Add these scope IDs:

   - `zone.read` — find the exact active zone.
   - `zone-settings.read` — inspect Email Routing requirements and status.
   - `dns.read` — check existing records and verify the WorkEmail challenge.
   - `dns.write` — add only the WorkEmail ownership TXT challenge.
   - `zone-settings.write` — call Cloudflare's Email Routing enable endpoint, which manages its inbound DNS records.
   - `email-routing-rules.write` — list existing rules and create exact-address Worker rules.

   Cloudflare OAuth scope IDs correspond to API permissions. The Email Routing DNS endpoint accepts Zone Settings Read for preview and Zone Settings Write to enable routing; rule creation requires Email Routing Rules Write. See [Cloudflare OAuth clients](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/), [OAuth scope catalog](https://developers.cloudflare.com/api/iam/oauth-scopes/methods/list/), [routing DNS API](https://developers.cloudflare.com/api/email-routing/dns/methods/get/) and [routing rule API](https://developers.cloudflare.com/api/email-routing/rules/methods/create/).

   `DNS Write` and `Zone Settings Write` are powerful zone-level permissions. WorkEmail's implementation uses them only for the exact ownership TXT challenge and Cloudflare Email Routing enable operation, but Cloudflare grants the underlying zone permission rather than a per-record capability. Authorize only the account that contains the intended zone; do not use an account with unrelated customer zones.

2. If the OAuth client is public, review its publisher details before publishing. Cloudflare says making a client public is permanent. Users authorize only the Cloudflare account with the target zone. Keep the OAuth client secret and WorkEmail token-encryption key in Worker secrets.
3. Configure `APP_ORIGIN` and `CLOUDFLARE_OAUTH_SCOPES` as Worker variables. Configure `CLOUDFLARE_OAUTH_CLIENT_ID`, `CLOUDFLARE_OAUTH_CLIENT_SECRET`, and a 32-byte `CLOUDFLARE_TOKEN_ENCRYPTION_KEY` as secrets (`openssl rand -base64 32`). Scope changes require users to reconnect and grant the updated permissions.
4. In `/workspace/setup`, the admin adds a domain, connects Cloudflare, and types the exact domain to create the challenge TXT. WorkEmail verifies the record through Cloudflare's zone API and stores the verified state. Manual TXT/DNS verification remains available if the customer does not connect Cloudflare.
5. Review the exact Cloudflare zone, current mail records, required routing records, and conflicts. Type the domain again to confirm enabling Email Routing. WorkEmail creates an exact-address Worker rule for each configured mailbox, then calls Cloudflare's Email Routing enable API. Cloudflare manages its MX, SPF, and DKIM records. Existing foreign MX, incompatible SPF, DKIM collisions, or a catch-all routing rule stop the operation. The flow re-reads provider state on retry and never deletes or edits a customer's existing record.

Inbound routing activation also requires `INBOUND_EMAIL_WORKER_NAME` and `INBOUND_EMAIL_WORKER_READY=true`; set readiness only after the mail Worker is deployed and passes isolated receive, retry, queue, and malware-scanning checks. The readiness flag is intentionally unset in this repository while WE-41 remains open. The API checks the granted scope IDs before writes; Cloudflare still enforces account/zone access when each request runs. OAuth tokens are AES-GCM encrypted at rest and can be disconnected/revoked from the wizard.

Cloudflare Email Sending is separate and remains for transactional notifications only. The current Cloudflare documentation describes sending-domain onboarding in the dashboard; it does not document a public API to generate/onboard sending-domain DKIM keys. Do not synthesize DKIM values or install a `p=reject` DMARC policy without reviewing every sender. Human mailbox delivery still needs the approved Stalwart/VPS or another SMTP provider and its provider-specific SPF/DKIM configuration. [Cloudflare domain configuration](https://developers.cloudflare.com/email-service/configuration/domains/), [Email Sending FAQ](https://developers.cloudflare.com/email-service/reference/faq/).

## Framework decision

Pinned web versions are Next.js `16.5.1` and React `19.3.1`; the deployment adapter is Workers Static Assets, not an SSR adapter. Keep static export for this preview because it uses no server rendering. Cloudflare currently recommends evaluating vinext for new Next.js projects, but labels it beta. Revisit vinext or OpenNext only when a required dynamic Next.js feature justifies a separate compatibility and rollback test. The current build is the fallback if that evaluation fails.
