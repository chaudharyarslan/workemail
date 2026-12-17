# WorkEmail product requirements

## Release outcome

A team can operate its own domain, give each member a private inbox, and handle support mail together from desktop or mobile browsers. Start with a test subdomain. The pilot supports new mail only and requires no VPS. Enable external correspondence only after validating a managed sending service for this use. Keep the previous provider available for history until migration is verified.

## Required for the pilot

| ID | Module | User outcome and acceptance test |
| --- | --- | --- |
| P01 | Installation and domains | Admin enters a domain, proves control with a unique TXT record and sees expected and observed MX, SPF, DKIM and DMARC values. Show inbound and outbound readiness separately. Block conflicting MX and unverified sender identities. Never change DNS silently. |
| P02 | Identity and access | Owner appoints admins. Admin invites, suspends and removes members and manages aliases and mailbox grants. Require MFA through the identity provider. A suspended account loses API, attachment and live access on the next authorization check. Prevent removal of the last owner. |
| P03 | Mailboxes | Create a personal mailbox, a shared mailbox and aliases. Reject duplicate addresses and unknown recipients. Separate read, reply and manage rights. Administration alone grants no private inbox access in the app. Audit grant changes. |
| P04 | Receive and read | Group by message references within each mailbox. Show sender, recipients, time, body and attachments. Preserve the original message. A retried delivery appears once. Malformed messages remain recoverable. |
| P05 | Compose and deliver | Compose, reply, reply all and forward with To/Cc/Bcc, signature, attachments and authorized From selection. Autosave edits within two seconds and restore on reload. Keep Bcc out of delivered headers. Show queued, submitted, uncertain and failed states. Never equate submission with inbox delivery. |
| P06 | Organize and search | Inbox, unread, starred, drafts, sent, archive, spam and trash. Support bulk moves and undo. Search sender, recipient, subject and date within permitted mailboxes. Clearly label search scope. Trash expires after 30 days with a visible warning. |
| P07 | Shared work | Assign or release a thread, add internal notes, mark open or resolved and reopen on new inbound mail. Show active responders. Two replies from the same thread revision require explicit review of the second draft. Notes must never enter external messages or quotes. |
| P08 | People | Autocomplete from organization members and private contacts. Add, edit and remove contacts. A teammate searching the directory cannot discover another user's private entries. |
| P09 | Operations and exit | Show storage, limits, last successful receipt, failed jobs and domain health. Allow authorized mailbox export as EML and contacts as CSV. Demonstrate restoration into an isolated deployment before accepting real mail. |

## Interface contract

[Explore the sample inbox](inbox.html). It illustrates the intended workflow; the requirements below define the behavior for a complete release.

- **Desktop** — workspace and mailbox navigation, searchable thread list, reading pane. Keep sender identity next to Reply. Show assignment and resolution only in shared mailboxes. Distinguish private notes with text and an icon.
- **Mobile** — one pane at a time, full-screen composer and persistent back navigation that restores selection, scroll and unsent text. Support 360 px width and touch targets of at least 44 px.
- **Visual system** — system sans, 16 px body, 4 px spacing scale, neutral surfaces, deep teal primary actions, light and dark themes. Provide comfortable and compact lists. Use text alongside status colors.
- **Interaction** — visible focus, keyboard navigation, optional J/K, C and / shortcuts outside inputs, reduced motion and screen-reader announcements. Target [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Test manually with keyboard and VoiceOver.
- **Trust** — show blocked images, suspicious senders, disconnected state, save failures, empty results and retry actions. Never discard a draft on failed submission. Do not cache private messages in a service worker.

## After the pilot, in order

1. **Migration and productivity** — resumable MBOX import with duplicate report, CSV import, full-body search with deletion tests, labels, rules, snooze, scheduled send and templates. Require verified import counts before a full mailbox migration.
2. **Calendar and booking** — personal and shared calendars, time zones, recurring events, invitations, RSVP, free/busy and booking links. Test daylight-saving transitions and simultaneous reservations.
3. **Drive** — folders, version history, quotas, expiring links, attachment-to-file conversion and revocation. Verify revoked links stop working immediately.
4. **Native mail clients (required)** — migrate application data to PostgreSQL and mailbox content to Stalwart when enabling Full Server mode. Preserve existing R2 objects through verification. Support both IMAP and authenticated SMTP submission. Publish per-account settings and instructions for Thunderbird, Apple Mail and Outlook. JMAP remains optional for clients.
   - **P10 · IMAP** — sync folders, messages, read and starred flags, moves, deletions and drafts in both directions. Reconnect after offline changes without losing messages or duplicating them. Keep team notes private to the web app.
   - **P11 · SMTP** — send from authorized identities with attachments and Bcc. Reject unauthorized aliases and unauthenticated relay. Verify one Sent copy per submission with each documented client configuration.
5. **Deployment and integrations** — portable Docker edition, external identity providers, signed webhooks and scoped API keys. Evaluate managed hosting separately after tenant-isolation review.

Chat, collaborative editors, native applications, bulk campaigns and AI access to mailbox content are outside the first release. No end-to-end encryption claim. Operators with infrastructure access can read stored mail.
