# WorkEmail delivery checklist

Start with [requirements](docs/product.md), [research](docs/research.md), [proposed architecture](docs/architecture.md) and the [pilot schedule](docs/plan.md). The two deployment modes are agreed. WE-06 gates the pilot.

## Required workflow for every task

1. **Plan** one ID at a time. Check the upstream branch and working tree. Record scope, dependencies, acceptance tests and rollback steps before changing files.
2. **Implement** only that task. Include documentation, migrations and regression fixtures as applicable. Split oversized items into numbered subtasks with their own workflow.
3. **Test** the acceptance case below and a failure case. Record commands, results and skipped checks in the commit body or linked PR. For docs run `python3 tests/check_docs.py`. For code run the affected suites plus lint, typecheck and build once configured. Use isolated mailboxes for live tests.
4. **Commit** after tests pass. Stage named files, review `git diff --cached`, run `git diff --cached --check`, then commit one focused change, e.g. `git commit -m "WE-02 Recover interrupted inbound receipts"`.
5. **Hand off** after testing and committing. The assistant stops here. For this offline workspace, refresh workemail-planning.bundle with the workemail/planning tip and release-base pointing to the last integrated local commit. Keep all unmerged changes in the range. Verify the bundle and report the commit ID.
6. **Publish** as the maintainer. Run `bash scripts/push.sh`, use the printed link to open a PR, review CI and merge. Only the maintainer runs `bash scripts/deploy.sh --publish` for a production homepage change. See the [release guide](docs/release.md).
7. **Close** after the maintainer confirms the remote SHA, checks and any required deployment. No automatic push or deployment by the assistant.

## Planning work awaiting publication

- [ ] **WE-R1** Compare four upstream architectures. Verify primary evidence for each storage and processing choice.
- [ ] **WE-R2** Revise the proposed mail flows. Check the same store supports the pilot and future native clients on paper.
- [ ] **WE-R3** Establish this checklist and automated documentation checks. Verify local links, IDs, dependencies and protocol coverage.

- [ ] **WE-R4** Defer VPS hosting and preserve one D1 database. Test phase boundaries and legacy links. Revert this planning commit if the scope changes.

- [ ] **WE-R5** Supersede WE-R4 with two deployment modes and an explicit upgrade. Check storage isolation and rollback instructions.
- [ ] **WE-26** Bootstrap web, Worker, storage contracts and local preview. Test build, migration constraints, API and invalid configurations. Roll back by reverting the scaffold commit.

- [ ] **WE-27** After WE-26, add Drizzle schemas and adapters. Verify generated migrations against both SQL dialects and run the same grant tests on both backends. Schemas, adapters and [test instructions](packages/database/README.md) are in place. Confirm the locked install and PostgreSQL grant contract in Actions before closing.
- [ ] **WE-28** After WE-26, refresh the lockfile online, audit dependencies, verify npm ci on Linux and macOS and validate local Wrangler bindings.

- [ ] **WE-29** Publishable homepage. Check sample interactions, mobile layout, links and public asset isolation. Revert the site commit to roll back.
- [ ] **WE-30** After WE-29, gate releases with GitHub Actions. Test pull requests without secrets, validate both Worker packages and reject unsafe deploys. Disable the release job if needed.
- [ ] **WE-31** After WE-30, check DNS ownership, publish workemail.dev, verify the exact release over HTTPS and confirm private paths return 404. Revert to the last healthy site on failure.

- [ ] **WE-32** Verify offline bundle, local checks and non-forced SSH publication before first deployment. Test empty and initialized remotes. Restore the previous Worker if public verification fails.

- [ ] **WE-33** Import offline history in the remote Git object format. Verify SHA-1 and SHA-256 remotes, file contents and preservation of existing branches. Stop before deployment on mismatch.

- [ ] **WE-34** Verify release jobs and deployed assets independently. Use SHA-256 compatible checkout. Confirm failed, absent and skipped checks do not pass. Revert the workflow change if runner compatibility fails.

- [ ] **WE-35** Repair the 29 incomplete optional packages and validate the lockfile before npm ci. Reproduce the old failure, run a clean install and verify PR checks before closing.

- [ ] **WE-36** Keep CI required while Cloudflare settings are pending. Test both missing, each missing and both present. Verify intentional deferral on main and revert the gate if it misclassifies real failures.

