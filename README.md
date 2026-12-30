# Team Flow Cockpit

[Live Interactive Showcase ↗](https://athosroque.github.io/team-flow-cockpit/) · [Install in Orca](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community) · [Português (BR)](README.pt-BR.md)

![Team Flow Cockpit demo — fictional demo data](assets/demo-showcase.gif)

> **Watch all six 30 fps Full HD+ (1920×1200) video demos** — Orchestrate fleet, Pipeline & Kanban, DAG & Gantt Drawer, Handoffs & Tasks, Tokens & Cost, and Surgical Focus Mode — on the [Live Interactive Showcase](https://athosroque.github.io/team-flow-cockpit/).

## English

### Install

- **Orca Plugin Directory:** [Open in Orca](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community)
- **Orca CLI:**

```sh
orca plugin install athosroque.team-flow-cockpit
```

After installing, open the **Team Flow** (`activity`) icon in Orca's sidebar.

### Highlights

- **Clean single-line topbar:** collapsible Filters and Pipeline drawers, plus RAM and CPU chips with independent severity.
- **Pipeline, Kanban & Activity:** List, Kanban, Backlog, and Completed views with a live Activity feed and on-demand history.
- **DAG, Gantt & Drawer:** interactive vertical DAG graph, multi-wave Gantt, on-demand Inspector, Audit Bento, and smart PR resolution.
- **Handoffs & Live Tasks:** purple parent-chat connector, persisted wave accordion, and multi-actor checklists from `todowrite` / `update_steps`.
- **Real vs. Estimated Tokens & Cost:** round-by-round `Base + Δ` context charts, real OpenCode cost, and Antigravity tokens with a transparent estimate.
- **Surgical Focus Mode:** a discreet header switch that highlights running bots, collapses idle bots with items into one compact line, and gathers resting bots in a clickable footer drawer.

## Contributing

Want to contribute or run locally? See our [CONTRIBUTING.md](.github/CONTRIBUTING.md) guide, and [CODEBASE_MAP.md](docs/CODEBASE_MAP.md) for a map of the code.

<a href="https://github.com/athosroque/team-flow-cockpit/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=athosroque/team-flow-cockpit&max=500&columns=30" alt="Team Flow Cockpit contributors" />
</a>

## Português (BR)

Cockpit multi-bot somente leitura para Orca: bots, workers ativos, pipeline, DAG/Gantt, handoffs, tarefas, tokens e custo em tempo real.
Instale com `orca plugin install athosroque.team-flow-cockpit` ou pelo [Open in Orca](https://orca.dev/plugins/athosroque.team-flow-cockpit?catalog=community).
Guia completo em português, com configurações, permissões e contribuição: [README.pt-BR.md](README.pt-BR.md).

<details>
<summary>Quick Start, Settings, Cross-OS &amp; Templates</summary>

- **Plug & play:** open the Team Flow panel. Bots, open items, live workers, and chats are discovered locally with zero mandatory environment variables.
- **Starter bot:** create a portable Team Lead from [`templates/bots/team-lead/SOUL.md`](templates/bots/team-lead/SOUL.md):

```sh
orca bot create --offer --name 'Team Lead' --purpose 'Coordinate tasks, keep items organized with clear done criteria, and propose specialist bots on demand via orca bot create --offer.'
```

- **Settings:** `cliPath` (auto-detect the Orca CLI), `language` (`auto`, `en`, `pt-BR`), `localOverlayPath` (optional local JSON, disabled when empty, expands `~`), `targetEnvironment` (strictly `local` by default), `includeLocalBots`, `remoteLabel`, `ownerName`, `refreshIntervalSeconds`, `notifyOnNeedsYou`, `showDoneHours`, `memoryWarnPct`, `memoryDangerPct`, `staleOutputSeconds`, `notifyOnWorkerFailure`, `notifyOnStaleWorker`.
- **Cross-OS:** Windows, macOS, and Linux are supported. Every subprocess uses `execFile` with `shell: false`; paired servers are strictly opt-in and no hostnames or personal paths are hardcoded.

</details>

<details>
<summary>Permissions, Privacy &amp; Directory Assets</summary>

Team Flow Cockpit runs as a `trusted-worker` plugin because its Node.js worker reads local Orca metadata (`~/.orca/bots/*/bot.json` and optional `avatar.png`, read-only) and calls the local Orca CLI via `execFile(..., { shell: false })`.

| Capability | Purpose |
| --- | --- |
| `workspace:read` | Read workspaces and workspace events to resolve hosts and linked workspaces. |
| `agent:read` | Subscribe to `agent.status.changed` and aggregate read-only bot and worker status. |
| `terminal:read` | Read terminal output only when the Terminal peek button on a real PTY worker is clicked. |
| `notifications:show` | Show optional desktop notifications when an item enters Needs you. |
| `settings:own` | Read plugin settings and persist `targetEnvironment` only on explicit opt-in. |
| `workspace:write` | Used only on explicit clicks to focus or navigate in Orca (`bot.open`, `workspace.open`, `worktree.history.back`); never modifies files, bots, or workspaces. |

- Zero telemetry, zero analytics, zero background network calls.
- Strict panel CSP: `default-src 'none'; script-src 'self'; connect-src 'none'`.
- Original MIT assets only — no third-party trademarks.
- Posters and screenshots use fictional demo data only: [Cover](assets/cover.png) · [Dark](assets/screenshot-dark.png) · [Light](assets/screenshot-light.png).

</details>

<details>
<summary>Changelog &amp; Development</summary>

Full version history lives in [docs/CHANGELOG.md](docs/CHANGELOG.md).

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
node scripts/ui-audit.mjs
node scripts/build-showcase-site.mjs --base-path /team-flow-cockpit/
```

Pull requests run **Team Flow Cockpit CI** (`validate`, `test`, `check`) and must be green on the PR head SHA. See [CONTRIBUTING.md](.github/CONTRIBUTING.md) before opening a PR.

</details>

## License

[MIT](./LICENSE) © 2026 athosroque
