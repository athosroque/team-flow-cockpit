# Changelog — Team Flow Cockpit

All notable changes to Team Flow Cockpit are documented here. The English README lives at the repository root; the Brazilian Portuguese guide is in [README.pt-BR.md](../README.pt-BR.md).

## v1.4.0 (2026-12-30)

- **Clean single-line topbar:** one compact topbar with collapsible **Filters** and **Pipeline** drawers, while the system chip shows RAM and CPU side by side with independent amber/red severity.
- **Pipeline views:** switch between **List**, **Kanban**, **Backlog**, and **Completed** views, follow the live **Activity** feed, and browse completed history on demand (`24h / 7d / 30d / All`, `Done / Cancelled`).
- **Interactive item drawer:** vertical **DAG graph** (SVG, CSP-safe) with a `Graph / List` toggle, multi-wave **Gantt** (`W1..Wn` with `ctx X%`), on-demand **Inspector**, **Audit Bento** open by default with clickable readers, real participants/handoffs, and smart PR resolution (no false pending PR).
- **Multi-bot handoffs:** purple parent-chat connector, persisted wave accordion, compact completed waves, real delegation counts, and multiple handoffs per bot without losing the owner card hierarchy.
- **Live Tasks checklist:** multi-actor task groups (`todowrite` / `update_steps`) showing owner, handoff, worker, and validator progress in one checklist.
- **Tokens & Cost fidelity:** round-by-round `Base + Δ` context charts, real OpenCode cost with verifiable public pricing (no invented rates), Antigravity tokens/estimate with an isolated Home, and transparent coverage.
- **Real local telemetry (OpenCode + Antigravity):** bot cards and worker rows read each round's real telemetry from the local transcript (`transcript.jsonl`), using the model's real context ceiling, percentage-based colors, cache-miss detection, and immediate `/clear` reset.
- **Rounds, tokens, and time:** per-worker and per-item time, input/output tokens per bot, worker, and item, plus delegated workers and handoffs in the item drawer.
- **Fixed Home + per-worker dropdown:** the Home card stays pinned at the top and each worker or chat opens an inline dropdown with isolated metrics and a round count.
- **Stable `By activity` filter:** bots working at the same time no longer swap positions on every refresh.
- **Subcard Option A + flicker-free refresh:** compact single-line footer with `Worker #N`, quick copy of `ctx_...`, clickable item badge, and DOM reconciliation that preserves open tooltips, dropdowns, `<details>`, and the drawer during live updates.
- **Agent card v2 + Terminal button:** live short model and effort on the agent card, worker tool on its own line, and the Terminal peek offered only to real PTY workers.
- **Surgical Focus Mode (Option A):** a discreet switch in the bots header highlights running bots, collapses idle bots with open items into a single compact line, and gathers resting bots in a clickable footer drawer with an avatar stack.
- **Clean top without the oversized Needs you card:** the giant pending card was removed from the top of the panel; pending work stays visible in bot cards, pipeline views, and alerts.
- **Cinematic showcase:** six 30 fps H.264 MP4 demos (`site/media/`, 1920×1200, `faststart`) with posters, a crisp 1200×750 hero GIF (`assets/demo-showcase.gif`), HiDPI 2x PNGs, and a `<video>` landing page with crossfade, sliding tab indicator, synced chapter/progress bar, and keyboard accessibility.
- **Open-source guides:** compact bilingual README, `README.pt-BR.md`, `docs/CHANGELOG.md`, `.github/CONTRIBUTING.md`, pull request template, issue forms, and security policy.
- **CI as a PR gate:** **Team Flow Cockpit CI** runs plugin `validate`, `test`, and `check` on every pull request.

## v1.2.2

- **Completed tab filters:** removed the duplicate `Todos` button from the filter bar; the period filter (`24h / 7d / 30d / Todos`) and the outcome filters (`Concluídos / Cancelados`) remain.

## v1.2.1

- **Simplified top bar:** removed the search bar and the `PR / CI` quick filters; the `State` and `Engine` filters, `Snooze 30m`, and the selected-bot banner remain.
- **Completed tab refinements:** the `Refresh` button now spins only the `↻` glyph, and the completed list/drawer shows all real item data (description, done criteria, close note, assignee, issue, linked workspace, dispatches/timeline, session title, and BRT timestamps) without overriding the real description with the close note.
- **System chip:** shows RAM and CPU side by side with independent amber/red severity (CPU amber from 70%, red from 88%) and the button border reflects the highest severity.

## v1.2.0

- **Completed tab on demand:** browse finished items with `24h / 7d / 30d / All` windows and `Done / Cancelled` outcome filters, served from a 5-minute cache and reusing the existing item drawer (no extra buttons).
- **PR / CI quick filters:** `CI failing`, `Ready to merge`, `CI running`, and `No PR` with strict anti-false-positive classification, plus a safe `Open Checks ↗` link for valid GitHub PRs only.
- **Opt-in Desktop Alerts:** `notifyOnWorkerFailure` and `notifyOnStaleWorker` (both off by default) with anti-false-positive safeguards: initial baseline, 2-consecutive-poll hysteresis, post-suspend/clock-jump protection, retention under degraded data, a 15-minute cooldown, and a discreet `Snooze 30m` button.

## v1.1.1

- `STRUCTWORKER_<UUID>` senders are humanized instead of showing the raw technical handle.
- `worker_done` returns are labeled **Reply** in the mail block (localized in English and pt-BR).

## v1.1.0

- Live Terminal Peek per worker with a Focus Terminal action.
- Quick Search (`/` and `Ctrl+K` / `Cmd+K`) and a Repository filter.
- Bridge Health Popover with Cache Reset, plus Sanitized Diagnostics JSON export (`files.saveAs`).
- Bot Handoffs/Delegations strip and configurable RAM/Stale thresholds (settings and local overlay).
