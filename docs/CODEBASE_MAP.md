# Mapa do Código — Team Flow Cockpit

Plugin Orca público `team-flow-cockpit` (v1.3.0, `trusted-worker`, painel `mission-control` = **Team Flow**). `worker.ts` agrega snapshot read-only; `panel-frame.ts` renderiza no iframe. Índice enxuto com âncoras.

## Entrada e painel

- `src/worker.ts` — worker: `export default activate(orca)`, `deactivate`, `readSettings`, `gather`, `signatureOf`, `prepareSnapshotCandidate`, `publishSnapshot`, `collectDoneHistory`; tetos `MAX_POST_BYTES = MAX_SNAPSHOT_BYTES` (256 KiB), `MAX_WORKER_SHOWS = 6`, `MAX_BOT_CHATS = 24`.
- `src/panel-frame.ts` — render e eventos do painel: `render`, `renderDrawer`, `botCard`, `botCompactCard`, `workerThread`, `botsSection`, `pipeline`, `kanbanBoard`, `activityFeedHtml`, `botChartHtml`, `dispatchUsageHtml`, `patchTelemetryDom`, `updateBotCardActivityDom`; importa `item-insights-view.ts` e `dom-patch.ts`.
- `src/panel.html` — iframe com CSP restritiva e `#root`/`#drawer`/`#drawer-backdrop`.
- `src/panel.css` — estilos claro/escuro.
- `src/protocol.ts` — contrato tipado painel↔worker.
- `src/types.ts` — tipos JSON do snapshot e execuções.
- Contratos de chat/Home (itens 145/148/158): **Opção C** com **Home limpa** sem rótulo, `recentNonHomeChat` e link `bot-secondary-chat-link`; `chat-origin.ts` (`resolveChatOrigin`) com rótulos `Passado por`/`Sent by`.
- Polimento #162: `truncatePedidoText`/`MAX_CARD_PEDIDO_CHARS` (`pedido-text.ts`), `hasLocalBotCardActivity` (`bot-card-activity.ts`), `friendlyWorkerTag`/`⚡ WORKER #N` (`subcard-view.ts`); delegação deduplica e usa `botCardHandoffChatLabel`; `expandedThreadCharts` nascem recolhidos e resetam com os da Home em `visibilitychange`/`pagehide`.

## Dados críticos (âncoras exatas)

- `src/data/bot-card-activity.ts` — `deriveBotCardActivity`, `deriveBotCardRecentCollapse`, `deriveBotCardHomeCollapse`, `formatHomeDonutScopeText`, `sanitizeBotCardInlineText`, `normalizeBotCardLocale`, `isRunningExecution`; tipos `BotCardActivity`, `BotCardPriorityTone`.
- `src/data/bot-card-delegation.ts` — `deriveBotActiveDelegations`, `MAX_VISIBLE_DELEGATION_TARGETS = 2`; tipos `BotActiveDelegationSummary`, `BotDelegationTargetSummary`, `BotDelegationLiveLine`, `BotDelegationDropdownEntry`, `BotCardDelegationInput`.
- `src/data/item-insights-view.ts` — `insightWorkerDisplay`, `insightWorkerMetaHtml`, `renderItemInsightsHtml`; tipos `ItemInsightsViewState`, `InsightWorkerDisplay`.
- `src/data/item-flow.ts` — `matchBotByExactToken`, `findBotByIdentity`, `extractBotFolderFromPath`, `resolveHandoffTargetBot`, `resolveItemFlowBots`; tipos `BotIdentityLike`, `ItemFlowBotRef`, `ItemFlowBots`, `HandoffTargetBotHints`.
- `src/data/i18n.ts` — `resolvePanelLocale`, `getPanelStrings`, `translateUiTextToEnglish`, `translatePanelDomToEnglish`; `PanelStrings`, `PanelLocale`.
- `src/data/dom-patch.ts` — `patchContainerHtml`, `morphChildren`, `morphElement`, `syncElementAttributes` (parse em `<template>` inerte sob CSP).
- `scripts/ui-audit-fixtures.mjs` — `loadScenarios()` com 8 IDs para `--scenario <id>`: `clean-home-idle`, `worker-plus-chat-running`, `parallel-chat-running`, `home-active-with-chart`, `narrow-vs-wide`, `light-theme-and-en`, `drawer-item-insights`, `bot-card-visibility`; constantes `NOW_ISO`, `NOW_MS`, `NARROW_WIDTH`, `DRAWER_MID_WIDTH`, `WIDE_WIDTH`, `SNAPSHOT_BYTE_LIMIT`.
- `scripts/test-file.mjs` — runner focado `npm run test:file -- <arquivo>`; exports `ORCA_TEST_REGISTER_ENV`, `REGISTER_RELATIVE_PATHS`, `USAGE`, `discoverOrcaExecutables`, `resourceRootsFromExecutable`, `candidateRegisterPaths`, `resolveTestRegister`, `validateTestFiles`, `buildNodeTestArgs`, `runTestFile`.
- `scripts/ui-audit.mjs` — harness local; exports `parseArgs`, `selectScenarios`, `compilePanelBundle`, `createAuditServer`, `runAudit`; flags `--out-dir <dir>`, `--scenario <id>`/`--scenario=<id>` (focado: 1 cenário, sem mosaico).

## Outros módulos de `src/data/` (Node puro)

