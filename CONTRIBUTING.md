# Contributing to WorkEmail

WorkEmail is an early-stage open-source project. Contributions to documentation, tests, accessibility, UI and infrastructure are welcome. Real mail delivery is not ready for production. Use fictional data in development.

Start with a [good first issue](https://github.com/chaudharyarslan/workemail/labels/good%20first%20issue) or ask a question in [Discussions](https://github.com/chaudharyarslan/workemail/discussions). Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Before you start

- Search existing issues and pull requests before opening a new one. Use the bug and feature request templates when available.
- For a larger change, open an issue first so the approach can be discussed.
- For security reports, follow [SECURITY.md](SECURITY.md) instead of filing a public issue.

## Development

Use Node.js 22.19 or newer, npm 11 and Python 3. Fork the repository, clone your fork and run these commands from its root.

```sh
npm ci
npm run dev
```

Run `npm run check` before submitting; it runs the tests, type checks and production build. For infrastructure-only changes, also run the relevant command such as `npm run worker:check` or `npm run site:check`. D1 schema changes should include migrations for both D1 and PostgreSQL when the schemas are intended to remain aligned.
Open http://localhost:3000 and confirm the sample inbox loads. Run `npm run check` before submitting. It runs the tests, type checks and production build. For infrastructure-only changes, also run the relevant command such as `npm run worker:check` or `npm run site:check`. D1 schema changes should include migrations for both D1 and PostgreSQL when the schemas are intended to remain aligned.

## Pull requests

- Use a focused branch such as `workemail/fix-inbox-search`.
- Explain the user-facing problem, the change and any tradeoffs. Link the related issue.
- Include the checks you ran. For UI changes, include desktop and mobile screenshots where practical.
- Keep secrets, real messages, personal customer data and local `.dev.vars` files out of commits. Do not change production DNS or mail routing as part of development work.
- Keep changes compatible with the GNU AGPL v3.0 license.
