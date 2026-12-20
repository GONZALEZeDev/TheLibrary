<!-- Thanks for contributing! The steps and conventions are in CONTRIBUTING.md. -->

## What and why

<!-- What this pull request changes, and the problem it solves. Link the issue: "Closes #123". -->

## How it was tested

<!-- The tests you added, and what you tried in `pnpm dev` or `pnpm dev:desktop`. -->

## Checklist

- [ ] `pnpm check` passes (type-check, lint, format, tests).
- [ ] `pnpm build` and `pnpm check:dev-code` pass.
- [ ] If `src-tauri/` changed: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` pass.
- [ ] New user-facing text exists in both `en` and `fr` catalogues.
- [ ] A new or changed metric bumps `PROJECTION_VERSION`; a schema change is a new migration (no released migration edited).
- [ ] No personal data in the code, the tests, the fixtures or the screenshots (Steam id, account id, Windows user name).
