# Mapa do Código — Team Flow Cockpit

`team-flow-cockpit` (v1.3.0, `trusted-worker`): worker.ts agrega snapshot; panel-frame.ts renderiza.

## Entrada e painel

- src/worker.ts — `activate(orca)`, `gather`, `publishSnapshot`, `collectDoneHistory`; tetos 256 KiB, `MAX_WORKER_SHOWS = 6`, `MAX_BOT_CHATS = 24`.
- src/panel-frame.ts — `initPanelState()`, `bindPanelEvents()`, boot `load()`; panel-source-helper.ts agrega módulos.
- src/panel/*.ts — 19 módulos (zero ciclos):
  - Bot Card: bot-card.ts (`botCard`, `botCompactCard`, `botsSection`) + bot-card-activity.ts + chat-parent.ts (`chatParentBarHtml`, `chatParentOriginKind`, `chatParentOriginOpenAttrs`).
  - Item Drawer: item-drawer.ts (`renderDrawer`, `closeDrawer`) + item-drawer-parts.ts (`drawerExecutions`, `drawerStageStepperHtml`, `drawerParticipantsHtml`) + execution-graph.ts (DAG).
  - Telemetria/DOM: telemetry-dom.ts (`currentViewKey`, `patchTelemetryDom`, in-place).
  - Base: state.ts (`PanelState`, `panelState`), shared.ts (esc, pills, `panelStrings`), time-format.ts, worker-lookup.ts.
  - Demais: charts.ts (`dispatchUsageHtml`, `Base + Δ`), board-views.ts, worker-thread.ts, task-checklist.ts, top-bar.ts, render.ts, actions.ts, events.ts.
- src/panel.html/panel.css — iframe (CSP restritiva), temas claro/escuro; protocol.ts/types.ts — contrato.
- Chat/Home (145/148/158): **Opção C** Home limpa; `recentNonHomeChat`; chat-origin.ts (`resolveChatOrigin`, `Passado por`/`Sent by`).
- #162: `truncatePedidoText` (pedido-text.ts), `friendlyWorkerTag` (subcard-view.ts); `expandedThreadCharts` resetam em pagehide.
- #167: worker 3 linhas; pílula ctx abre `.thread-chart-panel`; Tools/Tarefas na L3.
- #169: Execuções DAG SVG + toggle `Grafo | Lista`/inspetor; `execGraph*` no patch.
- #170/#173: chat-pai Handoff/Chat em `.bot-chat-children[data-chat-kind]`; árvore `.bot-chat-child`/`.bot-chat-dot` (fio 1.5px, ramo 16px), subcards 1px.
- #171: `normalizeStatusKey`/`questionPreview` (view-helpers.ts); Needs you âmbar em 3 níveis no `patchTelemetryDom`.
- #172: Finalizados 12h/24h/7d + avatares/duração; Drawer/Grafo 4·Concluído 4/4, PR MERGED, participantes, avatar SVG, ctx% real, R1→Validador→R2.
- #174: stripRedundantItemTitlePrefix; handoff originSessionId → .bot-secondary-chat-origin-link/.bot-secondary-chat-link; foco focusWorkerSessionTerminal (fallback workspace.open); modelChatForBotProvider/liveProvider.
- #175: handoff roxo; chat expandido sem duplicar modelo/título/branch; `MAX_TASK_TITLE_CHARS` 200 + title; worker sem caret/body.
- #176 2º salto: BFS `MAX_DELEGATION_DEPTH = 3` (item-delegations/item-insights-reader/local-usage); Validador no Grafo/Lista/participantes/Finalizados; worker exec-graph-node-agent-icon.
- #176 Handoff: avatar+↗ `.bot-secondary-chat-origin-link`/`.bot-secondary-chat-link`; árvore 1 `.bot-chat-dot`/`.bot-chat-child` (is-worker-linked), status na L2; ui-audit 420/520/560/920px.
- #177: ordem barra-pai→children→details; fim via workerTerminalOutcome/workerDoneReturnDispatchIds (L1 ● Concluído, L2 ⏳ Aguardando); Retorno trunca …; ui-audit tree-continuity/worker-done/return-text.
- #178: cadeia real (executionStartedAtMs/currentTool/itemTelemetryState); Drawer Grade 2×2, Próximo passo fora de Pronto quando; Inspetor ⚡ Agora/tokens; Base + Δ sem lavanda; ui-audit grade/anti-dup/parcial/tokens/lavanda/grafo.
- #179 Opção 3: Cadeia Macro `.exec-graph-chain` + Gantt `.exec-graph-gantt` (pausas, paralelismo, teclado).
- #179 tempo/handoff/S5: tempo efetivo por transições (`executionDurationMs`/`queueDurationMs`, sem pausa Planned); filtro handoff intruso; avatares `resolveS5BotAvatar`; Tarefas na barra-pai (`details.bot-chat-parent-tasks`).
- #168 Dados: `round-details-reader.ts` (lazy `rounds:details` OpenCode SLIM `part_message_id_id_idx` + Antigravity `transcript.jsonl` `roundOffsets`).
- #168 Snapshot: `snapshot-codec.ts` (S5 compaction, tuplas `rounds`, browser-safe) + RPCs frios `assets:bots`/`activity:detail`/`item:details`/`rounds:details`.
- #168 Cache incremental: `message` watermark OpenCode; `mtimeNs/size` Antigravity.
- #168 Isolamento: workers por identidade (`dispatchId`/`sessionId`, nunca `worktreePath`); `▸ Retorno`/`▸ Detalhes` alinhados; `stripRedundantItemTitlePrefix` sem `:`.

## Dados críticos

- src/data/chat-parent.ts — buildChatHierarchy, chatParentKindFor, chatParentContextLabel, chatParentTimeLabel.
- src/data/bot-card-activity.ts — deriveBotCardActivity, deriveBotCardRecentCollapse, deriveBotCardHomeCollapse, formatHomeDonutScopeText, isRunningExecution.
- src/data/bot-card-delegation.ts — deriveBotActiveDelegations, MAX_VISIBLE_DELEGATION_TARGETS = 2; BotDelegationLiveLine.
- src/data/item-insights-view.ts — insightWorkerDisplay, insightWorkerMetaHtml, renderItemInsightsHtml.
- src/data/item-flow.ts — matchBotByExactToken, findBotByIdentity, extractBotFolderFromPath, resolveHandoffTargetBot, resolveItemFlowBots, resolveItemParticipants.
- src/data/execution-graph.ts — buildExecutionGraph, selectInitialExecutionNodeId, truncateGraphText, resolveWorkerAgentIconSrc, EXEC_GRAPH_WIDTH = 432.
- src/data/i18n.ts — resolvePanelLocale, getPanelStrings, translateUiTextToEnglish, translatePanelDomToEnglish; chaves exec*/chatParent*.
- src/data/dom-patch.ts — patchContainerHtml, morphChildren, morphElement, syncElementAttributes (`<template>` inerte sob CSP).
- scripts/ui-audit-fixtures.mjs — `loadScenarios()` (8); scripts/ui-audit-fixtures/ — shared.mjs + 1/cenário.
- scripts/test-file.mjs — runner focado; scripts/ui-audit.mjs — harness (parseArgs, selectScenarios, runAudit; --out-dir, --scenario).

