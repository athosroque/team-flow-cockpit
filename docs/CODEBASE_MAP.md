# Mapa do Código — Team Flow Cockpit

Plugin Orca `team-flow-cockpit` (v1.3.0, `trusted-worker`, `mission-control`): `worker.ts` agrega snapshot; `panel-frame.ts` renderiza.

## Entrada e painel

- `src/worker.ts` — `activate(orca)`, `gather`, `publishSnapshot`, `collectDoneHistory`; tetos 256 KiB, `MAX_WORKER_SHOWS = 6`, `MAX_BOT_CHATS = 24`.
- `src/panel-frame.ts` — `initPanelState()`, `bindPanelEvents()`, boot `load()`; `panel-source-helper.ts` agrega módulos.
- `src/panel/*.ts` — 19 módulos (zero ciclos):
  - Bot Card: `bot-card.ts` (`botCard`, `botCompactCard`, `botsSection`) + `bot-card-activity.ts` + `chat-parent.ts` (`chatParentBarHtml`, `chatParentOriginKind`, `chatParentOriginOpenAttrs`).
  - Item Drawer: `item-drawer.ts` (`renderDrawer`, `closeDrawer`) + `item-drawer-parts.ts` (`drawerExecutions`, `drawerStageStepperHtml`, `drawerParticipantsHtml`) + `execution-graph.ts` (DAG, inspetor).
  - Telemetria/DOM: `telemetry-dom.ts` (`currentViewKey`, `patchTelemetryDom`, in-place).
  - Base: `state.ts` (`PanelState`, `panelState`), `shared.ts` (esc, pills, `panelStrings`), `time-format.ts`, `worker-lookup.ts`.
  - Demais: `charts.ts` (`dispatchUsageHtml`, `Base + Δ`), `board-views.ts`, `worker-thread.ts`, `task-checklist.ts`, `top-bar.ts`, `render.ts`, `actions.ts`, `events.ts`.
- `src/panel.html`/`panel.css` — iframe (CSP restritiva), temas claro/escuro; `protocol.ts`/`types.ts` — contrato.
- Chat/Home (145/148/158): **Opção C** Home limpa, `recentNonHomeChat`, `bot-secondary-chat-link`; `chat-origin.ts` (`resolveChatOrigin`, `Passado por`/`Sent by`).
- #162: `truncatePedidoText` (`pedido-text.ts`), `friendlyWorkerTag` (`subcard-view.ts`); `expandedThreadCharts` resetam em `pagehide`.
- #167: subcard worker 3 linhas; pílula `ctx` abre `.thread-chart-panel`; Tools/Tarefas na L3.
- #169: EXECUÇÕES em Grafo DAG SVG + toggle `Grafo | Lista`/inspetor; `execGraph*` no patch.
- #170/#173: chat-pai Handoff/Chat em `.bot-chat-children[data-chat-kind]`; árvore `.bot-chat-child`/`.bot-chat-dot` (fio `1.5px`, ramo `16px`), `workerTreeTone`, subcards `1px`.
- #171: `normalizeStatusKey`/`questionPreview` (`view-helpers.ts`); Needs you âmbar em 3 níveis no `patchTelemetryDom`.
- #172 Finalizados: janelas `12h`/`24h`/`7d`, avatares+duração (`done-history.ts`, `board-views.ts`).
- #172 Drawer/Grafo: stepper `4·Concluído`/`4/4`, PR `MERGED`, participantes, nomes/avatar SVG, `ctx%` real, `R1→Validador→R2`.
- #174: `stripRedundantItemTitlePrefix` (`view-helpers.ts`) remove `Item N:`/`Item #N:`/`(...)` (nunca vazio); handoff 2 alvos `originSessionId` (`delegatedSessions`) → `.bot-secondary-chat-origin-link` (origem) e `.bot-secondary-chat-link` (executor), sem origem `-static`; foco `agentSessionId` via `focusWorkerSessionTerminal` (`agents.list` + `terminal.focus`, fallback `workspace.open`); header `modelChatForBotProvider` prioriza agent oficial; `liveProvider` só de chat compatível.
- #175: handoff roxo no header; chat expandido sem modelo/título/branch duplicados; `MAX_TASK_TITLE_CHARS` 200 + `title`; worker sem caret/body.
- #176 2º salto: BFS `MAX_DELEGATION_DEPTH = 3` (`item-delegations.ts`, `question`/`handoff`/`dispatch`, janela do item; `item-insights-reader.ts`; `local-usage.ts`) → `Validador` no Grafo/Lista/participantes/Finalizados; worker no SVG usa `exec-graph-node-agent-icon` (OpenCode), nunca avatar da dona.
- #176 Handoff: sem pill `Handoff ·`/`bot-secondary-chat-tag`, faixa `Em handoff (N)` ou caret órfão; split avatar `.bot-secondary-chat-origin-link` + `↗` `.bot-secondary-chat-link`; `chatParentTagText` removida.
- #176 Árvore: 1 dot/`.bot-chat-child` (rodando e concluído, `is-worker-linked`, `::before` none); status do item na L2; `.bot-chat-tasks-aligned` alinhado ao worker; `ui-audit` geométrico 420/520/560/920px.

## Dados críticos

