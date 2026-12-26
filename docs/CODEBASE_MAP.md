# Mapa do Código — Team Flow Cockpit

Plugin Orca público `team-flow-cockpit` (v1.3.0, `trusted-worker`, painel `mission-control`): `worker.ts` agrega snapshot; `panel-frame.ts` renderiza.

## Entrada e painel

- `src/worker.ts` — `activate(orca)`, `gather`, `publishSnapshot`, `collectDoneHistory`; tetos `MAX_POST_BYTES = MAX_SNAPSHOT_BYTES` (256 KiB), `MAX_WORKER_SHOWS = 6`, `MAX_BOT_CHATS = 24`.
- `src/panel-frame.ts` — `initPanelState()`, `bindPanelEvents()`, boot `load()`; `panel-source-helper.ts` agrega módulos.
- `src/panel/*.ts` — 19 módulos (zero ciclos):
  - Bot Card: `bot-card.ts` (`botCard`, `botCompactCard`, `botsSection`) + `bot-card-activity.ts` + `chat-parent.ts` (`chatParentBarHtml`, `chatParentOriginKind`).
  - Item Drawer: `item-drawer.ts` (`renderDrawer`, `closeDrawer`, insights) + `item-drawer-parts.ts` (`drawerExecutions`, `drawerStageStepperHtml`, `drawerParticipantsHtml`) + `execution-graph.ts` (SVG DAG, inspetor, toggle).
  - Telemetria/DOM: `telemetry-dom.ts` (`currentViewKey`, `patchTelemetryDom`, in-place).
  - Base: `state.ts` (`PanelState`, `panelState`), `shared.ts` (esc, pills, `panelStrings`), `time-format.ts`, `worker-lookup.ts`.
  - Demais: `charts.ts` (`dispatchUsageHtml`, barras `Base + Δ`), `board-views.ts`, `worker-thread.ts`, `task-checklist.ts`, `top-bar.ts`, `render.ts`, `actions.ts`, `events.ts` (`bindPanelEvents`).
- `src/panel.html`/`panel.css` — iframe (CSP restritiva) e temas claro/escuro; `protocol.ts`/`types.ts` — contrato.
- Chat/Home (145/148/158): **Opção C** com Home limpa, `recentNonHomeChat`, `bot-secondary-chat-link`; `chat-origin.ts` (`resolveChatOrigin`, `Passado por`/`Sent by`).
- #162: `truncatePedidoText` (`pedido-text.ts`), `friendlyWorkerTag`/`⚡ WORKER #N` (`subcard-view.ts`); `expandedThreadCharts` resetam em `pagehide`.
- #167: subcard worker 3 linhas (`.thread-row-1/2/3`); pílula `ctx` (`data-toggle-thread-chart`) abre `.thread-chart-panel`; Tools/Tarefas na L3.
- #169: EXECUÇÕES em Grafo DAG SVG + toggle `Grafo | Lista`/inspetor; `execGraph*` no patch; Enter/Space em `events.ts`.
- #170/#173: chat-pai Handoff (roxo)/Chat (azul) em `.bot-chat-children[data-chat-kind]`; árvore limpa `.bot-chat-child`/`.bot-chat-dot`: fio `1.5px` + ramo `16px` até o dot do `.is-last`, `workerTreeTone` (>=50% ctx ou cache miss = âmbar `#f59e0b`; senão verde `#34d399`), subcards `1px`; órfãos mantêm `border-left`.
- #171: `normalizeStatusKey`/`questionPreview` em `view-helpers.ts`; Needs you âmbar em 3 níveis (topbar/card/bot) no `patchTelemetryDom`.
- #172 Finalizados: janelas `12h`/`24h`/`7d` (fallback `12h`), avatares+duração (`done-history.ts`, `board-views.ts`).
- #172 Drawer/Grafo: stepper `4·Concluído`/`4/4`, grid 2 col., PR `MERGED` sem `checks: pendentes`, participantes (`resolveItemParticipants`); nomes/avatar SVG, `ctx%` real, Validador clicável, `R1→Validador→R2`.

## Dados críticos (âncoras exatas)

- `src/data/chat-parent.ts` — `buildChatHierarchy`, `chatParentKindFor`, `chatParentTagText`, `chatParentContextLabel`, `chatParentTimeLabel`.
- `src/data/bot-card-activity.ts` — `deriveBotCardActivity`, `deriveBotCardRecentCollapse`, `deriveBotCardHomeCollapse`, `formatHomeDonutScopeText`, `sanitizeBotCardInlineText`, `normalizeBotCardLocale`, `isRunningExecution`.
- `src/data/bot-card-delegation.ts` — `deriveBotActiveDelegations`, `MAX_VISIBLE_DELEGATION_TARGETS = 2`; `BotDelegationLiveLine`.
- `src/data/item-insights-view.ts` — `insightWorkerDisplay`, `insightWorkerMetaHtml`, `renderItemInsightsHtml`; tipos `ItemInsightsViewState`, `InsightWorkerDisplay`.
- `src/data/item-flow.ts` — `matchBotByExactToken`, `findBotByIdentity`, `extractBotFolderFromPath`, `resolveHandoffTargetBot`, `resolveItemFlowBots`, `resolveItemParticipants`.
- `src/data/execution-graph.ts` — `buildExecutionGraph`, `selectInitialExecutionNodeId`, `truncateGraphText`, `EXEC_GRAPH_WIDTH = 432`; DAG vertical com validador real/fluxo R1→R2, tons blue/purple/green/amber/idle, zero `node:*`.
- `src/data/i18n.ts` — `resolvePanelLocale`, `getPanelStrings`, `translateUiTextToEnglish`, `translatePanelDomToEnglish`; chaves `exec*` e `chatParent*`.
- `src/data/dom-patch.ts` — `patchContainerHtml`, `morphChildren`, `morphElement`, `syncElementAttributes` (`<template>` inerte sob CSP).
- `scripts/ui-audit-fixtures.mjs` — fachada: `loadScenarios()` com 8 cenários fixos.
- `scripts/ui-audit-fixtures/` — `shared.mjs` + 1 módulo por cenário (`build<Cenario>()`).
- `scripts/test-file.mjs` — runner focado; `scripts/ui-audit.mjs` — harness (`parseArgs`, `selectScenarios`, `runAudit`; flags `--out-dir`, `--scenario`).

