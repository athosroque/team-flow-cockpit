import { countOccurrences, hasClassToken, isLavenderColor, notesEquivalent } from './shared.mjs'

export function evaluateAntiDuplication(input = {}) {
  const cards = Array.isArray(input.cards) ? input.cards : []
  const dropdowns = Array.isArray(input.dropdowns) ? input.dropdowns : []
  const issues = []
  const ruleResults = []

  const cleanHomeIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const text = card?.text ?? ''
    const textCount = countOccurrences(text, 'Home limpa') + countOccurrences(text, 'Clean Home')
    const classCount = Number(card?.cleanHomeClassCount ?? 0)
    const tooltipCount = Number(card?.cleanHomeTooltipCount ?? 0)
    const legacyHintCount = Number(card?.legacyClearHintCount ?? 0)
    const count = textCount + classCount + tooltipCount + legacyHintCount
    if (count > 0) {
      cleanHomeIssues.push({ botId, count })
      issues.push({
        rule: 'clean-home-absent',
        message: `card ${botId}: marcador legado de Home limpa/pós-/clear aparece ${count}×`,
        botId,
        count
      })
    }
  }
  ruleResults.push({
    id: 'clean-home-absent',
    ok: cleanHomeIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const idleChannelIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const idleTone = card?.activityTone === 'idle'
    const hasDelegationPill = card?.hasDelegationPill === true
    const workerLines = Number(card?.workerLines ?? 0)
    const delegationSlots = Number(card?.delegationSlots ?? 0)
    const invalidWorkerLines = idleTone && workerLines > 0
    const invalidDelegation = idleTone && !hasDelegationPill && delegationSlots > 0
    if (invalidWorkerLines || invalidDelegation) {
      idleChannelIssues.push({ botId })
      issues.push({
        rule: 'idle-card-no-live-channels',
        message: `card ocioso ${botId}: worker-lines=${workerLines}, delegation-slots=${delegationSlots} (esperado 0)`,
        botId,
        workerLines,
        delegationSlots
      })
    }
  }
  ruleResults.push({
    id: 'idle-card-no-live-channels',
    ok: idleChannelIssues.length === 0,
    detail: `${cards.filter((card) => card?.activityTone === 'idle').length} card(s) ocioso(s) verificado(s)`
  })

  const duplicateIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const active = Array.from(new Set((card?.activeChatIds ?? []).filter(Boolean)))
    const secondary = Array.from(new Set((card?.secondaryChatIds ?? []).filter(Boolean)))
    const overlap = active.filter((chatId) => secondary.includes(chatId))
    if (overlap.length > 0) {
      duplicateIssues.push({ botId, chatIds: overlap })
      issues.push({
        rule: 'parallel-chat-not-duplicated',
        message: `card ${botId}: chat paralelo duplicado em .threads e .bot-secondary-chat-row (${overlap.join(', ')})`,
        botId,
        chatIds: overlap
      })
    }
  }
  ruleResults.push({
    id: 'parallel-chat-not-duplicated',
    ok: duplicateIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const workerDuplicateIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const threadIds = new Set(
      (Array.isArray(card?.workerThreadDispatchIds) ? card.workerThreadDispatchIds : [])
        .map((id) => String(id).trim().toLowerCase())
        .filter(Boolean)
    )
    const subLineIds = new Set(
      (Array.isArray(card?.workerSubLineDispatchIds) ? card.workerSubLineDispatchIds : [])
        .map((id) => String(id).trim().toLowerCase())
        .filter(Boolean)
    )
    const overlap = Array.from(threadIds).filter((id) => subLineIds.has(id))
    if (overlap.length > 0) {
      workerDuplicateIssues.push({ botId, dispatchIds: overlap })
      issues.push({
        rule: 'worker-not-duplicated',
        message: `card ${botId}: worker ativo duplicado em .thread e .bot-worker-sub-line (${overlap.join(', ')})`,
        botId,
        dispatchIds: overlap
      })
    }
  }
  ruleResults.push({
    id: 'worker-not-duplicated',
    ok: workerDuplicateIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const taskToggleDuplicateIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const duplicates = Array.isArray(card?.taskToggleDuplicates) ? card.taskToggleDuplicates : []
    if (duplicates.length > 0) {
      taskToggleDuplicateIssues.push({ botId, threadKeys: duplicates })
      issues.push({
        rule: 'task-toggle-not-duplicated',
        message: `card ${botId}: toggle de tarefas L3 duplicado com .task-checklist-card.is-collapsed em ${duplicates.join(', ')}`,
        botId,
        threadKeys: duplicates
      })
    }
  }
  ruleResults.push({
    id: 'task-toggle-not-duplicated',
    ok: taskToggleDuplicateIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const parentTasksDuplicateIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const duplicates = Array.isArray(card?.parentTasksDuplicates) ? card.parentTasksDuplicates : []
    if (duplicates.length > 0) {
      parentTasksDuplicateIssues.push({ botId, nodes: duplicates })
      issues.push({
        rule: 'parent-tasks-not-duplicated',
        message: `card ${botId}: Tarefas do chat-pai duplicadas abaixo dos workers ou fora da barra-pai em ${duplicates.join(', ')}`,
        botId,
        nodes: duplicates
      })
    }
  }
  ruleResults.push({
    id: 'parent-tasks-not-duplicated',
    ok: parentTasksDuplicateIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const threadToneIssues = []
  const discreteChatTime = /(?:^|\s)·\s*(?:agora|now|há\s+\d+[smhd]|\d+[smhd]\s+ago|sem atividade|no activity)\b/i
  for (const card of cards) {
    const botId = card?.botId ?? ''
    for (const session of Array.isArray(card?.sessionThreads) ? card.sessionThreads : []) {
      const threadClass = String(session?.threadClass ?? '')
      const stateClass = String(session?.stateClass ?? '')
      const stateText = String(session?.stateText ?? '')
      const active =
        hasClassToken(threadClass, 'is-chat-active') ||
        hasClassToken(threadClass, 'st-chat-active') ||
        hasClassToken(stateClass, 'st-chat-active') ||
        hasClassToken(stateClass, 'st-work') ||
        hasClassToken(stateClass, 'is-chat-active') ||
        /●\s*(?:ativo|active|Executando|Working)\b/i.test(stateText) ||
        discreteChatTime.test(stateText)
      if (!active) continue
      const problems = []
      if (!hasClassToken(threadClass, 'is-chat-active')) problems.push('thread sem is-chat-active')
      if (!hasClassToken(threadClass, 'st-chat-active') && !hasClassToken(stateClass, 'st-chat-active')) {
        problems.push('sem st-chat-active')
      }
      if (hasClassToken(threadClass, 'st-work') || hasClassToken(stateClass, 'st-work')) {
        problems.push('usa st-work verde')
      }
      if (!discreteChatTime.test(stateText)) problems.push('sem tempo discreto · agora/· agora/· há Nm')
      if (/○/.test(stateText)) problems.push('○ solto no tempo do chat')
      if (/Executando|Working/.test(stateText)) problems.push('rótulo legado Executando/Working')
      if (problems.length > 0) {
        threadToneIssues.push({ botId, threadKey: session?.threadKey ?? '', problems })
        issues.push({
          rule: 'active-chat-thread-tone',
          message: `card ${botId}: chat filho ativo (${session?.threadKey ?? '?'}) com tom incorreto: ${problems.join('; ')}`,
          botId,
          problems
        })
      }
    }
    for (const workerThread of Array.isArray(card?.workerThreads) ? card.workerThreads : []) {
      const threadClass = String(workerThread?.threadClass ?? '')
      const stateClass = String(workerThread?.stateClass ?? '')
      const stateText = String(workerThread?.stateText ?? '')
      const tagText = String(workerThread?.tagText ?? '')
      const active =
        hasClassToken(threadClass, 'is-worker-active') ||
        hasClassToken(threadClass, 'st-worker-active') ||
        hasClassToken(stateClass, 'st-worker-active') ||
        hasClassToken(stateClass, 'st-work') ||
        /●\s*(?:rodando|running|Executando|Working)\b/i.test(stateText)
      if (!active) continue
      const problems = []
      if (!hasClassToken(threadClass, 'is-worker-active')) problems.push('thread sem is-worker-active')
      if (!hasClassToken(threadClass, 'st-worker-active') && !hasClassToken(stateClass, 'st-worker-active')) {
        problems.push('sem st-worker-active')
      }
      if (hasClassToken(threadClass, 'st-work') || hasClassToken(stateClass, 'st-work')) {
        problems.push('usa st-work verde')
      }
      if (!/●\s*(?:rodando|running)\b/i.test(stateText)) problems.push('sem rótulo ● rodando/● running')
      if (/Executando|Working/.test(stateText)) problems.push('rótulo legado Executando/Working')
      if (!/⚡\s*WORKER/.test(tagText)) problems.push('sem tag ⚡ WORKER')
      if (problems.length > 0) {
        threadToneIssues.push({ botId, dispatchId: workerThread?.dispatchId ?? '', problems })
        issues.push({
          rule: 'active-worker-thread-tone',
          message: `card ${botId}: worker ativo (${workerThread?.dispatchId ?? '?'}) com tom incorreto: ${problems.join('; ')}`,
          botId,
          problems
        })
      }
    }
  }
  ruleResults.push({
    id: 'active-thread-tone',
    ok: threadToneIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const headerScopeIssues = []
  for (const card of cards) {
    const botId = card?.botId ?? ''
    const tone = String(card?.activityTone ?? '')
    const activityPillCount = Number(card?.activityPillCount ?? 0)
    const scopePillCount = Number(card?.scopePillCount ?? 0)
    const activityHeadText = String(card?.activityHeadText ?? '')
    const text = String(card?.text ?? '')
    const problems = []
    if (activityPillCount > 0) {
      if (scopePillCount > 0) problems.push('botScopePill duplicado ao lado das pílulas de atividade')
      if (/ativo agora|active now/i.test(activityHeadText)) {
        problems.push('ativo agora/active now redundante no cabeçalho ativo')
      }
      const workerLabelCount =
        countOccurrences(text, '1 worker ativo') + countOccurrences(text, '1 active worker')
      if (workerLabelCount > 1) problems.push(`pílula de worker ativo repetida ${workerLabelCount}×`)
      const chatLabelCount =
        countOccurrences(text, '1 chat paralelo') + countOccurrences(text, '1 parallel chat')
      if (chatLabelCount > 1) problems.push(`pílula de chat paralelo repetida ${chatLabelCount}×`)
    }
    if (tone === 'idle') {
      if (scopePillCount > 0) problems.push('botScopePill em card ocioso')
      const contradictoryTerms = [
        'worker ativo',
        'workers ativos',
        'active worker',
        'active workers',
        'chat paralelo',
        'chats paralelos',
        'parallel chat',
        'parallel chats'
      ]
      const contradiction = contradictoryTerms.find((term) => countOccurrences(text, term) > 0)
      if (contradiction) {
        problems.push(`card ocioso contradiz Home inativa com "${contradiction}"`)
      }
    }
    if (problems.length > 0) {
      headerScopeIssues.push({ botId, problems })
      issues.push({
        rule: 'header-scope-not-duplicated',
        message: `card ${botId}: ${problems.join('; ')}`,
        botId,
        problems
      })
    }
  }
  ruleResults.push({
    id: 'header-scope-not-duplicated',
    ok: headerScopeIssues.length === 0,
    detail: `${cards.length} card(s) verificado(s)`
  })

  const noteIssues = []
  const openDropdowns = dropdowns.filter((dropdown) => dropdown && dropdown.open !== false)
  for (const dropdown of openDropdowns) {
    const dispatchId = dropdown.dispatchId ?? ''
    const { messageText, progressText } = dropdown
    const hasMessage = typeof messageText === 'string' && messageText.trim().length > 0
    const hasProgress = typeof progressText === 'string' && progressText.trim().length > 0
    if (hasMessage && hasProgress && notesEquivalent(messageText, progressText)) {
      noteIssues.push({ dispatchId })
      issues.push({
        rule: 'worker-notes-deduplicated',
        message: `dropdown ${dispatchId}: Última mensagem e Progresso com texto equivalente/contido`,
        dispatchId
      })
    }
  }
  ruleResults.push({
    id: 'worker-notes-deduplicated',
    ok: noteIssues.length === 0,
    detail: `${openDropdowns.length} dropdown(s) aberto(s) verificado(s)`
  })

  const drawers = Array.isArray(input.drawer)
    ? input.drawer
    : input.drawer && typeof input.drawer === 'object'
      ? [input.drawer]
      : []
  const drawerDoneIssues = []
  const drawerTelemetryIssues = []
  for (const drawer of drawers) {
    if (!drawer || drawer.open !== true) continue
    const doneText = String(drawer.doneText ?? '')
    const previewCount = Number(drawer.previewCount ?? 0)
    if (drawer.doneExpanded === true && previewCount > 0) {
      drawerDoneIssues.push({ problems: ['preview truncado visível com Pronto quando expandido'] })
    }
    if (drawer.doneExpanded === true && /Próximo passo|Next step/i.test(doneText)) {
      drawerDoneIssues.push({ problems: ['Próximo passo dentro de Pronto quando'] })
    }
    if (drawer.nextBannerPresent === true && drawer.nextBannerInsideDone === true) {
      drawerDoneIssues.push({ problems: ['banner Próximo passo dentro de Pronto quando'] })
    }
    if (drawer.runningStatus === true && Number(drawer.liveTelemetryCount ?? 0) > 0) {
      const partialCount = Number(drawer.partialTelemetryCount ?? 0)
      const hasPartialPill = drawer.metaHasPartialUsage === true
      if (partialCount > 0 || hasPartialPill) {
        drawerTelemetryIssues.push({
          problems: ['alerta âmbar parcial em item em andamento com telemetria ao vivo']
        })
      }
    }
  }
  for (const entry of drawerDoneIssues) {
    issues.push({
      rule: 'drawer-done-no-duplicate',
      message: `Pronto quando: ${entry.problems.join('; ')}`
    })
  }
  ruleResults.push({
    id: 'drawer-done-no-duplicate',
    ok: drawerDoneIssues.length === 0,
    detail: `${drawers.filter((drawer) => drawer?.open === true).length} Drawer(s) verificado(s)`
  })
  for (const entry of drawerTelemetryIssues) {
    issues.push({
      rule: 'drawer-running-no-false-partial',
      message: `Drawer em andamento: ${entry.problems.join('; ')}`
    })
  }
  ruleResults.push({
    id: 'drawer-running-no-false-partial',
    ok: drawerTelemetryIssues.length === 0,
    detail: `${drawers.filter((drawer) => drawer?.open === true).length} Drawer(s) verificado(s)`
  })

  const tokenEntries = drawers.flatMap((drawer) =>
    Array.isArray(drawer?.inspectorTokens) ? drawer.inspectorTokens : []
  )
  const tokenSpacingIssues = []
  const gluedTokenPattern = /[\d.,kKmM][↻↓↑]|[↻↓↑][\d.,]/u
  for (const entry of tokenEntries) {
    const segments = Array.isArray(entry?.segments) ? entry.segments.map((segment) => String(segment ?? '')) : []
    const text = String(entry?.text ?? segments.join(' '))
    const problems = []
    if (gluedTokenPattern.test(text)) problems.push(`tokens colados: "${text}"`)
    for (const segment of segments) {
      if (/[↻↓↑]/.test(segment) && !/^[↻↓↑]\s+\S/.test(segment)) {
        problems.push(`segmento sem espaço após seta: "${segment}"`)
      }
    }
    if (problems.length > 0) tokenSpacingIssues.push({ text, problems })
  }
  for (const entry of tokenSpacingIssues) {
    issues.push({
      rule: 'inspector-token-spacing',
      message: `Inspetor: ${entry.problems.join('; ')}`
    })
  }
  ruleResults.push({
    id: 'inspector-token-spacing',
    ok: tokenSpacingIssues.length === 0,
    detail: `${tokenEntries.length} bloco(s) de tokens no Inspetor verificado(s)`
  })

  const baseDeltaEntries = Array.isArray(input.baseDelta) ? input.baseDelta : []
  const baseDeltaIssues = []
  for (const entry of baseDeltaEntries) {
    const color = String(entry?.backgroundColor ?? '')
    if (isLavenderColor(color)) {
      baseDeltaIssues.push({ selector: entry?.selector ?? '', color })
    }
  }
  for (const entry of baseDeltaIssues) {
    issues.push({
      rule: 'base-delta-no-lavender',
      message: `Base + Δ com preenchimento roxo lavanda em ${entry.selector || 'barra'} (${entry.color})`
    })
  }
  ruleResults.push({
    id: 'base-delta-no-lavender',
    ok: baseDeltaIssues.length === 0,
    detail: `${baseDeltaEntries.length} elemento(s) Base + Δ verificado(s)`
  })

  const graphEdges = drawers.flatMap((drawer) =>
    Array.isArray(drawer?.graphEdges) ? drawer.graphEdges : []
  )
  const graphValidatorNodes = drawers.flatMap((drawer) =>
    Array.isArray(drawer?.graphNodes)
      ? drawer.graphNodes.filter((node) => node?.kind === 'validator')
      : []
  )
  const graphChainIssues = []
  const validationEdges = graphEdges.filter((edge) => edge?.kind === 'validation')
  if (graphValidatorNodes.length > 0 && validationEdges.length === 0) {
    graphChainIssues.push('nós Validador sem arestas de validação')
  }
  for (const node of graphValidatorNodes) {
    const nodeId = String(node?.id ?? '')
    if (nodeId && !graphEdges.some((edge) => String(edge?.id ?? '').includes(nodeId))) {
      graphChainIssues.push(`Validador ${nodeId} fora da cadeia real do Grafo`)
    }
  }
  for (const problem of graphChainIssues) {
    issues.push({ rule: 'exec-graph-real-chain', message: `Grafo: ${problem}` })
  }
  ruleResults.push({
    id: 'exec-graph-real-chain',
    ok: graphChainIssues.length === 0,
    detail: `${graphValidatorNodes.length} Validador(es) e ${graphEdges.length} aresta(s) verificadas`
  })

  return { ok: issues.length === 0, issues, results: ruleResults }
}