- `src/data/chat-parent.ts` — `buildChatHierarchy`, `chatParentKindFor`, `chatParentContextLabel`, `chatParentTimeLabel`.
- `src/data/bot-card-activity.ts` — `deriveBotCardActivity`, `deriveBotCardRecentCollapse`, `deriveBotCardHomeCollapse`, `formatHomeDonutScopeText`, `isRunningExecution`.
- `src/data/bot-card-delegation.ts` — `deriveBotActiveDelegations`, `MAX_VISIBLE_DELEGATION_TARGETS = 2`; `BotDelegationLiveLine`.
- `src/data/item-insights-view.ts` — `insightWorkerDisplay`, `insightWorkerMetaHtml`, `renderItemInsightsHtml`; `ItemInsightsViewState`, `InsightWorkerDisplay`.
- `src/data/item-flow.ts` — `matchBotByExactToken`, `findBotByIdentity`, `extractBotFolderFromPath`, `resolveHandoffTargetBot`, `resolveItemFlowBots`, `resolveItemParticipants`.
- `src/data/execution-graph.ts` — `buildExecutionGraph`, `selectInitialExecutionNodeId`, `truncateGraphText`, `resolveWorkerAgentIconSrc`, `EXEC_GRAPH_WIDTH = 432`.
- `src/data/i18n.ts` — `resolvePanelLocale`, `getPanelStrings`, `translateUiTextToEnglish`, `translatePanelDomToEnglish`; chaves `exec*`/`chatParent*`.
- `src/data/dom-patch.ts` — `patchContainerHtml`, `morphChildren`, `morphElement`, `syncElementAttributes` (`<template>` inerte sob CSP).
- `scripts/ui-audit-fixtures.mjs` — `loadScenarios()` (8); `scripts/ui-audit-fixtures/` — `shared.mjs` + 1 módulo/cenário.
- `scripts/test-file.mjs` — runner focado; `scripts/ui-audit.mjs` — harness (`parseArgs`, `selectScenarios`, `runAudit`; `--out-dir`, `--scenario`).

## Outros módulos src/data/

- Snapshot/infra: `graph-builder.ts` (`buildSnapshot`, `compactSnapshotToByteBudget`, `modelChatForBotProvider`, `chatMatchesBotProvider`), `json-snapshot.ts`, `local-runtime.ts`, `brt-time.ts`, `view-helpers.ts`.
- Bots/telemetria: `bot-fs-reader.ts`, `bot-registry.ts`, `bot-view.ts`, `bot-drag.ts`, `model-context.ts`, `local-usage.ts`, `local-overlay.ts`, `usage-enrich.ts`, `usage-format.ts`, `usage-rounds.ts`, `opencode-config.ts`, `agent-icons.ts`.
- Workers/itens: `item-delegations`, `item-insights-parser`, `item-insights-reader`, `handoff-view`, `worker-report-view`, `worker-tool-log`, `subcard-view`, `agent-mail`, `pedido-text`, `chat-origin.ts`, `terminal-peek-view`, `open-actions`, `orca-cli-bridge`, `orca-session`, `diagnostics-export`, `drawer-text`, `task-checklist-view`, `session-tasks`.
- Esteira/feed/busca: `esteira-classificacao.ts`, `kanban-esteira.ts`, `backlog-esteira.ts`, `done-history.ts`, `pr-ci-filters.ts`, `activity-feed.ts`, `activity-view.ts`, `cockpit-search.ts`, `system-metrics.ts`, `worker-alerts.ts`, `png.ts`.

## Scripts e Testes

- `scripts/ui-audit-checks.mjs` — `BATTERY_IDS`, `evaluateClickContract`, `evaluateCssGeometry`, `evaluateAntiDuplication`, `evaluateI18nPayload`.
- `scripts/ui-audit-mosaic.mjs` — `MOSAIC_WIDTH = 1800`, `planMosaicRows`, `buildMosaicHtml`, `renderMosaicPng`.

## Testes

- `src/**/*.test.ts` e `src/**/*.dom.test.ts` — suíte `node:test` em `orca plugin test .`.
- `src/ui-audit.test.ts` — fixtures/mosaico/baterias/geometria; `ui-audit-scenario.test.ts` — `--scenario`; `scripts/test-file.test.ts`.

## Invariantes

- **Proibido `?query` em imports dinâmicos de teste** (quebra o CI `orca plugin test`).
- **CSP**: `panel.html` `default-src 'none'`/`script-src 'self'`/`connect-src 'none'`; `<template>` + `addEventListener`; preserva foco/hover/`<details>`/Drawer.
- **Datas em BRT**: `America/Sao_Paulo` via `brt-time.ts`/`view-helpers.ts`.
- **Cores (166)**: verde=saudável; azul=chat novo; roxo=delegação; âmbar=alertas; cinza=ocioso; tokens `--tf-bot-*`/`--tf-needs`; barra-pai usa token do chat-pai.
- **Grafo DAG (169/172)**: SVG puro/CSP-safe; raiz azul, handoff/validador roxo, workers verde/âmbar/cinza; toggle em `panelState`; sem `node:*`.
- **Base + Δ (167)**: base=`min(ctx[i],ctx[i-1])`; Δ=`max(0,diff)`; queda sem NaN; miss âmbar (`bot-seg-miss`).
- **UTF-8 sem BOM + LF**; `.gitattributes` `* -text`; **preservar `assets/`** (`src/manifest.test.ts`); **plugin público sem caminhos locais/privados**.
- **Zero `node:*` no painel** (`src/data/browser-imports.test.ts`); não criar `node_modules/orca`; **snapshot ≤ 256 KiB** read-only.
- **#174**: alvos de handoff nunca disparam juntos (`exclusive`); foco do worker usa `workspace.open` só como fallback.