## Outros módulos de `src/data/` (Node puro)

- Snapshot/infra: `graph-builder.ts` (`buildSnapshot`, `compactSnapshotToByteBudget`), `json-snapshot.ts`, `local-runtime.ts`, `brt-time.ts`, `view-helpers.ts`.
- Bots/telemetria: `bot-fs-reader.ts`, `bot-registry.ts`, `bot-view.ts`, `bot-drag.ts`, `model-context.ts`, `local-usage.ts`, `local-overlay.ts`, `usage-enrich.ts`, `usage-format.ts`, `usage-rounds.ts` (`roundBaseDeltaAt`, `formatBaseDeltaRoundTooltip`), `opencode-config.ts`, `agent-icons.ts`.
- Workers/itens: `item-delegations.ts`, `item-insights-parser.ts`, `item-insights-reader.ts`, `handoff-view.ts`, `worker-report-view.ts`, `worker-tool-log.ts`, `subcard-view.ts`, `agent-mail.ts`, `pedido-text.ts`, `chat-origin.ts`, `terminal-peek-view.ts`, `open-actions.ts`, `orca-cli-bridge.ts`, `orca-session.ts`, `diagnostics-export.ts`, `drawer-text.ts`, `task-checklist-view.ts`, `session-tasks.ts`.
- Esteira/feed/busca: `esteira-classificacao.ts`, `kanban-esteira.ts`, `backlog-esteira.ts`, `done-history.ts`, `pr-ci-filters.ts`, `activity-feed.ts`, `activity-view.ts`, `cockpit-search.ts`, `system-metrics.ts`, `worker-alerts.ts`, `png.ts`.

## Scripts auxiliares

- `scripts/ui-audit-checks.mjs` — `BATTERY_IDS`, `evaluateClickContract`, `evaluateCssGeometry`, `evaluateAntiDuplication`, `evaluateI18nPayload`.
- `scripts/ui-audit-mosaic.mjs` — `MOSAIC_WIDTH = 1800`, `planMosaicRows`, `buildMosaicHtml`, `renderMosaicPng`.
- `ui-audit-report.mjs`, `ui-audit-bridge.mjs`, `ui-audit-deps.mjs`, `ui-audit-chromium.mjs`.

## Testes

- `src/**/*.test.ts` e `src/**/*.dom.test.ts` — suíte `node:test` em `orca plugin test .`.
- `src/ui-audit.test.ts` — fixtures/mosaico/baterias; `ui-audit-scenario.test.ts` — parser/filtro `--scenario`; `scripts/test-file.test.ts` — `scripts/test-file.mjs`.

## Invariantes críticas

- **Proibido `?query` em imports dinâmicos de teste** (quebra o CI `orca plugin test`).
- **CSP e `patchContainerHtml`**: `panel.html` com `default-src 'none'`, `script-src 'self'`, `connect-src 'none'`; sem handler inline; `<template>` inerte e delegação `addEventListener`; preserva foco, hover, `<details>` e Drawer.
- **Datas em BRT**: `America/Sao_Paulo` via `brt-time.ts`/`view-helpers.ts`, sem UTC cru.
- **Cores dos cards (166)**: verde = saudável; azul = chat novo; roxo = delegação; âmbar = alertas; cinza = ocioso; tokens `--tf-bot-green`/`-chat`/`-handoff`/`-idle`/`--tf-needs`; `BotDelegationLiveLine.liveTone` no dropdown; barra-pai usa token do chat-pai.
- **Grafo DAG (169/172)**: SVG puro/CSP-safe; raiz azul, handoff/validador roxo, workers verde/âmbar/cinza; seleção preservada no refresh; toggle em `panelState`; sem `node:*`/inflar snapshot.
- **Base + Δ (167)**: base=`min(ctx[i],ctx[i-1])` (0 em R1); Δ=`max(0,diff)`; queda=base `ctx[i]`+Δ negativo sem NaN; miss âmbar (`bot-seg-miss`); tooltip real.
- **UTF-8 sem BOM + LF** em todos os arquivos; `.gitattributes` usa `* -text`.
- **Preservar `assets/`** (ícones, capas, mascotes) — verificado em `src/manifest.test.ts`; **plugin público sem caminhos locais/privados**.
- **Zero `node:*` no bundle do painel** (`src/data/browser-imports.test.ts`); não criar `node_modules/orca`; **snapshot ≤ 256 KiB** read-only.

## Comandos rápidos

- Iteração: `npm run test:file -- <arquivo.test.ts>`; UI focada: `node scripts/ui-audit.mjs --scenario <id>`.
- Gate final (1×, sem pipes que mascarem exit code): `orca plugin validate .`, `orca plugin test .`, `orca plugin check .`.
