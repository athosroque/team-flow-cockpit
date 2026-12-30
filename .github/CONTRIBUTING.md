# Contributing to Team Flow Cockpit

Thanks for your interest in contributing! Team Flow Cockpit is an open-source, read-only Orca plugin (MIT). This guide covers local setup, the checks we run, and the rules for pull requests.

> [!IMPORTANT]
> **Outside contributors: every PR must link an issue (`Fixes #123`; `Refs #123` does not count). Maintainers are exempt.**

## Security

Please do **not** report security vulnerabilities in public issues or pull requests. Follow the [security policy](SECURITY.md) (`.github/SECURITY.md`) to report privately.

## Local Setup

Requirements: **Node.js 22+**, Git, and the **Orca CLI** (`orca` on your `PATH`).

```sh
npm install
orca plugin dev load .
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
node scripts/ui-audit.mjs
```

- `npm install` installs dev dependencies (`esbuild`, `playwright-core`, `ffmpeg-static`); the plugin itself has zero runtime dependencies.
- `orca plugin dev load .` loads the plugin into your local Orca profile for manual testing.
- `orca plugin validate . --json`, `orca plugin test . --json`, and `orca plugin check . --json` are the same gates CI runs.
- `node scripts/ui-audit.mjs` renders the panel against fictional fixtures and checks geometry, clicks, contrast, and visibility across viewports and themes. Use `node scripts/ui-audit.mjs --scenario <id>` for a focused run.
- For the public showcase: `node scripts/build-showcase-site.mjs --base-path /team-flow-cockpit/` builds `dist-site/`.

## Your First Change

1. Read [docs/CODEBASE_MAP.md](../docs/CODEBASE_MAP.md) first — it maps every module under `src/`, the scripts, and the fixture suites.
2. Read [AGENTS.md](../AGENTS.md) for repository conventions (focused tests, CSP rules, DOM patching, UTF-8 without BOM + LF, no private paths).
3. Pick an issue, comment on it, and create a branch.
4. Make the smallest change that solves the issue. Keep panel code CSP-safe: `default-src 'none'`, no inline handlers, use `<template>` / DOM APIs and `addEventListener`.
5. Run the focused test for the file you touched, then the full gates once before opening the PR.

## Branch Naming

Use a short, descriptive branch name prefixed with the change type:

- `feat/<slug>` — new feature or visible UI change
- `fix/<slug>` — bug fix
- `docs/<slug>` — documentation or showcase content
- `chore/<slug>` — tooling, tests, or maintenance

## Checks Before Opening a PR

Run these locally and paste the results in the PR template:

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
node scripts/ui-audit.mjs
```

- CI runs `validate`, `test`, and `check` on `windows-latest` for every pull request. A PR can only merge with **Team Flow Cockpit CI** green on the same head SHA.
- Run the focused test file during iteration (`npm run test:file -- src/<file>.test.ts`) and the full suite only once at the end.
- Do not use pipes that mask exit codes when running gates.

## Visual Proof & Privacy

- UI changes need before/after screenshots or a short clip in the PR.
- Use **only fictional fixtures/demo data** (for example *Team Lead*, *Frontend*, *QA*, *Docs*, *Alpha App*, *Core API*). Never include real hostnames, project names, paths, user names, tokens, or messages from private machines.
- `scripts/ui-audit.mjs` and `scripts/showcase/privacy-check.mjs` scan rendered DOM, fixtures, and generated media for forbidden terms. Keep them green.
- Prefer `node scripts/ui-audit.mjs --scenario <id>` while iterating; leave `.tmp/` artifacts out of commits.

## Cross-OS & Paired Servers

- The plugin must work on **Windows, macOS, and Linux**.
- Spawn subprocesses with `execFile` and `shell: false` — never `shell: true` or bare `orca` through a shell on Windows.
- Keep **zero mandatory environment variables**; auto-detect the Orca CLI and allow `cliPath` as an override.
- Paired servers remain strictly opt-in (`targetEnvironment` defaults to `"local"`). Never hardcode hostnames, IPs, or personal paths.
- Panel dates and times use `America/Sao_Paulo` (BRT).

## Community PRs

We value every contribution — bug reports, design feedback, tests, docs, and code. If your PR is a great idea that needs adaptation to fit the codebase, we may reimplement it in a clean PR while keeping your credit and linking the original PR. Authors of community PRs are credited in the changelog and co-authored where appropriate. Thank you for helping make Team Flow Cockpit better!
