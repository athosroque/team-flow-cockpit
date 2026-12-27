# Mapa do Código — Team Flow Cockpit

team-flow-cockpit v1.3.0 trusted-worker: worker.ts snapshot; panel-frame.ts render.

## Entrada e painel

- src/worker.ts: `activate(orca)`, `gather`, `publishSnapshot`, `collectDoneHistory`; ≤256 KiB, `MAX_WORKER_SHOWS=6`, `MAX_BOT_CHATS=24`.
- src/panel-frame.ts: `initPanelState()`/`bindPanelEvents()`, boot `load()`; panel-source-helper.ts agrega módulos.
- src/panel/*.ts — 19 módulos (zero ciclos):
  - Bot Card: bot-card.ts (botCard/botCompactCard) + bot-card-activity.ts + chat-parent.ts (chatParentBarHtml/chatParentOriginKind/chatParentOriginOpenAttrs).
  - Item Drawer: item-drawer.ts (renderDrawer/closeDrawer) + item-drawer-parts.ts (drawerExecutions/drawerStageStepperHtml/drawerParticipantsHtml) + execution-graph.ts (DAG).
  - Telemetria/DOM: telemetry-dom.ts (currentViewKey/patchTelemetryDom, in-place).
  - Base: state.ts (PanelState/panelState), shared.ts (esc/pills/panelStrings), time-format.ts, worker-lookup.ts.
  - Demais: charts.ts (dispatchUsageHtml, Base + Δ), board-views.ts, worker-thread.ts, task-checklist.ts, top-bar.ts, render.ts, actions.ts, events.ts.
- src/panel.html/panel.css — iframe CSP, temas claro/escuro; protocol/types — contrato; #187 sem Legenda/Diagnóstico
- Chat/Home (145/148/158): Opção C Home limpa; recentNonHomeChat; chat-origin.ts (resolveChatOrigin, Passado por/Sent by).
- #162: truncatePedidoText (pedido-text.ts), friendlyWorkerTag (subcard-view.ts); expandedThreadCharts resetam em pagehide.
- #167: worker 3 linhas; pílula ctx abre .thread-chart-panel; Tools/Tarefas na L3.
- #169: Execuções DAG SVG + toggle Grafo | Lista/inspetor; execGraph* no patch.
- #170/#173: chat-pai Handoff/Chat .bot-chat-children[data-chat-kind]; .bot-chat-child/.bot-chat-dot (fio 1.5px, ramo 16px), subcards 1px.
- #171: normalizeStatusKey/questionPreview (view-helpers.ts); Needs you âmbar em 3 níveis no patchTelemetryDom.
- #172: Finalizados 12h/24h/7d+avatares/duração; Drawer/Grafo 4/4, PR MERGED, participantes, avatar SVG, ctx%.
- #174: stripRedundantItemTitlePrefix; handoff originSessionId→.bot-secondary-chat-link/.bot-secondary-chat-origin-link; foco focusWorkerSessionTerminal/workspace.open.
- #175: handoff roxo; chat expandido sem duplicar modelo/título/branch; MAX_TASK_TITLE_CHARS 200; worker sem caret/body.
- #176 BFS MAX_DELEGATION_DEPTH=3 (item-delegations/item-insights-reader/local-usage); Validador em Grafo/Lista/Finalizados; exec-graph-node-agent-icon.
- #176 Handoff: avatar+↗ origem/link; .bot-chat-dot/.bot-chat-child (is-worker-linked), L2; ui-audit 420/520/560/920px.
- #177: barra-pai→children→details; fim via workerTerminalOutcome/workerDoneReturnDispatchIds (L1 ● Concluído, L2 ⏳ Aguardando); ui-audit tree/worker-done.
- #178: executionStartedAtMs/currentTool/itemTelemetryState; Drawer Grade 2×2; Inspetor ⚡ Agora/tokens; Base+Δ sem lavanda; ui-audit grade/anti-dup/tokens/grafo.
- #179 Opção 3: `.exec-graph-chain` + `.exec-graph-gantt`; `executionDurationMs`/`queueDurationMs`; filtro handoff; `resolveS5BotAvatar`; Tarefas barra-pai.
- #168: `round-details-reader.ts` (`rounds:details`, SLIM/transcript); `snapshot-codec.ts` (S5); RPCs `assets:bots`/`activity:detail`/`item:details`/`rounds:details`; cache `message`/`mtimeNs/size`.
- #168 Isolamento: workers por `dispatchId`/`sessionId` (nunca `worktreePath`); `stripRedundantItemTitlePrefix` sem `:`.
- #180 foco: open-actions.ts `data-agent-session-id` em Card/Thread/Drawer/Grafo/Lista/Atividade; retry terminal.focus; Host API 1.10 sem foco de aba agent-session.
- #180 card: sem Detalhes/Retorno/Chat de handoff; mantém barra-pai + `≡ Tarefas`, Árvore Limpa, toggles Tools/Tarefas/ctx.
- #181: isolamento por item/dispatchId/sessionId; Gantt Multi-ondas com `.exec-gantt-tooltip` CSP-safe, `shortLabel`, `EXEC_GANTT_MIN_CTX_LABEL_PCT = 14`.
- #182: skills sem CLI; tempo por união de intervalos (≤ effectiveMs); CI suprimido em concluído/MERGED; limiar Gantt/Inspetor (50%); parseDoneMeans intro + seta 3+; ui-audit participant-arrow-coupled/insights-time-sum-100.
- #183: Gantt clique-only (1ª linha, hover CSS); handoff real/S5; ● Handoff roxo; cache hit/janela iguais.
- #184: topbar sem ↻; gavetas Filtros (`filtersDrawerOpen`) e Esteira (`esteiraVisibility`, `resolveEsteiraOpen`); Needs no header (`syncTopBarNeedsChipDom`); ui-audit `evaluateTopBarGeometry` 420/520/560/920.
- #185: topbar 1 linha >=560px (badge numérico, HUD nowrap); pico único Gantt/Inspetor (`resolveExecutionNodePeakContext`); seta após chip; ui-audit `topbar-single-line`/`participant-arrow-coupled`.

## Dados críticos

- src/data/chat-parent.ts — buildChatHierarchy/chatParentKindFor/chatParentContextLabel/chatParentTimeLabel.
- src/data/bot-card-activity.ts — deriveBotCardActivity/deriveBotCardRecentCollapse/deriveBotCardHomeCollapse/formatHomeDonutScopeText/isRunningExecution.
- src/data/bot-card-delegation.ts — deriveBotActiveDelegations/MAX_VISIBLE_DELEGATION_TARGETS = 2; BotDelegationLiveLine.
- src/data/item-insights-view.ts — insightWorkerDisplay/insightWorkerMetaHtml/renderItemInsightsHtml.
- src/data/item-flow.ts — matchBotByExactToken/extractBotFolderFromPath/resolveHandoffTargetBot/resolveItemFlowBots/resolveItemParticipants.
- src/data/execution-graph.ts — buildExecutionGraph/selectInitialExecutionNodeId/truncateGraphText/resolveWorkerAgentIconSrc/EXEC_GRAPH_WIDTH = 432.
- src/data/i18n.ts — resolvePanelLocale/getPanelStrings/translateUiTextToEnglish/translatePanelDomToEnglish; chaves exec*/chatParent*.
- src/data/dom-patch.ts — patchContainerHtml/morphChildren/morphElement/syncElementAttributes (template inerte/CSP).
- scripts/ui-audit-fixtures.mjs — `loadScenarios()` (8); ui-audit-fixtures/ — shared.mjs + 1/cenário.
- scripts/test-file.mjs — runner focado; scripts/ui-audit.mjs — harness (parseArgs/selectScenarios/runAudit; --out-dir/--scenario).