- [ ] **WE-37** Separate maintainer push and production commands. Verify branch replay, repeat runs, conflict handling and deployment isolation. Keep main and production unchanged during testing.

## Feasibility before architecture approval

| Done | ID | Needs | Scope and test to pass |
| --- | --- | --- | --- |
| [ ] | WE-01 | WE-26 | Document test domain, Cloudflare bindings, budget, recovery and DNS rollback. Verify recovery login without WorkEmail. |
| [ ] | WE-02 | WE-01 | Store MIME in R2 and receipts, stable UIDs and metadata in D1. Interrupt after indexing and replay. Require one readable message and no loss. |
| [ ] | WE-03 | WE-01 | Validate managed HTTPS delivery terms for human mail. Test local and external recipients. Verify authentication headers, bounce correlation, Bcc privacy and ambiguous timeout handling. |
| [ ] | WE-04 | WE-26 | Test the prototype with three admins on desktop and mobile. Record sender mistakes and repeat the corrected workflow. |
| [ ] | WE-05 | WE-26 | Build a Next.js preview on Workers. Test login, protected routes, refresh, assets and API access. Record adapter versions and fallback decision. |
| [ ] | WE-06 | WE-02, WE-03, WE-04, WE-05 | Prove webmail on Workers, D1 and R2 without a VPS. Test access revocation, outages, UID stability and restore. Compare latency and cost with targets. Record go or redesign and rationale. |

## Pilot

| Done | ID | Needs | Scope and test to pass |
| --- | --- | --- | --- |
| [ ] | WE-07 | WE-06, WE-27, WE-28 | Pin dependencies, configure CI and separate preview bindings. Verify clean install, build, migration and failed-test blocking. |
| [ ] | WE-08 | WE-07 | P01 domain wizard. Detect wrong TXT and conflicting MX before activation. |
| [ ] | WE-09 | WE-08 | P02–P03 roles and grants. Test private mailbox isolation, last owner and suspension across sockets and downloads. |
| [ ] | WE-10 | WE-09 | P04 receiving and scanning. Replay nested, oversized and malformed MIME. Test quarantine and dead-letter recovery. |
| [ ] | WE-11 | WE-10 | P06 inbox and search. Check keyboard navigation, sanitized HTML, blocked images, permissions and search latency on 10,000 messages. |
| [ ] | WE-12 | WE-11 | P05 drafts and sending. Reload mid-edit and simulate timeout after acceptance. Verify exactly one submission and correct alias. |
| [ ] | WE-13 | WE-12 | P08 contacts. Confirm private entries never appear in another member's suggestions. |
| [ ] | WE-14 | WE-12 | P07 shared inbox. Race two replies, reconnect a stale tab and verify internal notes stay private. |
| [ ] | WE-15 | WE-13, WE-14 | Test mobile, dark mode, keyboard and VoiceOver across the main workflows. Check focus and draft preservation. |
| [ ] | WE-16 | WE-15 | P09 export, monitoring and recovery. Restore a snapshot in isolation and reconcile messages, grants and pending jobs. |
| [ ] | WE-17 | WE-16 | Complete the pilot checklist and seven-day soak. Account for each accepted message and rehearse DNS rollback. |

## After the pilot

- [ ] **WE-18** After WE-17, test resumable migration against source counts, duplicate imports and deletion from search.
- [ ] **WE-19** After WE-17, validate calendar invitations, time zones and simultaneous bookings.
- [ ] **WE-20** After WE-17, verify Drive version recovery, quotas and revoked links.
- [ ] **WE-25** After WE-17, provision a test VPS. Test the explicit PostgreSQL migration and Stalwart JMAP import. Verify resumption, message hashes, permissions, buffered delivery and rollback before cutover.
- [ ] **WE-21** After WE-25, deliver P10 IMAP. Test TLS, folder and flag synchronization, UID stability, offline changes and device revocation.
- [ ] **WE-22** After WE-21, deliver P11 authenticated SMTP. Test TLS enforcement, alias grants, relay denial and single Sent copies. Release both protocols together after Thunderbird, Apple Mail and Outlook pass.
- [ ] **WE-23** After WE-22, validate Docker installation, upgrades, backup and restore against the same mailbox tests.
- [ ] **WE-24** After WE-23, test scoped API keys, external identity mapping and signed webhook replay protection.
