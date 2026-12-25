# Mapa do Código — Team Flow Cockpit

Plugin Orca público `team-flow-cockpit` (v1.3.0, `trusted-worker`, painel `mission-control` = **Team Flow**): `worker.ts` agrega snapshot read-only; `panel-frame.ts` renderiza no iframe.

## Entrada e painel

- `src/worker.ts` — `activate(orca)` default, `gather`, `prepareSnapshotCandidate`, `publishSnapshot`, `collectDoneHistory`; tetos `MAX_POST_BYTES = MAX_SNAPSHOT_BYTES` (256 KiB), `MAX_WORKER_SHOWS = 6`, `MAX_BOT_CHATS = 24`.
- `src/panel-frame.ts` — fachada (59 L): `initPanelState()`, `bindPanelEvents()`, boot `load()`; `panel-source-helper.ts` (`readPanelSource`) agrega módulos para testes.
- `src/panel/*.ts` — 17 módulos (zero ciclos), por domínio:
  - Bot Card: `bot-card.ts` (`botCard`, `botCompactCard`, `botsSection`) + `bot-card-activity.ts` (`botCleanHome`, `cardActivityFor`).
  - Item Drawer: `item-drawer.ts` (`renderDrawer`, `closeDrawer`, worker report/insights) + `item-drawer-parts.ts` (`inspectorIcon`, `descriptionBlock`, `propRow`).
  - Telemetria/DOM: `telemetry-dom.ts` (`currentViewKey`, `patchTelemetryDom`, `updateBotCardActivityDom`, in-place).
  - Base: `state.ts` (`PanelState`, `panelState`, `initPanelState`), `shared.ts` (esc, filtros, pills, `panelStrings`), `time-format.ts` (BRT/relativos), `worker-lookup.ts`.
  - Demais: `charts.ts` (`botChartHtml`, `dispatchUsageHtml`, barras `Base + Δ`), `board-views.ts` (`pipeline`, `kanbanBoard`), `worker-thread.ts`, `task-checklist.ts`, `top-bar.ts`, `render.ts` (`render`), `actions.ts`, `events.ts` (`bindPanelEvents`).
- `src/panel.html`/`panel.css` — iframe (CSP restritiva, `#root`/`#drawer`/`#drawer-backdrop`) e estilos claro/escuro; `protocol.ts`/`types.ts` — contrato tipado painel↔worker e tipos JSON.
- Chat/Home (145/148/158): **Opção C** com Home limpa, `recentNonHomeChat`, `bot-secondary-chat-link`; `chat-origin.ts` (`resolveChatOrigin`, `Passado por`/`Sent by`).
- #162: `truncatePedidoText`/`MAX_CARD_PEDIDO_CHARS` (`pedido-text.ts`), `hasLocalBotCardActivity` (`bot-card-activity.ts`), `friendlyWorkerTag`/`⚡ WORKER #N` (`subcard-view.ts`); `expandedThreadCharts` resetam em `visibilitychange`/`pagehide`.
- #167: subcard worker 3 linhas (`.thread-row-1/2/3`); pílula `ctx` (`data-toggle-thread-chart`) abre `.thread-chart-panel` (telemetria+gráfico); Tools/Tarefas na L3.

## Dados críticos (âncoras exatas)

- `src/data/bot-card-activity.ts` — `deriveBotCardActivity`, `deriveBotCardRecentCollapse`, `deriveBotCardHomeCollapse`, `formatHomeDonutScopeText`, `sanitizeBotCardInlineText`, `normalizeBotCardLocale`, `isRunningExecution`.
- `src/data/bot-card-delegation.ts` — `deriveBotActiveDelegations`, `MAX_VISIBLE_DELEGATION_TARGETS = 2`; `BotDelegationLiveLine` (usado nas cores).
- `src/data/item-insights-view.ts` — `insightWorkerDisplay`, `insightWorkerMetaHtml`, `renderItemInsightsHtml`; tipos `ItemInsightsViewState`, `InsightWorkerDisplay`.
- `src/data/item-flow.ts` — `matchBotByExactToken`, `findBotByIdentity`, `extractBotFolderFromPath`, `resolveHandoffTargetBot`, `resolveItemFlowBots`.
- `src/data/i18n.ts` — `resolvePanelLocale`, `getPanelStrings`, `translateUiTextToEnglish`, `translatePanelDomToEnglish`.
- `src/data/dom-patch.ts` — `patchContainerHtml`, `morphChildren`, `morphElement`, `syncElementAttributes` (parse em `<template>` inerte sob CSP).
- `scripts/ui-audit-fixtures.mjs` — fachada (29 L): `loadScenarios()` com 8 cenários (`clean-home-idle`, `worker-plus-chat-running`, `parallel-chat-running`, `home-active-with-chart`, `narrow-vs-wide`, `light-theme-and-en`, `drawer-item-insights`, `bot-card-visibility`).
- `scripts/ui-audit-fixtures/` — `shared.mjs` (`NOW_MS`, `NARROW_WIDTH`, `WIDE_WIDTH`, `SNAPSHOT_BYTE_LIMIT`, `createBot`, `createWorker`, `createSnapshot`, `scenarioBase`) + 1 módulo por cenário (`build<Cenario>()`).
- `scripts/test-file.mjs` — runner focado `npm run test:file -- <arquivo>` (`resolveTestRegister`, `runTestFile`).
- `scripts/ui-audit.mjs` — harness local (`parseArgs`, `selectScenarios`, `runAudit`); flags `--out-dir <dir>`, `--scenario <id>`/`--scenario=<id>` (focado, sem mosaico).

