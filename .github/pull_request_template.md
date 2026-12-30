## Linked Issue

Fixes #

<!-- Outside contributors: every PR must link an issue with `Fixes #123`. `Refs #123` does not count. Maintainers are exempt. -->

## ELI5

<!-- One or two plain-language sentences explaining the change. -->

## Problem

<!-- What is broken or missing? Link context, screenshots, or steps to reproduce. -->

## What Changed

<!-- Bullet list of the concrete changes in this PR. -->

## Why

<!-- Why this approach? Trade-offs considered, alternatives rejected. -->

## Visual Proof

<!-- Before/after screenshots or a short clip. Use ONLY fictional fixtures/demo data — never real hostnames, projects, paths, or credentials. -->

| Before | After |
| --- | --- |
| | |

## Testing

- [ ] `orca plugin validate . --json`
- [ ] `orca plugin test . --json`
- [ ] `orca plugin check . --json`
- [ ] `node scripts/ui-audit.mjs` (if UI/panel changed)
- [ ] Focused test file run during iteration: `npm run test:file -- ...`

OS tested:

- [ ] Windows
- [ ] macOS
- [ ] Linux

## Performance

<!-- Any impact on panel refresh, snapshot size, DOM patching, or asset weight? "None" is fine. -->

## Risk

Risk level: **Low / Medium / High**

<!-- Rollback plan: how to revert safely if something goes wrong. -->

## AI Disclosure

<!-- Was AI used to write this change? If yes, which tools and how was the output reviewed/tested? -->

## Checklist

- [ ] Linked issue uses `Fixes #123` (outside contributors; maintainers exempt)
- [ ] Scope is focused and follows `docs/CODEBASE_MAP.md` and `AGENTS.md`
- [ ] Panel code stays CSP-safe (`default-src 'none'`, no inline handlers)
- [ ] Cross-OS verified (Windows / macOS / Linux) and `execFile` + `shell: false` respected
- [ ] Visual proof uses fictional fixtures/demo data only; no private hostnames, paths, or secrets
- [ ] I read the Community PRs section in `.github/CONTRIBUTING.md`
- [ ] Security issues were reported privately per `.github/SECURITY.md` (not in this PR)