## Outros módulos src/data/

- Snapshot/infra: graph-builder.ts (buildSnapshot/compactSnapshot), json-snapshot.ts, local-runtime.ts, brt-time.ts, view-helpers.ts.
- Bots/telemetria: bot-fs-reader/bot-registry/bot-view/bot-drag/model-context/local-usage/local-overlay/usage-enrich/usage-format/usage-rounds/opencode-config/agent-icons.
- Workers/itens: item-delegations/item-insights-parser/item-insights-reader/handoff-view/worker-report-view/worker-tool-log/subcard-view/agent-mail/pedido-text/chat-origin/terminal-peek-view/open-actions/orca-cli-bridge/orca-session/diagnostics-export/drawer-text/task-checklist-view/session-tasks.
- Esteira/feed/busca: esteira-classificacao/kanban-esteira/backlog-esteira/done-history/pr-ci-filters/activity-feed/activity-view/cockpit-search/system-metrics/worker-alerts/png.

## Scripts e Testes

- scripts/ui-audit-checks.mjs — BATTERY_IDS + evaluate* (ClickContract/CssGeometry/AntiDuplication/TopBarGeometry/I18nPayload).
- scripts/ui-audit-mosaic.mjs — MOSAIC_WIDTH = 1800, planMosaicRows, buildMosaicHtml, renderMosaicPng.

## Testes

- src/**/*.test.ts e src/**/*.dom.test.ts — node:test via `orca plugin test .`.
- src/ui-audit.test.ts (fixtures/mosaico/geometria); ui-audit-scenario.test.ts; scripts/test-file.test.ts.

## Invariantes

- **Proibido `?query` em imports dinâmicos de teste** (quebra o CI `orca plugin test`).
- **CSP**: panel.html `default-src 'none'`/`script-src 'self'`/`connect-src 'none'`; `<template>` + addEventListener; preserva foco/hover/`<details>`/Drawer.
- Datas em BRT: America/Sao_Paulo via brt-time.ts/view-helpers.ts.
- Cores (166): verde=saudável; azul=chat novo; roxo=delegação; âmbar=alertas; cinza=ocioso; tokens `--tf-bot-*`/`--tf-needs`; barra-pai do chat-pai.
- Grafo DAG (169/172): SVG puro/CSP-safe; raiz azul, handoff/validador roxo, workers verde/âmbar/cinza; toggle em panelState.
- Base + Δ (167): base=`min(ctx[i],ctx[i-1])`; Δ=`max(0,diff)`; queda sem NaN; miss âmbar (`bot-seg-miss`).
- UTF-8 sem BOM + LF; .gitattributes `* -text`; preservar assets/ e plugin sem caminhos locais/privados.
- Zero node:* no painel; sem node_modules/orca; snapshot ≤ 256 KiB read-only.
- **#174**: handoff exclusivo; foco do worker usa workspace.open só como fallback.
