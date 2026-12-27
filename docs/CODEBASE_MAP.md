# Mapa do Código — Team Flow Cockpit

team-flow-cockpit v1.3.0 trusted-worker: worker.ts snapshot; panel-frame.ts render.

## Entrada e painel

- src/worker.ts: `activate(orca)`, `gather`, `publishSnapshot`, `collectDoneHistory`; ≤256 KiB, `MAX_WORKER_SHOWS=6`, `MAX_BOT_CHATS=24`. Delega a worker/ (context, history-alerts, rpc-handlers, snapshot-publish).
- src/panel-frame.ts: `initPanelState()`/`bindPanelEvents()`, boot `load()`; panel-source-helper.ts agrega módulos; panel-css-helper.ts agrega panel-css/ (8 partes: tokens-topbar-grid, boards-esteira, bot-cards, bot-rows-activity, drawer-executions, footer-responsive-insights, item-drawer, worker-threads).
- src/panel/*.ts — 19 módulos + subpastas (zero ciclos):
  - Bot Card: bot-card.ts (botCard/botCompactCard) + bot-card-activity.ts + chat-parent.ts (chatParentBarHtml/chatParentOriginKind).
  - Item Drawer: item-drawer.ts (renderDrawer/closeDrawer) + item-drawer-parts.ts + item-drawer-parts/ (header-participants, execution-list, execution-rows) + execution-graph.ts (DAG) + execution-graph/ (graph-gantt, inspector-metrics, inspector-rows).
  - Worker thread: worker-thread.ts + worker-thread/ (worker-card, worker-line).
  - Telemetria/DOM: telemetry-dom.ts (currentViewKey/patchTelemetryDom, in-place).
  - Base: state.ts (PanelState), shared.ts (esc/pills/panelStrings), time-format.ts, worker-lookup.ts.
  - Demais: charts.ts (dispatchUsageHtml, Base + Δ), board-views.ts, task-checklist.ts, top-bar.ts, render.ts, actions.ts, events.ts.
- src/types.ts (barrel) + types/ (snapshot-protocol-config, bots-sessions-telemetry, items-flow-insights).
- src/panel.html/panel.css — iframe CSP, temas claro/escuro; protocol/types — contrato; #187 sem Legenda/Diagnóstico
- Chat/Home (145/148/158): Opção C Home limpa; recentNonHomeChat; chat-origin.ts (resolveChatOrigin, Passado por/Sent by).
- #162/#167/#169: truncatePedidoText/friendlyWorkerTag; worker 3 linhas; DAG SVG + toggle Grafo|Lista/inspetor; expandedThreadCharts resetam em pagehide.
- #170/#171/#172/#173: chat-pai Handoff/Chat (.bot-chat-children[data-chat-kind]); normalizeStatusKey/questionPreview, Needs you âmbar; Finalizados, Drawer/Grafo 4/4, PR MERGED, participantes, avatar SVG, ctx%.
- #174/#175: stripRedundantItemTitlePrefix; handoff originSessionId→.bot-secondary-chat-link/.bot-secondary-chat-origin-link; foco focusWorkerSessionTerminal/workspace.open; MAX_TASK_TITLE_CHARS 200.
- #176/#177: BFS MAX_DELEGATION_DEPTH=3; Validador; ui-audit 420/520/560/920px; barra-pai→children→details; workerTerminalOutcome/workerDoneReturnDispatchIds (L1 ● Concluído, L2 ⏳ Aguardando).
- #178/#179: executionStartedAtMs/currentTool/itemTelemetryState; Drawer Grade 2×2; Inspetor ⚡ Agora/tokens; Base+Δ sem lavanda; `.exec-graph-chain`/`.exec-graph-gantt`, `executionDurationMs`/`queueDurationMs`, `resolveS5BotAvatar`.
- #168/#180/#181: `round-details-reader.ts` (`rounds:details`); `snapshot-codec.ts` (S5); isolamento por `dispatchId`/`sessionId`; open-actions.ts `data-agent-session-id`; Gantt Multi-ondas `.exec-gantt-tooltip` CSP-safe, `EXEC_GANTT_MIN_CTX_LABEL_PCT = 14`.
- #182-#185: skills sem CLI; união de intervalos (≤ effectiveMs); Gantt clique-only; topbar sem ↻; gavetas Filtros (`filtersDrawerOpen`) e Esteira (`esteiraVisibility`, `resolveEsteiraOpen`); `syncTopBarNeedsChipDom`; topbar 1 linha >=560px; `resolveExecutionNodePeakContext`; ui-audit `evaluateTopBarGeometry`/`topbar-single-line`/`participant-arrow-coupled`/`insights-time-sum-100`.

## Dados críticos

- src/data/chat-parent.ts — buildChatHierarchy/chatParentKindFor/chatParentContextLabel/chatParentTimeLabel.
- src/data/bot-card-activity.ts — deriveBotCardActivity/deriveBotCardRecentCollapse/deriveBotCardHomeCollapse/formatHomeDonutScopeText/isRunningExecution.
- src/data/bot-card-delegation.ts — deriveBotActiveDelegations/MAX_VISIBLE_DELEGATION_TARGETS = 2; BotDelegationLiveLine.
- src/data/item-insights-view.ts — insightWorkerDisplay/insightWorkerMetaHtml/renderItemInsightsHtml.
- src/data/item-flow.ts — matchBotByExactToken/extractBotFolderFromPath/resolveHandoffTargetBot/resolveItemFlowBots/resolveItemParticipants.
- src/data/execution-graph.ts — buildExecutionGraph/selectInitialExecutionNodeId/truncateGraphText/resolveWorkerAgentIconSrc/EXEC_GRAPH_WIDTH = 432; execution-graph/ (build, gantt, layout, model).
- src/data/i18n.ts — resolvePanelLocale/getPanelStrings/translateUiTextToEnglish/translatePanelDomToEnglish; i18n/ (strings-ptbr, strings-en).
- src/data/dom-patch.ts — patchContainerHtml/morphChildren/morphElement/syncElementAttributes (template inerte/CSP).
- scripts/ui-audit-fixtures.mjs — `loadScenarios()` (8); ui-audit-fixtures/ — shared.mjs + 1/cenário (bot-card-visibility/, drawer-item-insights/).
- scripts/test-file.mjs — runner focado; scripts/ui-audit.mjs — harness (--out-dir/--scenario); ui-audit/ (server, run-scenario, collect-clicks, collect-geometry); ui-audit-checks/ (shared, click-contract, click-probes, css-geometry, geometry-details, geometry-views, anti-duplication); ui-audit-bridge/chromium/deps/report.mjs.

## Outros módulos src/data/

- Snapshot/infra: graph-builder.ts + graph-builder/ (chat-model, items-flow, snapshot-budget, snapshot-build, snapshot-wire, timeline, worker-live, workers), json-snapshot.ts, local-runtime.ts, brt-time.ts, view-helpers.ts + view-helpers/ (metrics-attention, status-titles).
- Bots/telemetria: bot-fs-reader/bot-registry/bot-view/bot-drag/model-context/local-usage (+ local-usage/: items-aggregation, read-local-usage, rounds-cache, sqlite-readers)/usage-enrich/usage-format/usage-rounds/opencode-config/agent-icons/antigravity-telemetry/remote-bot-avatars.
- Workers/itens: item-delegations/item-insights-parser (+ /: skills, stages, time)/item-insights-reader (+ /: identities, store, telemetry)/handoff-view/worker-report-view/worker-report-reader/worker-tool-log/subcard-view/agent-mail/pedido-text/chat-origin/terminal-peek-view/open-actions/open-feedback/orca-cli-bridge (+ /: bridge-catalog, bridge-core, cli-binary, cli-parsers)/orca-session/diagnostics-export/drawer-text/task-checklist-view/session-tasks/root-worktree-workers.
- Esteira/feed/busca: esteira-classificacao/kanban-esteira/backlog-esteira/done-history/pr-ci-filters/activity-feed (+ /: events, outcomes, resolver)/activity-view/cockpit-search/system-metrics/worker-alerts/png.

## Scripts e Testes

- scripts/ui-audit-checks.mjs — BATTERY_IDS + evaluate* (ClickContract/CssGeometry/AntiDuplication/TopBarGeometry/I18nPayload).
- scripts/ui-audit-mosaic.mjs — MOSAIC_WIDTH = 1800, planMosaicRows, buildMosaicHtml, renderMosaicPng.
- src/**/*.test.ts e src/**/*.dom.test.ts — node:test via `orca plugin test .`.
- Suítes divididas: ui-audit*.test.ts (base/checks/click-contract/css-geometry/items-181-185/scenario), panel-frame*.test.ts (dom/atividade/chat-origin/exec-graph/gantt/handoff/home/insights/stage3/task-checklist/onda2), graph-builder-*.test.ts, bot-card-visibility*.dom.test.ts, item-insights-reader*.test.ts, local-usage*.test.ts, orca-cli-bridge*.test.ts, lote-a/b/c*.test.ts, panel-css-integrity*.test.ts, worker*.test.ts; helpers *-test-helpers.

## Invariantes

- **Proibido `?query` em imports dinâmicos de teste** (quebra o CI `orca plugin test`).
- **CSP**: panel.html `default-src 'none'`/`script-src 'self'`/`connect-src 'none'`; `<template>` + addEventListener; preserva foco/hover/`<details>`/Drawer.
- Datas em BRT: America/Sao_Paulo via brt-time.ts/view-helpers.ts.
- Cores (166): verde=saudável; azul=chat novo; roxo=delegação; âmbar=alertas; cinza=ocioso; tokens `--tf-bot-*`/`--tf-needs`; barra-pai do chat-pai.
- Grafo DAG (169/172): SVG puro/CSP-safe; raiz azul, handoff/validador roxo, workers verde/âmbar/cinza; toggle em panelState.
- Base + Δ (167): base=`min(ctx[i],ctx[i-1])`; Δ=`max(0,diff)`; queda sem NaN; miss âmbar (`bot-seg-miss`).
- UTF-8 sem BOM + LF; .gitattributes `* -text`; preservar assets/ e plugin sem caminhos locais/privados.
- Zero node:* no painel; sem node_modules/orca; snapshot ≤256KiB.
- **#174**: handoff exclusivo; foco do worker usa workspace.open só como fallback.
