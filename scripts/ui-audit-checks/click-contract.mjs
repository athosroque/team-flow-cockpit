import { diffDropdownStates } from './click-probes.mjs'
import { NAVIGATION_METHODS, PRODUCTION_WARNING_CODES } from './shared.mjs'

export function evaluateClickContract(input = {}) {
  const scenarioId = input.scenarioId ?? ''
  const probes = Array.isArray(input.probes) ? input.probes : []
  const issues = []
  const warnings = []
  const results = []

  for (const probe of probes) {
    const probeIssues = []
    const id = probe?.id ?? probe?.selector ?? 'probe'
    const kind = probe?.kind ?? ''
    if (probe?.clickError) {
      const message = `${id}: clique real falhou (${probe.clickError})`
      issues.push({ probeId: id, message })
      results.push({
        id,
        kind,
        selector: probe?.selector ?? '',
        ok: false,
        issues: [message],
        actions: []
      })
      continue
    }
    const expected = probe?.expected ?? {}
    const actions = Array.isArray(probe?.actions) ? probe.actions : []
    const beforeDropdowns = probe?.before?.dropdowns ?? probe?.before ?? {}
    const afterDropdowns = probe?.after?.dropdowns ?? probe?.after ?? {}
    const beforeGraph = probe?.before?.execGraph ?? probe?.beforeGraph ?? null
    const afterGraph = probe?.after?.execGraph ?? probe?.afterGraph ?? null
    const beforeFocus = probe?.before?.focus ?? null
    const afterFocus = probe?.after?.focus ?? null
    const { before, after, changed } = diffDropdownStates(beforeDropdowns, afterDropdowns)
    const addIssue = (message) => probeIssues.push(`${id}: ${message}`)
    const openBotActions = actions.filter((action) => action?.method === 'action:open-bot')
    const openWorkspaceActions = actions.filter((action) => action?.method === 'action:open-workspace')
    const navigationActions = actions.filter((action) => NAVIGATION_METHODS.includes(action?.method))
    const clipboardActions = actions.filter(
      (action) =>
        action?.type === 'clipboard.writeText' || action?.method === 'navigator.clipboard.writeText'
    )
    const requireDropdownUnchanged = () => {
      if (changed.length > 0) {
        addIssue(`dropdown alterado sem permissão (${changed.join(', ')})`)
      }
    }
    const requireNoNavigation = () => {
      if (navigationActions.length > 0) {
        addIssue(`ação de navegação inesperada: ${navigationActions.map((action) => action.method).join(', ')}`)
      }
    }

    switch (kind) {
      case 'bot-home-name': {
        if (openBotActions.length === 0) addIssue('ação action:open-bot ausente')
        const wrongBot = openBotActions.filter((action) => (action.payload?.botId ?? '') !== (expected.botId ?? ''))
        if (wrongBot.length > 0) {
          addIssue(`action:open-bot com botId diferente do esperado (${expected.botId ?? ''})`)
        }
        requireDropdownUnchanged()
        const chatIds = openBotActions.map((action) => action.payload?.chatId ?? null)
        if (expected.forbiddenChatId && chatIds.includes(expected.forbiddenChatId)) {
          addIssue(`payload.chatId herdou o chat encerrado ${expected.forbiddenChatId}`)
        }
        if (expected.parallelChatId && chatIds.includes(expected.parallelChatId)) {
          warnings.push({
            code: PRODUCTION_WARNING_CODES.botHomeInheritsParallelChatId,
            scenarioId,
            probeId: id,
            selector: probe.selector ?? '',
            chatId: expected.parallelChatId,
            message:
              'bot-home-name herdou o chatId do chat paralelo (achado #1 do Estágio 1; lock de src/)'
          })
        }
        break
      }
      case 'open-bot': {
        if (openBotActions.length === 0) {
          addIssue('ação action:open-bot ausente')
        } else {
          for (const action of openBotActions) {
            if ((action.payload?.chatId ?? null) !== (expected.chatId ?? null)) {
              addIssue(`action:open-bot com chatId ${action.payload?.chatId ?? null}, esperado ${expected.chatId ?? null}`)
            }
            if (expected.botId && (action.payload?.botId ?? '') !== expected.botId) {
              addIssue(`action:open-bot com botId ${action.payload?.botId ?? ''}, esperado ${expected.botId}`)
            }
          }
          if (expected.exclusive === true) {
            if (openBotActions.length !== 1) {
              addIssue(`esperado exatamente 1 action:open-bot, recebido ${openBotActions.length}`)
            }
            if (openWorkspaceActions.length > 0) {
              addIssue('ação action:open-workspace inesperada junto com action:open-bot')
            }
          }
        }
        requireDropdownUnchanged()
        break
      }
      case 'open-workspace': {
        if (openWorkspaceActions.length === 0) {
          addIssue('ação action:open-workspace ausente')
        } else {
          for (const action of openWorkspaceActions) {
            if ((action.payload?.workspaceId ?? '') !== (expected.workspaceId ?? '')) {
              addIssue(
                `action:open-workspace com workspaceId ${action.payload?.workspaceId ?? ''}, esperado ${expected.workspaceId ?? ''}`
              )
            }
            if (expected.sessionId && (action.payload?.sessionId ?? '') !== expected.sessionId) {
              addIssue(
                `action:open-workspace com sessionId ${action.payload?.sessionId ?? ''}, esperado ${expected.sessionId}`
              )
            }
          }
        }
        requireDropdownUnchanged()
        break
      }
      case 'toggle': {
        const threadKey = probe?.threadKey ?? ''
        if (!threadKey) addIssue('threadKey ausente no probe de toggle')
        const expectedOpen = Boolean(expected.open)
        const targetChart = probe?.target === 'chart'
        const beforeState = before[threadKey] ?? null
        const afterState = after[threadKey] ?? null
        if (!beforeState || !afterState) {
          addIssue(`thread ${threadKey} não encontrado no estado de dropdowns`)
        } else {
          const beforeField = targetChart ? beforeState.chartOpen : beforeState.body
          const afterField = targetChart ? afterState.chartOpen : afterState.body
          if (beforeField === expectedOpen) {
            addIssue(
              `${targetChart ? 'gráfico' : 'dropdown'} já estava ${expectedOpen ? 'aberto' : 'fechado'} antes do clique`
            )
          }
          if (afterField !== expectedOpen) {
            addIssue(
              `${targetChart ? 'gráfico' : 'dropdown'} deveria ficar ${expectedOpen ? 'aberto' : 'fechado'} após o clique`
            )
          }
          if (targetChart) {
            if (afterState.pillAria !== null && afterState.pillAria !== expectedOpen) {
              addIssue(`aria-expanded do .metrics-dd-btn=${afterState.pillAria}, esperado ${expectedOpen}`)
            }
          } else {
            if (afterState.toggleAria !== null && afterState.toggleAria !== expectedOpen) {
              addIssue(`aria-expanded do .thread-toggle=${afterState.toggleAria}, esperado ${expectedOpen}`)
            }
          }
        }
        if (changed.length !== 1 || changed[0] !== threadKey) {
          addIssue(`dropdowns alterados deveriam ser só ${threadKey}, mas foram: ${changed.join(', ') || 'nenhum'}`)
        }
        requireNoNavigation()
        break
      }
      case 'tool-log-toggle': {
        const threadKey = probe?.threadKey ?? ''
        if (!threadKey) addIssue('threadKey ausente no probe de tool log')
        const expectedOpen = Boolean(expected.open)
        const beforeState = before[threadKey] ?? null
        const afterState = after[threadKey] ?? null
        if (!beforeState || !afterState) {
          addIssue(`thread ${threadKey} não encontrado no estado de dropdowns`)
        } else {
          if (beforeState.toolLogOpen === expectedOpen) {
            addIssue(`log de tools já estava ${expectedOpen ? 'aberto' : 'fechado'} antes do clique`)
          }
          if (afterState.toolLogOpen !== expectedOpen) {
            addIssue(`log de tools deveria ficar ${expectedOpen ? 'aberto' : 'fechado'} após o clique`)
          }
          if (afterState.toolLogAria !== expectedOpen) {
            addIssue(`aria-expanded do .thread-tool-log-toggle=${afterState.toolLogAria}, esperado ${expectedOpen}`)
          }
          const arrow = expectedOpen ? '▾ Tools' : '▸ Tools'
          if (!afterState.toolToggleText.includes(arrow)) {
            addIssue(`texto do toggle de tools "${afterState.toolToggleText}" não contém "${arrow}"`)
          }
          if (beforeState.body !== afterState.body || beforeState.chartOpen !== afterState.chartOpen) {
            addIssue('abertura de tools alterou corpo/gráfico do subcard')
          }
          if (expectedOpen) {
            if (afterState.looseTelemetry > 0) {
              addIssue(`.worker-telemetry solta presente (${afterState.looseTelemetry}×)`)
            }
            if (afterState.toolLogOverflow) {
              addIssue('overflow horizontal detectado com o log de tools aberto')
            }
            if (afterState.toolLogCollisions > 0) {
              addIssue(`colisão de geometria com o log de tools aberto (${afterState.toolLogCollisions}×)`)
            }
          }
        }
        if (changed.length !== 1 || changed[0] !== threadKey) {
          addIssue(`dropdowns alterados deveriam ser só ${threadKey}, mas foram: ${changed.join(', ') || 'nenhum'}`)
        }
        requireNoNavigation()
        break
      }
      case 'open-item-drawer': {
        const drawerOpens = actions.filter((action) => action?.method === 'ui.drawer.open')
        if (drawerOpens.length === 0) {
          addIssue('ação ui.drawer.open ausente (Drawer não abriu)')
        } else {
          for (const action of drawerOpens) {
            if (action.payload?.open === false) addIssue('ui.drawer.open com payload.open=false')
            if (
              expected.itemTitleIncludes &&
              !String(action.payload?.itemTitle ?? '').includes(expected.itemTitleIncludes)
            ) {
              addIssue(`itemTitle do Drawer não contém "${expected.itemTitleIncludes}"`)
            }
          }
        }
        const insightsRequests = actions.filter((action) => action?.method === 'action:item-insights')
        if (insightsRequests.length === 0) {
          addIssue('RPC action:item-insights ausente ao abrir o Drawer')
        } else {
          for (const action of insightsRequests) {
            if (
              expected.itemNumber !== undefined &&
              Number(action.payload?.itemNumber) !== Number(expected.itemNumber)
            ) {
              addIssue(
                `action:item-insights com itemNumber ${action.payload?.itemNumber}, esperado ${expected.itemNumber}`
              )
            }
          }
        }
        if (openBotActions.length > 0) {
          addIssue(`ação de navegação inesperada: ${openBotActions.map((action) => action.method).join(', ')}`)
        }
        if (openWorkspaceActions.length > 0) {
          addIssue(
            `ação de navegação inesperada: ${openWorkspaceActions.map((action) => action.method).join(', ')}`
          )
        }
        if (afterGraph) {
          if (afterGraph.inspectorNodeId || Number(afterGraph.inspectorCount ?? 0) > 0) {
            addIssue('Inspetor deveria começar fechado por padrão ao abrir o Drawer')
          }
          if (Number(afterGraph.inspectorHintCount ?? 0) !== 1) {
            addIssue('dica [data-exec-inspector-hint="1"] ausente ao abrir o Drawer')
          }
          if (afterGraph.inspectorHintOpen !== 'false') {
            addIssue(
              `dica do Inspetor deveria indicar fechado (data-inspector-open=${afterGraph.inspectorHintOpen ?? 'ausente'})`
            )
          }
          if (Number(afterGraph.legacyTooltipCount ?? 0) > 0) {
            addIssue('.exec-gantt-tooltip legado presente no Drawer')
          }
        }
        requireDropdownUnchanged()
        break
      }
      case 'exec-graph-node': {
        const nodeId = String(probe?.nodeId ?? expected.nodeId ?? '')
        if (!nodeId) addIssue('nodeId ausente no probe do grafo')
        if (!afterGraph) {
          addIssue('estado do grafo ausente após o clique')
        } else {
          if (afterGraph.view && afterGraph.view !== 'graph') {
            addIssue(`visão após clique em nó deveria ser graph, mas foi ${afterGraph.view}`)
          }
          if (Number(afterGraph.legacyTooltipCount ?? 0) > 0) {
            addIssue('.exec-gantt-tooltip legado presente após clique no nó')
          }
          if (expected.close === true) {
            if (!beforeGraph || beforeGraph.inspectorNodeId !== nodeId) {
              addIssue(`inspetor deveria estar aberto em ${nodeId} antes de fechar (${beforeGraph?.inspectorNodeId ?? 'ausente'})`)
            }
            if (afterGraph.selectedNodeId) {
              addIssue(`nó ainda selecionado (${afterGraph.selectedNodeId}) após clicar novamente`)
            }
            if (afterGraph.inspectorNodeId) {
              addIssue(`inspetor ainda aberto (${afterGraph.inspectorNodeId}) após clicar novamente`)
            }
            if (afterGraph.inspectorHintOpen !== 'false') {
              addIssue('dica do Inspetor deveria indicar fechado após alternar o mesmo nó')
            }
            if (Number(afterGraph.graphNodeCount ?? 0) < 1) addIssue('grafo sem nós após fechar o Inspetor')
          } else {
            if (afterGraph.selectedNodeId !== nodeId) {
              addIssue(`nó selecionado ${afterGraph.selectedNodeId ?? 'nenhum'}, esperado ${nodeId}`)
            }
            if (afterGraph.inspectorNodeId !== nodeId) {
              addIssue(`inspetor ${afterGraph.inspectorNodeId ?? 'ausente'}, esperado ${nodeId}`)
            }
            if (Number(afterGraph.inspectorCount ?? 0) !== 1) {
              addIssue(`inspetor duplicado=${Number(afterGraph.inspectorCount ?? 0)} (esperado 1)`)
            }
            if (afterGraph.inspectorHintOpen !== 'true') {
              addIssue('dica do Inspetor deveria indicar aberto após clique no nó')
            }
            if (afterGraph.inspectorHasContent === false) {
              addIssue('inspetor vazio após clique em nó do grafo')
            }
            if (Number(afterGraph.graphNodeCount ?? 0) < 1) {
              addIssue('grafo sem nós após clique')
            }
            if (beforeGraph && beforeGraph.selectedNodeId === nodeId && beforeGraph.inspectorNodeId === nodeId) {
              addIssue('nó já estava selecionado antes do clique')
            }
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'exec-inspector-close': {
        if (!afterGraph) {
          addIssue('estado do grafo ausente após fechar o Inspetor')
        } else {
          if (!beforeGraph || !beforeGraph.inspectorNodeId) {
            addIssue('Inspetor deveria estar aberto antes do clique em fechar')
          }
          if (afterGraph.inspectorNodeId || Number(afterGraph.inspectorCount ?? 0) > 0) {
            addIssue(`inspetor ainda presente (${afterGraph.inspectorNodeId ?? 'contagem ' + Number(afterGraph.inspectorCount ?? 0)}) após fechar`)
          }
          if (afterGraph.selectedNodeId) {
            addIssue(`nó ainda selecionado (${afterGraph.selectedNodeId}) após fechar o Inspetor`)
          }
          if (afterGraph.inspectorHintOpen !== 'false') {
            addIssue('dica do Inspetor deveria indicar fechado após [data-close-exec-inspector]')
          }
          if (Number(afterGraph.graphNodeCount ?? 0) < 1) addIssue('grafo sem nós após fechar o Inspetor')
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'exec-audit-reader': {
        const nodeId = String(expected.nodeId ?? '')
        if (!nodeId) addIssue('nodeId esperado ausente no probe de leitor da Auditoria')
        if (!afterGraph) {
          addIssue('estado do grafo ausente após clicar no leitor da Auditoria')
        } else {
          if (afterGraph.view && afterGraph.view !== 'graph') {
            addIssue(`visão após leitor deveria ser graph, mas foi ${afterGraph.view}`)
          }
          if (afterGraph.selectedNodeId !== nodeId) {
            addIssue(`nó selecionado ${afterGraph.selectedNodeId ?? 'nenhum'}, esperado ${nodeId}`)
          }
          if (afterGraph.inspectorNodeId !== nodeId) {
            addIssue(`inspetor ${afterGraph.inspectorNodeId ?? 'ausente'}, esperado ${nodeId}`)
          }
          if (Number(afterGraph.inspectorCount ?? 0) !== 1) {
            addIssue(`inspetor duplicado=${Number(afterGraph.inspectorCount ?? 0)} (esperado 1)`)
          }
          if (afterGraph.inspectorHintOpen !== 'true') {
            addIssue('dica do Inspetor deveria indicar aberto após clicar no leitor')
          }
          if (afterGraph.inspectorHasContent === false) {
            addIssue('inspetor vazio após clicar no leitor da Auditoria')
          }
          if (Number(afterGraph.graphNodeCount ?? 0) < 1) addIssue('grafo sem nós após clicar no leitor')
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'round-detail': {
        requireNoNavigation()
        requireDropdownUnchanged()
        const trigger = probe?.trigger ?? {}
        const roundRequests = actions.filter((entry) => entry?.method === 'rounds:details')
        if (roundRequests.length === 0) {
          addIssue('RPC lazy rounds:details ausente após clique na barra RN')
        } else {
          for (const request of roundRequests) {
            const payload = request?.payload ?? {}
            const expectedProvider = expected.provider ?? trigger.provider ?? ''
            if (expectedProvider && payload.provider !== expectedProvider) {
              addIssue(`rounds:details provider ${payload.provider ?? '?'}, esperado ${expectedProvider}`)
            }
            if (trigger.provider && payload.provider !== trigger.provider) {
              addIssue(`rounds:details provider ${payload.provider ?? '?'} diverge da barra (${trigger.provider})`)
            }
            const expectedSession = expected.sessionId ?? trigger.sessionId ?? ''
            if (expectedSession && payload.sessionId !== expectedSession) {
              addIssue(`rounds:details sessionId ${payload.sessionId ?? '?'}, esperado ${expectedSession}`)
            }
            const expectedRound = expected.roundIndex ?? trigger.roundIndex
            if (
              expectedRound !== undefined &&
              Number.isFinite(Number(expectedRound)) &&
              Number(payload.roundIndex) !== Number(expectedRound)
            ) {
              addIssue(`rounds:details roundIndex ${payload.roundIndex ?? '?'}, esperado ${expectedRound}`)
            }
          }
        }
        const popover = probe?.after?.roundPopover ?? probe?.roundPopover ?? null
        if (!popover || popover.open !== true) {
          addIssue('popover de tools paralelas da rodada não abriu')
        } else {
          const rows = Array.isArray(popover.rows) ? popover.rows : []
          const minRows = Number(expected.minRows ?? 1)
          if (rows.length < minRows) {
            addIssue(`popover aberto com ${rows.length} tool(s), esperado >= ${minRows}`)
          }
          rows.forEach((row, index) => {
            const position = index + 1
            if (!String(row?.tool ?? '').trim()) addIssue(`tool #${position} sem nome`)
            if (!String(row?.status ?? '').trim()) addIssue(`tool #${position} sem status`)
            if (!String(row?.target ?? '').trim()) addIssue(`tool #${position} sem target`)
            if (!String(row?.duration ?? '').trim()) addIssue(`tool #${position} sem duração`)
          })
          for (const tool of expected.tools ?? []) {
            if (!rows.some((row) => String(row?.tool ?? '') === tool)) {
              addIssue(`tool "${tool}" ausente no popover`)
            }
          }
          for (const status of expected.statuses ?? []) {
            if (!rows.some((row) => String(row?.status ?? '') === status)) {
              addIssue(`status "${status}" ausente no popover`)
            }
          }
          for (const target of expected.targets ?? []) {
            if (!rows.some((row) => String(row?.target ?? '').includes(target))) {
              addIssue(`target "${target}" ausente no popover`)
            }
          }
          for (const duration of expected.durations ?? []) {
            if (!rows.some((row) => String(row?.duration ?? '') === duration)) {
              addIssue(`duração "${duration}" ausente no popover`)
            }
          }
          const overlaps = Array.isArray(popover.overlaps) ? popover.overlaps : []
          if (overlaps.length > 0) {
            addIssue(
              `sobreposição geométrica do popover: ${overlaps
                .map((entry) => entry?.label ?? entry?.selector ?? '?')
                .join(', ')}`
            )
          }
          if (popover.withinViewport === false || popover.withinCard === false) {
            addIssue('popover fora da viewport/card')
          }
          if (popover.horizontalOverflow === true) {
            addIssue('popover com overflow horizontal')
          }
          const consoleErrorCount = Number(
            popover.consoleErrors ?? probe?.consoleErrors ?? 0
          )
          if (consoleErrorCount > 0) {
            addIssue(`console errors durante o clique na barra RN: ${consoleErrorCount}`)
          }
        }
        break
      }
      case 'exec-view-toggle': {
        const expectedView = expected.view === 'list' ? 'list' : 'graph'
        if (!afterGraph) {
          addIssue('estado do grafo ausente após o clique no toggle')
        } else {
          if (beforeGraph && beforeGraph.view === expectedView) {
            addIssue(`visão já estava ${expectedView} antes do clique`)
          }
          if (afterGraph.view !== expectedView) {
            addIssue(`visão após clique ${afterGraph.view ?? 'ausente'}, esperado ${expectedView}`)
          }
          if (
            afterGraph.pressed !== null &&
            afterGraph.pressed !== undefined &&
            afterGraph.pressed !== expectedView
          ) {
            addIssue(`toggle aria-pressed=${afterGraph.pressed}, esperado ${expectedView}`)
          }
          if (expectedView === 'list') {
            if (Number(afterGraph.listRowCount ?? 0) < 1) {
              addIssue('lista clássica sem linhas após alternar para Lista')
            }
            if (afterGraph.inspectorNodeId) addIssue('inspetor deveria sumir na visão Lista')
            if (Number(afterGraph.graphNodeCount ?? 0) > 0) {
              addIssue('grafo deveria sumir na visão Lista')
            }
          } else {
            if (Number(afterGraph.graphNodeCount ?? 0) < 1) {
              addIssue('grafo sem nós após alternar para Grafo')
            }
            if (Number(afterGraph.listRowCount ?? 0) > 0) {
              addIssue('lista deveria sumir na visão Grafo')
            }
            if (Number(afterGraph.legacyTooltipCount ?? 0) > 0) {
              addIssue('.exec-gantt-tooltip legado presente na visão Grafo')
            }
            if (Number(afterGraph.inspectorHintCount ?? 0) !== 1) {
              addIssue('dica [data-exec-inspector-hint="1"] ausente na visão Grafo')
            }
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'copy': {
        if (clipboardActions.length === 0) {
          addIssue('clipboard.writeText ausente')
        } else {
          for (const action of clipboardActions) {
            if ((action.payload?.text ?? '') !== (expected.dispatchId ?? '')) {
              addIssue(
                `clipboard.writeText copiou "${action.payload?.text ?? ''}", esperado "${expected.dispatchId ?? ''}"`
              )
            }
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'focus-pending-toggle': {
        const botId = String(expected.botId ?? '')
        const expanded = expected.expanded === true
        if (!beforeFocus || !afterFocus) {
          addIssue('estado do Modo Foco ausente no probe de linha compacta')
        } else {
          if (!botId) addIssue('botId ausente no probe de linha compacta')
          if (beforeFocus.checked !== true) addIssue('Modo Foco deveria estar ligado antes do clique')
          if (afterFocus.checked !== true) addIssue('Modo Foco deveria permanecer ligado após o clique')
          const beforeCompact = Array.isArray(beforeFocus.compactPendingIds) ? beforeFocus.compactPendingIds : []
          const afterCompact = Array.isArray(afterFocus.compactPendingIds) ? afterFocus.compactPendingIds : []
          const beforeExpanded = Array.isArray(beforeFocus.expandedPendingIds) ? beforeFocus.expandedPendingIds : []
          const afterExpanded = Array.isArray(afterFocus.expandedPendingIds) ? afterFocus.expandedPendingIds : []
          if (expanded) {
            if (!beforeCompact.includes(botId)) addIssue(`linha compacta de ${botId} ausente antes de expandir`)
            if (afterCompact.includes(botId) || !afterExpanded.includes(botId)) {
              addIssue(`card de ${botId} não expandiu para card completo`)
            }
            if (afterCompact.length !== beforeCompact.length - 1) {
              addIssue('contagem de linhas compactas não diminuiu em 1 ao expandir')
            }
          } else {
            if (!beforeExpanded.includes(botId)) addIssue(`card expandido de ${botId} ausente antes de recolher`)
            if (!afterCompact.includes(botId) || afterExpanded.includes(botId)) {
              addIssue(`linha compacta de ${botId} não foi restaurada ao recolher`)
            }
            if (afterCompact.length !== beforeCompact.length + 1) {
              addIssue('contagem de linhas compactas não aumentou em 1 ao recolher')
            }
          }
          const beforeGrid = Array.isArray(beforeFocus.gridIds) ? beforeFocus.gridIds : []
          const afterGrid = Array.isArray(afterFocus.gridIds) ? afterFocus.gridIds : []
          if (!afterGrid.includes(botId)) addIssue(`card de ${botId} sumiu da grade`)
          if (afterGrid.length !== beforeGrid.length) addIssue('quantidade de cards na grade mudou ao alternar densidade')
          if (afterFocus.summary !== beforeFocus.summary) addIssue('resumo do Modo Foco mudou ao alternar densidade')
          if (
            afterFocus.restDrawerPresent !== beforeFocus.restDrawerPresent ||
            afterFocus.restBodyOpen !== beforeFocus.restBodyOpen
          ) {
            addIssue('gaveta de repouso mudou ao alternar densidade da linha compacta')
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'focus-rest-drawer-toggle': {
        const open = expected.open === true
        if (!beforeFocus || !afterFocus) {
          addIssue('estado do Modo Foco ausente no probe da gaveta de repouso')
        } else {
          if (beforeFocus.checked !== true) addIssue('Modo Foco deveria estar ligado antes do clique')
          if (afterFocus.checked !== true) addIssue('Modo Foco deveria permanecer ligado após o clique')
          if (afterFocus.restDrawerPresent !== true) addIssue('gaveta de repouso ausente com Modo Foco ligado')
          const beforeGrid = Array.isArray(beforeFocus.gridIds) ? beforeFocus.gridIds : []
          const afterGrid = Array.isArray(afterFocus.gridIds) ? afterFocus.gridIds : []
          if (afterGrid.length !== beforeGrid.length) addIssue('grade de bots mudou com o clique na gaveta de repouso')
          if (open) {
            if (beforeFocus.restBodyOpen === true) addIssue('gaveta de repouso já estava aberta antes do clique')
            if (afterFocus.restBodyOpen !== true) addIssue('gaveta de repouso não abriu inline')
            if (afterFocus.restToggleExpanded !== true) addIssue('aria-expanded do toggle da gaveta deveria ser true')
            if (!String(afterFocus.restToggleText ?? '').includes('Ocultar')) {
              addIssue('toggle da gaveta aberta sem rótulo Ocultar')
            }
            const restingIds = Array.isArray(expected.restingIds) ? expected.restingIds : []
            const bodyIds = Array.isArray(afterFocus.restBodyIds) ? afterFocus.restBodyIds : []
            if (
              restingIds.length > 0 &&
              JSON.stringify([...bodyIds].sort()) !== JSON.stringify([...restingIds].sort())
            ) {
              addIssue(`bots em repouso na gaveta divergem: ${bodyIds.join(', ') || 'nenhum'}`)
            }
          } else {
            if (beforeFocus.restBodyOpen !== true) addIssue('gaveta de repouso deveria estar aberta antes de recolher')
            if (afterFocus.restBodyOpen !== false) addIssue('gaveta de repouso não recolheu inline')
            if (afterFocus.restToggleExpanded !== false) addIssue('aria-expanded do toggle da gaveta deveria ser false')
            if (!String(afterFocus.restToggleText ?? '').includes('Mostrar')) {
              addIssue('toggle da gaveta recolhida sem rótulo Mostrar')
            }
            if ((afterFocus.restBodyIds ?? []).length !== 0) {
              addIssue('cards em repouso ainda presentes após recolher a gaveta')
            }
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'focus-mode-toggle': {
        const checked = expected.checked === true
        if (!beforeFocus || !afterFocus) {
          addIssue('estado do Modo Foco ausente no probe do switch')
        } else {
          if (beforeFocus.checked === checked) {
            addIssue(`switch já estava aria-checked=${checked} antes do clique`)
          }
          if (afterFocus.checked !== checked) {
            addIssue(`switch deveria ficar aria-checked=${checked} após o clique`)
          }
          if (Number(afterFocus.hiddenLegacyCount ?? 0) > 0) {
            addIssue('contrato legado .focus-hidden/contador reapareceu')
          }
          const summary = String(afterFocus.summary ?? '')
          for (const needle of expected.summaryIncludes ?? []) {
            if (!summary.includes(needle)) addIssue(`resumo do Modo Foco sem "${needle}" (${summary})`)
          }
          for (const needle of expected.summaryNotIncludes ?? []) {
            if (summary.includes(needle)) addIssue(`resumo do Modo Foco não deveria conter "${needle}" (${summary})`)
          }
          const afterGrid = Array.isArray(afterFocus.gridIds) ? afterFocus.gridIds : []
          const afterCompact = Array.isArray(afterFocus.compactPendingIds) ? afterFocus.compactPendingIds : []
          const afterExpanded = Array.isArray(afterFocus.expandedPendingIds) ? afterFocus.expandedPendingIds : []
          if (checked) {
            const runningIds = Array.isArray(expected.runningIds) ? expected.runningIds : []
            const pendingIds = Array.isArray(expected.pendingIds) ? expected.pendingIds : []
            const expectedGrid = [...runningIds, ...pendingIds].sort()
            if (JSON.stringify([...afterGrid].sort()) !== JSON.stringify(expectedGrid)) {
              addIssue(`grade após religar Modo Foco divergente: ${afterGrid.join(', ') || 'vazia'}`)
            }
            if (JSON.stringify([...afterCompact].sort()) !== JSON.stringify([...pendingIds].sort())) {
              addIssue('pendências deveriam voltar como linhas compactas ao religar')
            }
            if (afterExpanded.length > 0) addIssue('pendências expandidas residuais ao religar')
            if (afterFocus.restDrawerPresent !== true) addIssue('gaveta de repouso ausente com Modo Foco religado')
            if (afterFocus.restBodyOpen !== false) addIssue('gaveta de repouso deveria iniciar fechada ao religar')
            if (afterFocus.restToggleExpanded !== false) addIssue('toggle da gaveta deveria iniciar recolhido ao religar')
            if (Number(afterFocus.homeExpandedCount ?? 0) > 0) addIssue('Home expandida residual com Modo Foco religado')
          } else {
            const totalBots = Number(expected.totalBots ?? 0)
            if (afterGrid.length !== totalBots) {
              addIssue(`grade completa deveria ter ${totalBots} bots, tem ${afterGrid.length}`)
            }
            if (afterFocus.restDrawerPresent !== false) addIssue('gaveta de repouso presente com Modo Foco desligado')
            if (afterCompact.length > 0 || afterExpanded.length > 0) {
              addIssue('linhas do Modo Foco residuais com switch desligado')
            }
            if (Number(afterFocus.homeExpandedCount ?? 0) > 0) {
              addIssue('Home deveria permanecer recolhida com Modo Foco desligado')
            }
            if (totalBots > 0 && Number(afterFocus.homeIdleCollapsedCount ?? 0) !== totalBots) {
              addIssue(
                `Home (ociosa) recolhida em ${Number(afterFocus.homeIdleCollapsedCount ?? 0)}/${totalBots} bots`
              )
            }
          }
        }
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      case 'static': {
        requireNoNavigation()
        requireDropdownUnchanged()
        break
      }
      default:
        addIssue(`kind de probe desconhecido: ${kind}`)
    }

    for (const message of probeIssues) issues.push({ probeId: id, message })
    results.push({
      id,
      kind,
      selector: probe?.selector ?? '',
      ok: probeIssues.length === 0,
      issues: probeIssues,
      actions: actions.map((action) => action?.method ?? '')
    })
  }

  if (probes.length === 0) {
    issues.push({ probeId: '', message: 'nenhum clique real executado neste cenário' })
  }
  return { ok: probes.length > 0 && issues.length === 0, issues, warnings, results }
}
