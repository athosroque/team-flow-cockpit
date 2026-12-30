# Mapa do Código — Team Flow Cockpit

team-flow-cockpit v1.3.0 trusted-worker: worker.ts snapshot; panel-frame.ts render.

## Entrada e painel

- src/worker.ts: activate(orca)/gather/publishSnapshot/collectDoneHistory; ≤256 KiB, MAX_WORKER_SHOWS=6, MAX_BOT_CHATS=24; worker/ (context, history-alerts, rpc-handlers, snapshot-publish).
- src/panel-frame.ts: initPanelState()/bindPanelEvents(), boot load(); panel-source-helper.ts/panel-css-helper.ts agregam módulos e panel-css/ (8 partes).
- src/panel/*.ts — 20 módulos + subpastas (zero ciclos):
  - Bot Card: bot-card.ts (botCard/botCompactCard) + bot-card-workers.ts + bot-card-activity.ts + bot-delegation.ts + chat-parent.ts (chatParentBarHtml/chatParentOriginKind).
  - Item Drawer: item-drawer.ts (renderDrawer/closeDrawer) + item-drawer-parts.ts + item-drawer-parts/ (header-participants, tokens-cost-view, execution-list, execution-rows) + execution-graph.ts (DAG) + execution-graph/ (graph-gantt, inspector-metrics, inspector-rows).
  - Worker thread: worker-thread.ts + worker-thread/ (worker-card, worker-line).
  - Telemetria/DOM: telemetry-dom.ts (currentViewKey/patchTelemetryDom, in-place) + telemetry-drawer.ts + telemetry-task-checklist.ts.
  - Base: state.ts (PanelState), shared.ts (esc/pills/panelStrings), time-format.ts, worker-lookup.ts.
  - Demais: charts.ts (dispatchUsageHtml, Base + Δ), board-views.ts, task-checklist.ts, top-bar.ts, render.ts, actions.ts, events.ts.
- src/types.ts (barrel) + types/ (snapshot-protocol-config, bots-sessions-telemetry, items-flow-insights).
- src/panel.html/panel.css — CSP, temas claro/escuro; protocol/types — contrato; #187 sem Legenda/Diagnóstico
- Chat/Home (145/148/158): Opção C Home limpa; recentNonHomeChat; chat-origin.ts (resolveChatOrigin, Passado por/Sent by).
- #162/#167/#169: truncatePedidoText/friendlyWorkerTag; worker 3 linhas; DAG SVG + toggle Grafo|Lista/inspetor; expandedThreadCharts reset pagehide.
- #170-#173: chat-pai Handoff/Chat (.bot-chat-children[data-chat-kind]); normalizeStatusKey/questionPreview, Needs you âmbar; Finalizados, Drawer/Grafo 4/4, PR MERGED, participantes, avatar SVG, ctx%.
- #174/#175: stripRedundantItemTitlePrefix; originSessionId→.bot-secondary-chat-link/-origin-link; foco focusWorkerSessionTerminal/workspace.open; MAX_TASK_TITLE_CHARS 200.
- #176/#177: BFS MAX_DELEGATION_DEPTH=3; Validador; ui-audit 420/520/560/920px; barra-pai→children→details; workerTerminalOutcome/workerDoneReturnDispatchIds.
- #178/#179: executionStartedAtMs/currentTool/itemTelemetryState; Drawer Grade 2×2; Inspetor ⚡ Agora/tokens; Base+Δ sem lavanda; `.exec-graph-chain`/`.exec-graph-gantt`, `executionDurationMs`/`queueDurationMs`, `resolveS5BotAvatar`.
- #168/#180/#181: `round-details-reader.ts` (`rounds:details`); `snapshot-codec.ts` (S5); isolamento `dispatchId`/`sessionId`; open-actions `data-agent-session-id`; Gantt `.exec-gantt-tooltip` CSP-safe, `EXEC_GANTT_MIN_CTX_LABEL_PCT = 14`.
- #182-#185: intervalo ≤ effectiveMs; Gantt clique-only; topbar sem ↻; gavetas Filtros (`filtersDrawerOpen`)/Esteira (`esteiraVisibility`, `resolveEsteiraOpen`); `syncTopBarNeedsChipDom`; topbar 1 linha >=560px; `resolveExecutionNodePeakContext`; ui-audit `evaluateTopBarGeometry`/`topbar-single-line`/`participant-arrow-coupled`/`insights-time-sum-100`.
- #190: itemEffectiveTime (coerente com Drawer) na pílula/topo/barra-pai (`bot-chat-parent-elapsed`); workerLastActivityAtMs=max(lastOutput,lastRound,lastTool,sessionUpdated) evita falso `Sem saída`.
- #188: Inspetor sob demanda sem `.exec-gantt-tooltip` (data-audit-focus-node; some em Lista); Auditoria Bento aberta por padrão com leitores clicáveis (item-insights-view/audit-bento.ts, corte 50 KiB); item-insights-reader/antigravity-reads.ts; ui-audit 4×temas.
- #189: model-pricing.ts (tarifa pública verificável, sem inventada); cost-breakdown.ts (OpenCode real, Antigravity sem tarifa, Home isolada); tokens-cost-view.ts (TOKENS & CUSTO).
- #191: activeNonHomeChats no snapshot/S5; buildChatHierarchy multi-parent, partitionChatParentChildren, countUniqueActiveItemsForBot; acordeão persistido (collapsedChatParents) + ondas concluídas compactas (expandedHandoffDone); delegationCount/pillDelegationCountText e divisória no card dono; isEmptyToolInputValue em tool-input.ts (tool pill sem `· {}`); UI Audit cobre multi-handoff, acordeão, ondas, 2 deleg. e tool pill vazia.
- #192: resolvedPr (sem falso PR pendente), participantes/handoffs reais (Orca-Dev/executor, Validador-Entregas), taskGroups multi-ator no bloco Tarefas, custo real OpenCode sem `~` + cobertura/Home excluída, Gantt W1..Wn com `ctx X%` até closedAtMs, leituras longas com corte 50 KB e parede (esforço); rodapé Fechado/Concluído + Copiar resumo; UI Audit 8/8 e checagem `drawer-edge-*` (borda direita sem overflow/colisão).
- #203: src/data/focus-mode.ts — classifyBotForFocusMode/partitionBotsForFocusMode (running > pending > resting), formatFocusSectionSummary/formatFocusRestDrawerSummary e resolveFocusPendingSummary.
- #203: switch focus-switch (data-toggle-focus-mode) no cabeçalho de BOTS DO TIME sem `.focus-hidden`/contador legado; densidades running (card completo) e pending (linha compacta data-focus-pending-row expansível via data-toggle-focus-pending); gaveta focus-rest-drawer/data-toggle-focus-rest-drawer; estado expandedFocusPendingBots/focusRestDrawerOpen.
- #203: ui-audit focus-mode-idle (light) e focus-mode-running (dark) em 420/520/560/920 com checks focus-*, fases de interação (linha/gaveta/switch), probes focus-* no click-contract e evaluateFocusModeGeometry (overflow/colisão/linha única/contraste/switch sem pill branco no dark).
- #205: card gigante `.human-gate`/`humanGate` removido do topo; Needs you só na Esteira; clique no chip `? N Você` abre a Esteira na aba Ativos.

## Dados críticos

- src/data/chat-parent.ts — buildChatHierarchy/partitionChatParentChildren/countUniqueActiveItemsForBot/chatParentKindFor/chatParentContextLabel/chatParentTimeLabel; src/data/tool-input.ts — isEmptyToolInputValue (browser-safe).
- src/data/bot-card-activity.ts — deriveBotCardActivity/deriveBotCardRecentCollapse/deriveBotCardHomeCollapse/formatHomeDonutScopeText/isRunningExecution.
- src/data/bot-card-delegation.ts — deriveBotActiveDelegations/MAX_VISIBLE_DELEGATION_TARGETS = 2; BotDelegationLiveLine; itemEffectiveTime.
- src/data/item-insights-view.ts — insightWorkerDisplay/insightWorkerMetaHtml/renderItemInsightsHtml; item-insights-view/audit-bento.ts.
- src/data/resolved-pr.ts — resolvePrInfo/normalizeRepoSlug (PR por link formal ou evidência em closeNote/eventos/comentários/relatórios).
- src/data/item-insights-reader/handoffs.ts — augmentInsightHandoffs/resolveInsightParticipants/collectSessionCompletedAtMap (role handoff/validator e completedAtMs reais).
- src/data/item-insights-reader/task-groups.ts — buildInsightTaskGroups (checklists multi-ator dono/handoff/worker/validador).
- src/data/item-flow.ts — matchBotByExactToken/extractBotFolderFromPath/resolveHandoffTargetBot/resolveItemFlowBots/resolveItemParticipants.
- src/data/execution-graph.ts — buildExecutionGraph/selectInitialExecutionNodeId/truncateGraphText/resolveWorkerAgentIconSrc/EXEC_GRAPH_WIDTH = 432; execution-graph/ (build, gantt, layout, model).
- src/data/i18n.ts — resolvePanelLocale/getPanelStrings/translateUiTextToEnglish/translatePanelDomToEnglish; i18n/ (strings-ptbr, strings-en).
- src/data/dom-patch.ts — patchContainerHtml/morphChildren/morphElement/syncElementAttributes.
- scripts/ui-audit-fixtures.mjs — `loadScenarios()` (10); ui-audit-fixtures/ — shared.mjs + bot-card-visibility/ + drawer-item-insights/ + focus-mode/.
- scripts/test-file.mjs — runner focado; scripts/ui-audit.mjs — harness; ui-audit/ (inclui collect-focus-mode.mjs) + ui-audit-checks/ (shared, click-*, css-geometry, focus-mode, geometry-*, anti-duplication, bridge/chromium/deps/report).

## Outros módulos src/data/

- Snapshot/infra: graph-builder.ts + graph-builder/ (chat-model,items-flow,snapshot-budget,snapshot-build,snapshot-wire,timeline,worker-live,workers), json-snapshot.ts, local-runtime.ts, brt-time.ts, view-helpers.ts + view-helpers/ (metrics-attention,status-titles).
- Bots/telemetria: bot-fs-reader/bot-registry/bot-view/bot-drag/model-context/local-usage (+/: items-aggregation,read-local-usage,rounds-cache,sqlite-readers)/usage-enrich/usage-format/usage-rounds/opencode-config/agent-icons/antigravity-telemetry/remote-bot-avatars.
- Workers/itens: item-delegations/item-insights-parser (+/: skills,stages,time)/item-insights-reader (+/: antigravity-reads,handoffs,identities,store,task-groups,telemetry)/handoff-view/worker-report-view/worker-report-reader/worker-tool-log/subcard-view/agent-mail/pedido-text/chat-origin/terminal-peek-view/open-actions/open-feedback/orca-cli-bridge (+/: bridge-catalog,bridge-core,cli-binary,cli-parsers)/orca-session/diagnostics-export/drawer-text/task-checklist-view/session-tasks/root-worktree-workers/resolved-pr.
- Esteira/feed/busca: esteira-classificacao/kanban-esteira/backlog-esteira/done-history/pr-ci-filters/activity-feed (+ /: events, outcomes, resolver)/activity-view/cockpit-search/system-metrics/worker-alerts/png.

## Scripts e Testes

- scripts/ui-audit-checks.mjs — BATTERY_IDS + evaluate* (ClickContract/CssGeometry/AntiDuplication/TopBar/I18nPayload).
- scripts/ui-audit-mosaic.mjs — MOSAIC_WIDTH = 1800,planMosaicRows,buildMosaicHtml,renderMosaicPng.
- src/**/*.test.ts e src/**/*.dom.test.ts — node:test via `orca plugin test .`.
- Suítes: ui-audit*, panel-frame*, graph-builder-*, bot-card-visibility*, item190-*, item-insights-reader*, local-usage*, orca-cli-bridge*, lote-a/b/c*, panel-css-integrity*, worker*; helpers *-test-helpers.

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