## Outros módulos de `src/data/` (Node puro)

- Snapshot/infra: `graph-builder.ts` (`buildSnapshot`, `compactSnapshotToByteBudget`), `json-snapshot.ts`, `local-runtime.ts`, `brt-time.ts`, `view-helpers.ts`.
- Bots/telemetria: `bot-fs-reader.ts`, `bot-registry.ts`, `bot-view.ts`, `bot-drag.ts`, `model-context.ts`, `local-usage.ts`, `local-overlay.ts`, `usage-enrich.ts`, `usage-format.ts`, `usage-rounds.ts` (`roundBaseDeltaAt`, `formatBaseDeltaRoundTooltip`), `opencode-config.ts`, `remote-bot-avatars.ts`, `agent-icons.ts`, `demo-fixture.ts`.
- Workers/itens: `item-delegations.ts`, `item-insights-parser.ts`, `item-insights-reader.ts`, `handoff-view.ts`, `worker-report-reader.ts`, `worker-report-view.ts`, `worker-tool-log.ts`, `subcard-view.ts`, `agent-mail.ts`, `pedido-text.ts`, `chat-origin.ts`, `terminal-peek.ts`, `terminal-peek-view.ts`, `open-actions.ts`, `open-feedback.ts`, `orca-cli-bridge.ts`, `orca-session.ts`, `diagnostics-export.ts`, `drawer-text.ts`, `task-checklist-view.ts`, `session-tasks.ts`.
- Esteira/feed/busca: `esteira-classificacao.ts`, `kanban-esteira.ts`, `backlog-esteira.ts`, `done-history.ts`, `pr-ci-filters.ts`, `activity-feed.ts`, `activity-view.ts`, `cockpit-search.ts`, `system-metrics.ts`, `worker-alerts.ts`, `png.ts`.

## Scripts auxiliares

- `scripts/ui-audit-checks.mjs` — `BATTERY_IDS` (`anti-duplication`, `click-contract`, `css-geometry`, `i18n-payload`), `evaluateAntiDuplication`, `evaluateClickContract`, `evaluateCssGeometry`, `evaluateI18nPayload`.
- `scripts/ui-audit-mosaic.mjs` — `MOSAIC_WIDTH = 1800`, `planMosaicRows`, `buildMosaicHtml`, `renderMosaicPng`, `readPngDimensions`.
- `ui-audit-report.mjs` (`buildMarkdownReport`), `ui-audit-bridge.mjs` (`buildBridgeScript`), `ui-audit-deps.mjs` (`loadUiAuditDeps`), `ui-audit-chromium.mjs` (`resolveChromiumExecutable`).

## Testes

- `src/**/*.test.ts` e `src/**/*.dom.test.ts` — suíte `node:test` em `orca plugin test .`: módulos puros, DOM, manifesto e browser-imports.
- `src/ui-audit.test.ts` — fixtures/mosaico/baterias; `ui-audit-scenario.test.ts` — parser/filtro de `--scenario` sem Chromium.
- `scripts/test-file.test.ts` — cobre `scripts/test-file.mjs`: exit 0/≠0, sem argumentos, register e validação.

## Invariantes críticas

- **Proibido `?query` em imports dinâmicos de teste** (quebra o runner do CI `orca plugin test`).
- **CSP e `patchContainerHtml`**: `panel.html` com `default-src 'none'`, `script-src 'self'`, `connect-src 'none'`; proibido handler inline (`onclick`/CSP); usar `<template>` inerte/DOM seguro e delegação com `addEventListener`; `patchContainerHtml` preserva foco, hover, `<details>` e Drawer.
- **Datas em BRT**: `America/Sao_Paulo` (GMT-3) via `brt-time.ts`/`view-helpers.ts`, sem UTC cru.
- **Cores dos cards (166)**: verde (`--tf-bot-green`/`--tf-bot-home`/`--tf-bot-worker`) = execução saudável; azul (`--tf-bot-chat`) = chat novo; roxo (`--tf-bot-handoff`/alias `--tf-review`) = delegação; âmbar (`--tf-needs`/`--tf-token-miss`/`--tf-ctx-*`) = alertas; cinza (`--tf-bot-idle`) = ocioso; `BotDelegationLiveLine.liveTone` colore o dropdown.
- **Base + Δ (167)**: base=`min(ctx[i],ctx[i-1])` (0 em R1); Δ=`max(0,diff)`; queda=base `ctx[i]`+Δ negativo sem NaN; miss âmbar (`bot-seg-miss`); tooltip real.
- **UTF-8 sem BOM + LF** em todos os arquivos; `.gitattributes` usa `* -text`.
- **Preservar `assets/`** (ícones, capas, screenshots, agente/mascotes) — verificado em `src/manifest.test.ts`.
- **Plugin público sem caminhos locais/privados** em código, testes ou docs.
- **Zero `node:*` no bundle do painel** (`src/data/browser-imports.test.ts`); não criar `node_modules/orca`.
- **Snapshot ≤ 256 KiB** após compactação; dados read-only, sem escrita em bancos ou `~/.orca/bots/`.

## Comandos rápidos

- Iteração: `npm run test:file -- <arquivo.test.ts>`; UI focada: `node scripts/ui-audit.mjs --scenario <id>`.
- Gate final (1×, sem pipes que mascarem exit code): `orca plugin validate .`, `orca plugin test .`, `orca plugin check .`.
