# Repository Guidelines

The `workemail` directory currently has no source files, build configuration, or Git history. The recommendations below are starting points. Update this guide when the first implementation establishes the project layout and tooling.

## Project Structure

Follow the chosen framework’s standard layout. If it leaves the layout open, use `src/` for application code, `tests/` for automated tests, and `assets/` for static resources. Create each directory when it has content. Keep reusable test data in `tests/fixtures/` so contributors can distinguish it from application assets.

## Local Development

No setup, build, run, lint, or test commands are configured yet. When adding the first runnable code, document the required runtime version, dependency installation steps, and exact commands in `README.md`. Verify the instructions from a clean checkout and note the expected output of a successful run.

## Coding Style and Naming

Use the language’s standard formatter and indentation conventions. Commit any shared formatter or linter configuration alongside the code it governs. Choose descriptive names that reflect behavior, such as `parse_address` or `parseAddress`, following the language’s naming conventions.

## Testing

No test framework or coverage threshold has been selected. Use the chosen test runner’s file discovery conventions. Name tests after the behavior and expected result, such as `rejects_missing_recipient`. For bug fixes, add a regression test that reproduces the failure before applying the fix.

## Commits and Pull Requests

Until a Git convention emerges, use short, imperative commit subjects such as `Add address validation tests`. Keep each commit focused on one change.

In pull requests, explain the change, link related issues, and list the checks you ran and their results. Flag any checks you skipped and explain why. Include screenshots for visible interface changes.

## Sensitive Data

Use fictional addresses such as `alex@example.com` in tests and documentation. Keep real messages, credentials, and access tokens out of fixtures, logs, and screenshots.