- Snapshot/infra: `graph-builder.ts` (`buildSnapshot`, `compactSnapshotToByteBudget`), `json-snapshot.ts` (`toJsonSnapshot`), `local-runtime.ts` (`resolveLocalUsagePaths`), `brt-time.ts` (`formatBrtClockParts`), `view-helpers.ts` (`formatBrasiliaDateTime`, `resolveThresholds`, `workerStateLabel`).
- Bots/telemetria: `bot-fs-reader.ts`, `bot-registry.ts`, `bot-view.ts`, `bot-drag.ts`, `model-context.ts`, `local-usage.ts`, `local-overlay.ts`, `usage-enrich.ts`, `usage-format.ts`, `usage-rounds.ts`, `opencode-config.ts`, `remote-bot-avatars.ts`, `agent-icons.ts`, `demo-fixture.ts`.
- Workers/itens: `item-delegations.ts`, `item-insights-parser.ts`, `item-insights-reader.ts`, `handoff-view.ts`, `worker-report-reader.ts`, `worker-report-view.ts`, `worker-tool-log.ts`, `subcard-view.ts`, `agent-mail.ts`, `pedido-text.ts`, `chat-origin.ts`, `terminal-peek.ts`, `terminal-peek-view.ts`, `open-actions.ts`, `open-feedback.ts`, `orca-cli-bridge.ts`, `orca-session.ts`, `diagnostics-export.ts`, `drawer-text.ts`, `task-checklist-view.ts`, `session-tasks.ts`.
- Esteira/feed/busca: `esteira-classificacao.ts`, `kanban-esteira.ts`, `backlog-esteira.ts`, `done-history.ts`, `pr-ci-filters.ts`, `activity-feed.ts`, `activity-view.ts`, `cockpit-search.ts`, `system-metrics.ts`, `worker-alerts.ts`, `png.ts`.

## Scripts auxiliares

- `scripts/ui-audit-checks.mjs` — 4 baterias puras (`BATTERY_IDS`: `anti-duplication`, `click-contract`, `css-geometry`, `i18n-payload`), `evaluateAntiDuplication`, `evaluateClickContract`, `evaluateCssGeometry`, `evaluateI18nPayload`, `getClickProbes`.
- `scripts/ui-audit-mosaic.mjs` — `MOSAIC_WIDTH = 1800`, `planMosaicRows`, `buildMosaicHtml`, `renderMosaicPng`, `readPngDimensions`.
- `scripts/ui-audit-report.mjs` — `buildMarkdownReport`; `ui-audit-bridge.mjs` — `buildBridgeScript`; `ui-audit-deps.mjs` — `loadEsbuild`, `loadPlaywrightCore`, `loadUiAuditDeps`; `ui-audit-chromium.mjs` — `resolveChromiumExecutable`.

## Testes

- `src/**/*.test.ts` e `src/**/*.dom.test.ts` — suíte `node:test` em `orca plugin test .`: módulos puros, DOM, manifesto e browser-imports.
- `src/ui-audit.test.ts` — fixtures/mosaico/baterias; `ui-audit-scenario.test.ts` — parser/filtro de `--scenario` sem Chromium.
- `scripts/test-file.test.ts` — cobre `scripts/test-file.mjs`: exit 0/≠0, sem argumentos, register e validação.

## Invariantes críticas

- **Proibido `?query` em imports dinâmicos de teste** (quebra o runner do CI `orca plugin test`).
- **CSP e `patchContainerHtml`**: `panel.html` com `default-src 'none'`, `script-src 'self'`, `connect-src 'none'`; proibido handler inline (`onclick`/CSP); usar `<template>` inerte/DOM seguro e delegação com `addEventListener`; `patchContainerHtml` preserva foco, hover, `<details>` e Drawer.
- **Datas em BRT**: `America/Sao_Paulo` (GMT-3) via `brt-time.ts`/`view-helpers.ts`, sem UTC cru.
- **Cores dos cards de bot (item 166)**: verde (`--tf-bot-green`/`--tf-bot-home`/`--tf-bot-worker`) = execução saudável; azul (`--tf-bot-chat`) = chat novo ativo; roxo (`--tf-bot-handoff`/alias `--tf-review`) = delegação; âmbar (`--tf-needs`/`--tf-token-miss`/`--tf-ctx-*`) só alertas; cinza (`--tf-bot-idle`) = ocioso; `BotDelegationLiveLine.liveTone` colore o status do dropdown.
- **UTF-8 sem BOM + LF** em todos os arquivos; `.gitattributes` usa `* -text`.
- **Preservar `assets/`** (ícones, capas, screenshots, agente/mascotes) — verificado em `src/manifest.test.ts`.
- **Plugin público sem caminhos locais/privados** em código, testes ou docs.
- **Zero `node:*` no bundle do painel** (`src/data/browser-imports.test.ts`); não criar `node_modules/orca`.
- **Snapshot ≤ 256 KiB** após compactação; dados read-only, sem escrita em bancos ou `~/.orca/bots/`.

## Comandos rápidos

- Iteração: `npm run test:file -- <arquivo.test.ts>`; UI focada: `node scripts/ui-audit.mjs --scenario <id>`.
- Gate final (1×, sem pipes que mascarem exit code): `orca plugin validate .`, `orca plugin test .`, `orca plugin check .`.