## Outros módulos src/data/

- Snapshot/infra: graph-builder.ts (buildSnapshot, compactSnapshotToByteBudget, modelChatForBotProvider, chatMatchesBotProvider), json-snapshot.ts, local-runtime.ts, brt-time.ts, view-helpers.ts.
- Bots/telemetria: bot-fs-reader, bot-registry, bot-view, bot-drag, model-context, local-usage, local-overlay, usage-enrich, usage-format, usage-rounds, opencode-config, agent-icons.
- Workers/itens: item-delegations, item-insights-parser, item-insights-reader, handoff-view, worker-report-view, worker-tool-log, subcard-view, agent-mail, pedido-text, chat-origin, terminal-peek-view, open-actions, orca-cli-bridge, orca-session, diagnostics-export, drawer-text, task-checklist-view, session-tasks.
- Esteira/feed/busca: esteira-classificacao, kanban-esteira, backlog-esteira, done-history, pr-ci-filters, activity-feed, activity-view, cockpit-search, system-metrics, worker-alerts, png.

## Scripts e Testes

- scripts/ui-audit-checks.mjs — BATTERY_IDS, evaluateClickContract, evaluateCssGeometry, evaluateAntiDuplication, evaluateI18nPayload.
- scripts/ui-audit-mosaic.mjs — MOSAIC_WIDTH = 1800, planMosaicRows, buildMosaicHtml, renderMosaicPng.

## Testes

- src/**/*.test.ts e src/**/*.dom.test.ts — node:test via `orca plugin test .`.
- src/ui-audit.test.ts (fixtures/mosaico/geometria); ui-audit-scenario.test.ts (--scenario); scripts/test-file.test.ts.

## Invariantes

- **Proibido `?query` em imports dinâmicos de teste** (quebra o CI `orca plugin test`).
- **CSP**: panel.html `default-src 'none'`/`script-src 'self'`/`connect-src 'none'`; `<template>` + addEventListener; preserva foco/hover/`<details>`/Drawer.
- Datas em BRT: America/Sao_Paulo via brt-time.ts/view-helpers.ts.
- Cores (166): verde=saudável; azul=chat novo; roxo=delegação; âmbar=alertas; cinza=ocioso; tokens `--tf-bot-*`/`--tf-needs`; barra-pai token do chat-pai.
- Grafo DAG (169/172): SVG puro/CSP-safe; raiz azul, handoff/validador roxo, workers verde/âmbar/cinza; toggle em panelState; sem node:*.
- Base + Δ (167): base=`min(ctx[i],ctx[i-1])`; Δ=`max(0,diff)`; queda sem NaN; miss âmbar (`bot-seg-miss`).
- UTF-8 sem BOM + LF; .gitattributes `* -text`; preservar assets/ (`src/manifest.test.ts`); plugin público sem caminhos locais/privados.
- Zero node:* no painel (`src/data/browser-imports.test.ts`); não criar node_modules/orca; snapshot ≤ 256 KiB read-only.
- **#174**: alvos de handoff nunca disparam juntos (exclusive); foco do worker usa workspace.open só como fallback.
