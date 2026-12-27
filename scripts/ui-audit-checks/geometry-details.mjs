import {
  GANTT_INSPECTOR_GEOMETRY_VIEWPORTS,
  GANTT_NARROW_BAR_PCT,
  INSIGHTS_TIME_SUM_TOLERANCE_PCT,
  PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT,
  findSiblingCollisions
} from './shared.mjs'

export function evaluateGanttGeometryBlock(input, issues, results) {
  if (!Array.isArray(input.ganttBlocks)) return
  const ganttBlocks = input.ganttBlocks
  const inspectorStates = Array.isArray(input.inspectorStates) ? input.inspectorStates : []
  const legacyIssues = []
  const hintIssues = []
  const boundsIssues = []
  const titleIssues = []
  const barIssues = []
  const labelIssues = []
  const ganttBox = (rect) => {
    const r = rect ?? {}
    const left = Number(r.left ?? 0)
    const top = Number(r.top ?? 0)
    const right = Number(r.right ?? left + Number(r.width ?? 0))
    const bottom = Number(r.bottom ?? top + Number(r.height ?? 0))
    return { left, top, right, bottom }
  }
  const isValidBox = (box) =>
    [box.left, box.top, box.right, box.bottom].every(Number.isFinite) &&
    box.right - box.left > 0 &&
    box.bottom - box.top > 0
  const boxesOverlap = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
  const containsBox = (outer, inner, tolerance = 1) =>
    inner.left >= outer.left - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.top >= outer.top - tolerance &&
    inner.bottom <= outer.bottom + tolerance

  for (const block of ganttBlocks) {
    const viewport = String(block?.viewport ?? '')
    const theme = String(block?.theme ?? '')
    const tag = `[${viewport}${theme ? `/${theme}` : ''}]`
    const legacyCount =
      Number(block?.tooltipCount ?? 0) +
      Number(block?.templateCount ?? 0) +
      (block?.tooltip ? 1 : 0)
    if (legacyCount > 0) {
      legacyIssues.push(block)
      issues.push({
        rule: 'gantt-no-legacy-tooltip',
        message: `${tag} .exec-gantt-tooltip legado presente (tooltip=${Number(block?.tooltipCount ?? 0)}, templates=${Number(block?.templateCount ?? 0)}); o Inspetor é o único card sob demanda`
      })
    }

    for (const titled of Array.isArray(block?.nativeTitles) ? block.nativeTitles : []) {
      titleIssues.push(titled)
      issues.push({
        rule: 'gantt-no-native-title',
        message: `${tag} title nativo no Gantt em ${titled?.selector || '?'}: "${titled?.title || ''}"`
      })
    }

    for (const bar of Array.isArray(block?.bars) ? block.bars : []) {
      const widthPct = Number(bar?.widthPct)
      const barText = String(bar?.text ?? '')
      const problems = []
      if (Number.isFinite(widthPct) && widthPct < GANTT_NARROW_BAR_PCT) {
        if (bar?.hasTextEl === true || barText.trim().length > 0) {
          problems.push(
            `barra estreita ${widthPct.toFixed(1)}% < ${GANTT_NARROW_BAR_PCT}% com texto "${barText}"`
          )
        }
      }
      if (/\d+\.\./.test(barText)) problems.push(`texto truncado "${barText}"`)
      if (bar?.overflow === true) problems.push('texto da barra com overflow')
      if (problems.length > 0) {
        barIssues.push(bar)
        issues.push({
          rule: 'gantt-bars-no-truncated-text',
          message: `${tag} barra do Gantt ${bar?.nodeId || '?'}: ${problems.join('; ')}`
        })
      }
    }

    for (const label of Array.isArray(block?.labels) ? block.labels : []) {
      const labelText = String(label?.text ?? '').trim()
      const problems = []
      if (!labelText) problems.push('rótulo vazio')
      if (label?.truncatedAscii === true || /\d+\.\./.test(labelText)) {
        problems.push(`rótulo truncado "${labelText}"`)
      }
      if (problems.length > 0) {
        labelIssues.push(label)
        issues.push({
          rule: 'gantt-labels-short',
          message: `${tag} rótulo do Gantt ${label?.nodeId || '?'}: ${problems.join('; ')}`
        })
      }
    }
  }

  for (const state of inspectorStates) {
    const viewport = String(state?.viewport ?? '')
    const theme = String(state?.theme ?? '')
    const tag = `[${viewport}${theme ? `/${theme}` : ''}]`
    const hintCount = Number(state?.hintCount ?? 0)
    const hintOpen = String(state?.hintOpen ?? '')
    const inspectorCount = Number(state?.inspectorCount ?? 0)
    const inspector = state?.inspector ?? null
    const problems = []
    if (hintCount !== 1) problems.push(`dica data-exec-inspector-hint presente=${hintCount} (esperado 1)`)
    if (!String(state?.hintText ?? '').trim()) problems.push('dica do Inspetor vazia')
    if (inspectorCount === 0) {
      if (hintOpen !== 'false') {
        problems.push(`data-inspector-open=${hintOpen || 'ausente'} com Inspetor fechado (esperado false)`)
      }
    } else if (inspectorCount === 1) {
      if (hintOpen !== 'true') {
        problems.push(`data-inspector-open=${hintOpen || 'ausente'} com Inspetor aberto (esperado true)`)
      }
      if (!inspector) problems.push('Inspetor aberto sem geometria coletada')
    } else {
      problems.push(`Inspetor duplicado=${inspectorCount} (esperado 0 ou 1)`)
    }
    if (inspector?.hasInlineHandler === true) problems.push('handler inline on* no Inspetor')
    if (problems.length > 0) {
      hintIssues.push(state)
      issues.push({
        rule: 'gantt-inspector-hint',
        message: `${tag} Inspetor sob demanda: ${problems.join('; ')}`
      })
    }

    if (!inspector) continue
    const boundsProblems = []
    const box = ganttBox(inspector.rect)
    if (!isValidBox(box)) {
      boundsProblems.push('rect do Inspetor inválido')
    } else {
      const dagBox = ganttBox(state?.dagRect)
      const drawerBox = ganttBox(state?.drawerRect)
      if (isValidBox(dagBox) && !containsBox(dagBox, box)) {
        boundsProblems.push(
          `Inspetor fora do .exec-dag (${box.left.toFixed(1)}..${box.right.toFixed(1)} vs ${dagBox.left.toFixed(1)}..${dagBox.right.toFixed(1)})`
        )
      }
      if (
        isValidBox(drawerBox) &&
        (box.left < drawerBox.left - 1 || box.right > drawerBox.right + 1)
      ) {
        boundsProblems.push(
          `Inspetor fora dos limites horizontais do Drawer (${box.left.toFixed(1)}..${box.right.toFixed(1)} vs ${drawerBox.left.toFixed(1)}..${drawerBox.right.toFixed(1)})`
        )
      }
      const viewportWidth = Number(state?.viewportWidth ?? 0)
      if (
        Number.isFinite(viewportWidth) &&
        viewportWidth > 0 &&
        (box.left < -1 || box.right > viewportWidth + 1)
      ) {
        boundsProblems.push(`Inspetor fora da viewport ${viewportWidth}px`)
      }
      for (const occupied of Array.isArray(inspector.occupiedRects) ? inspector.occupiedRects : []) {
        if (boxesOverlap(box, ganttBox(occupied?.rect))) {
          boundsProblems.push(`colisão com ${occupied?.label || 'irmão'}`)
        }
      }
    }
    if (Number(inspector.scrollWidth ?? 0) > Number(inspector.clientWidth ?? 0) + 2) {
      boundsProblems.push(
        `overflow horizontal scrollWidth=${inspector.scrollWidth} > clientWidth=${inspector.clientWidth}+2`
      )
    }
    if (inspector.bodyOverflow === true) {
      boundsProblems.push('overflow horizontal no corpo do Inspetor')
    }
    const lines = Array.isArray(inspector.lines) ? inspector.lines : []
    for (let index = 0; index < lines.length; index += 1) {
      const lineBox = ganttBox(lines[index]?.rect)
      if (!isValidBox(lineBox)) {
        boundsProblems.push(`linha #${index + 1} sem rect válido`)
      } else if (isValidBox(box) && !containsBox(box, lineBox)) {
        boundsProblems.push(`linha #${index + 1} fora do Inspetor`)
      }
      for (let other = index + 1; other < lines.length; other += 1) {
        if (boxesOverlap(lineBox, ganttBox(lines[other]?.rect))) {
          boundsProblems.push(`colisão entre linhas #${index + 1} e #${other + 1}`)
        }
      }
    }
    if (boundsProblems.length > 0) {
      boundsIssues.push(state)
      issues.push({
        rule: 'gantt-inspector-bounds',
        message: `${tag} Inspetor sob demanda geometria: ${boundsProblems.join('; ')}`
      })
    }
  }

  const inspectorViewports = [
    ...new Set(
      inspectorStates
        .map((state) => String(state?.viewport ?? ''))
        .filter(Boolean)
    )
  ]
  const inspectorThemes = [
    ...new Set(inspectorStates.map((state) => String(state?.theme ?? '')).filter(Boolean))
  ]
  const hasOpenInspector = inspectorStates.some((state) => Number(state?.inspectorCount ?? 0) === 1)
  const hasClosedInspector = inspectorStates.some(
    (state) => Number(state?.hintCount ?? 0) >= 1 && Number(state?.inspectorCount ?? 0) === 0
  )
  const missingViewports =
    inspectorStates.length > 0
      ? GANTT_INSPECTOR_GEOMETRY_VIEWPORTS.filter((viewport) => !inspectorViewports.includes(viewport))
      : []
  const coverageProblems = []
  if (missingViewports.length > 0) coverageProblems.push(`viewports ausentes: ${missingViewports.join(', ')}`)
  if (inspectorStates.length > 0 && !hasOpenInspector) coverageProblems.push('nenhum Inspetor aberto coletado')
  if (inspectorStates.length > 0 && !hasClosedInspector) {
    coverageProblems.push('nenhum estado fechado por padrão coletado')
  }
  if (coverageProblems.length > 0) {
    issues.push({
      rule: 'gantt-inspector-viewport-coverage',
      message: `cobertura do Inspetor sob demanda: ${coverageProblems.join('; ')} (coletado: ${inspectorViewports.join(', ') || 'nenhum'})`
    })
  }

  results.push({
    id: 'gantt-no-legacy-tooltip',
    ok: legacyIssues.length === 0,
    detail: `${ganttBlocks.length} bloco(s) Gantt sem .exec-gantt-tooltip legado`
  })
  results.push({
    id: 'gantt-inspector-hint',
    ok: hintIssues.length === 0,
    detail: `${inspectorStates.length} estado(s) do Inspetor sob demanda verificado(s)`
  })
  results.push({
    id: 'gantt-inspector-bounds',
    ok: boundsIssues.length === 0,
    detail: `${inspectorStates.filter((state) => state?.inspector).length} Inspetor(es) aberto(s) sem overflow/colisão`
  })
  results.push({
    id: 'gantt-no-native-title',
    ok: titleIssues.length === 0,
    detail: `${titleIssues.length} title(s) nativo(s) no Gantt`
  })
  results.push({
    id: 'gantt-bars-no-truncated-text',
    ok: barIssues.length === 0,
    detail: `${ganttBlocks.reduce(
      (sum, block) => sum + (Array.isArray(block?.bars) ? block.bars.length : 0),
      0
    )} barra(s) do Gantt verificada(s)`
  })
  results.push({
    id: 'gantt-labels-short',
    ok: labelIssues.length === 0,
    detail: `${ganttBlocks.reduce(
      (sum, block) => sum + (Array.isArray(block?.labels) ? block.labels.length : 0),
      0
    )} rótulo(s) do Gantt verificado(s)`
  })
  results.push({
    id: 'gantt-inspector-viewport-coverage',
    ok: coverageProblems.length === 0,
    detail:
      inspectorStates.length > 0
        ? `viewports=${inspectorViewports.join(', ') || 'nenhum'} temas=${inspectorThemes.join(', ') || 'nenhum'} abertos=${inspectorStates.filter((state) => state?.inspector).length} fechados=${inspectorStates.filter((state) => Number(state?.inspectorCount ?? 0) === 0).length}`
        : 'sem Inspetor'
  })
}

export function evaluateDrawerGridGeometryBlock(input, issues, results) {
  const drawerGrids = Array.isArray(input.drawerGrids) ? input.drawerGrids : []
  const drawerGridIssues = []
  let sawTwoByTwo = false
  const gridBox = (rect) => {
    const r = rect ?? {}
    const left = Number(r.left ?? 0)
    const top = Number(r.top ?? 0)
    const right = Number(r.right ?? left + Number(r.width ?? 0))
    const bottom = Number(r.bottom ?? top + Number(r.height ?? 0))
    return { left, top, right, bottom }
  }
  const gridOverlap = (a, b) => {
    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    return overlapX > 0.5 && overlapY > 0.5
  }
  for (const entry of drawerGrids) {
    const viewport = String(entry?.viewport ?? '')
    const cards = (Array.isArray(entry?.cards) ? entry.cards : []).map((card) => ({
      label: String(card?.label ?? ''),
      box: gridBox(card?.rect)
    }))
    const container = gridBox(entry?.containerRect)
    const problems = []
    if (cards.length !== 4) problems.push(`cards=${cards.length} (esperado 4)`)
    const clientWidth = Number(entry?.clientWidth ?? 0)
    const scrollWidth = Number(entry?.scrollWidth ?? 0)
    if (!Number.isFinite(clientWidth) || !Number.isFinite(scrollWidth) || scrollWidth > clientWidth + 2) {
      problems.push(`overflow horizontal scrollWidth ${scrollWidth} > clientWidth ${clientWidth} + 2`)
    }
    for (const card of cards) {
      if (
        card.box.left < container.left - 1 ||
        card.box.right > container.right + 1 ||
        card.box.top < container.top - 1 ||
        card.box.bottom > container.bottom + 1
      ) {
        problems.push(`card fora da grade: ${card.label}`)
      }
    }
    for (let i = 0; i < cards.length; i += 1) {
      for (let j = i + 1; j < cards.length; j += 1) {
        if (gridOverlap(cards[i].box, cards[j].box)) {
          problems.push(`colisão entre ${cards[i].label || i} e ${cards[j].label || j}`)
        }
      }
    }
    const columns = Number(entry?.columns ?? 0)
    const lefts = new Set(cards.map((card) => Math.round(card.box.left)))
    const tops = new Set(cards.map((card) => Math.round(card.box.top)))
    if (columns === 2) {
      if (lefts.size !== 2 || tops.size !== 2) {
        problems.push(`grade 2×2 esperada, obtido ${lefts.size} coluna(s) × ${tops.size} linha(s)`)
      } else {
        sawTwoByTwo = true
      }
    } else if (columns === 1 && tops.size !== cards.length) {
      problems.push(`grade 1 coluna com ${tops.size} linha(s) para ${cards.length} cards`)
    }
    if (problems.length > 0) {
      drawerGridIssues.push({ viewport, problems })
      issues.push({
        rule: 'drawer-grid-2x2',
        message: `[${viewport}] grade do Drawer: ${problems.join('; ')}`
      })
    }
  }
  if (drawerGrids.length > 0 && !sawTwoByTwo && !drawerGrids.some((entry) => Number(entry?.columns ?? 0) === 2)) {
    drawerGridIssues.push({ viewport: 'all', problems: ['nenhum viewport em grade 2×2'] })
    issues.push({
      rule: 'drawer-grid-2x2',
      message: 'grade do Drawer: nenhum viewport em 2×2'
    })
  }
  results.push({
    id: 'drawer-grid-2x2',
    ok: drawerGridIssues.length === 0,
    detail: `${drawerGrids.length} grade(s) do Drawer verificada(s)`
  })
}

export function evaluateParticipantGeometryBlock(input, issues, results) {
  const participantSteps = Array.isArray(input.participantSteps) ? input.participantSteps : []
  const participantIssues = []
  let participantChecked = 0
  const geoBox = (rect) => {
    const r = rect ?? {}
    const left = Number(r.left ?? 0)
    const top = Number(r.top ?? 0)
    const right = Number(r.right ?? left + Number(r.width ?? 0))
    const bottom = Number(r.bottom ?? top + Number(r.height ?? 0))
    return { left, top, right, bottom }
  }
  const geoValid = (box) =>
    [box.left, box.top, box.right, box.bottom].every(Number.isFinite) &&
    box.right - box.left > 0 &&
    box.bottom - box.top > 0
  const geoContains = (outer, inner, tolerance = 1) =>
    inner.left >= outer.left - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.top >= outer.top - tolerance &&
    inner.bottom <= outer.bottom + tolerance
  const participantGroups = new Map()
  const participantEntries = []
  for (const entry of participantSteps) {
    const participantCount = Number(entry?.participantCount ?? 0)
    if (!(participantCount >= PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT)) continue
    const clean = { entry, participantCount }
    participantEntries.push(clean)
    const key = `${String(entry?.viewport ?? '')}|${String(entry?.container ?? '')}`
    const group = participantGroups.get(key) ?? []
    group.push(clean)
    participantGroups.set(key, group)
  }
  const chipLineLeftFor = (entry, arrowBox) => {
    const key = `${String(entry?.viewport ?? '')}|${String(entry?.container ?? '')}`
    const peers = participantGroups.get(key) ?? []
    const arrowCenterY = (arrowBox.top + arrowBox.bottom) / 2
    let lineLeft = Number.POSITIVE_INFINITY
    for (const peer of peers) {
      const peerEntry = peer.entry
      const peerChip = peerEntry?.chipRect ? geoBox(peerEntry.chipRect) : null
      const peerStep = geoBox(peerEntry?.stepRect)
      const box = peerChip && geoValid(peerChip) ? peerChip : peerStep
      if (!geoValid(box)) continue
      const boxCenterY = (box.top + box.bottom) / 2
      if (Math.abs(boxCenterY - arrowCenterY) > 8) continue
      lineLeft = Math.min(lineLeft, box.left)
    }
    return Number.isFinite(lineLeft) ? lineLeft : null
  }
  for (const { entry, participantCount } of participantEntries) {
    const viewport = String(entry?.viewport ?? '')
    participantChecked += 1
    const index = Number(entry?.index ?? 0)
    const stepCountRaw = Number(entry?.stepCount ?? 0)
    const stepCount = Number.isFinite(stepCountRaw) && stepCountRaw > 0 ? stepCountRaw : participantCount
    const step = geoBox(entry?.stepRect)
    const container = geoBox(entry?.containerRect)
    const chip = entry?.chipRect ? geoBox(entry.chipRect) : null
    const arrow = entry?.arrowRect ? geoBox(entry.arrowRect) : null
    const hasArrow = entry?.hasArrow === true
    const expectedArrow = index < stepCount - 1
    const problems = []
    if (!geoValid(step)) problems.push('wrapper com geometria inválida')
    if (participantCount >= PARTICIPANT_ARROW_GEOMETRY_MIN_COUNT && stepCount < participantCount) {
      problems.push(`wrappers insuficientes para ${participantCount} participantes (${stepCount})`)
    }
    if (hasArrow !== expectedArrow) {
      problems.push(`seta ${hasArrow ? 'presente' : 'ausente'} no passo ${index + 1}`)
    }
    if (hasArrow) {
      if (entry?.arrowBeforeChip === true) {
        problems.push('seta precede o chip no DOM (pode iniciar a linha)')
      }
      if (entry?.arrowAfterChip !== true) {
        problems.push('seta não sucede o chip no DOM (deve ficar acoplada ao chip anterior)')
      }
      if (entry?.arrowIsLastChild !== true) {
        problems.push('seta não é o último elemento do wrapper (deve ficar acoplada ao chip anterior)')
      }
    }
    if (!chip || !geoValid(chip)) {
      problems.push('chip do participante ausente/geométrico inválido')
    } else if (geoValid(step) && !geoContains(step, chip)) {
      problems.push('chip fora do wrapper indivisível')
    }
    if (hasArrow) {
      if (!arrow || !geoValid(arrow)) {
        problems.push('seta com geometria inválida')
      } else if (geoValid(step) && !geoContains(step, arrow)) {
        problems.push('seta fora do wrapper indivisível')
      } else if (chip && geoValid(chip)) {
        if (arrow.left < chip.right - 1) {
          problems.push(
            `seta não acoplada após o chip (arrow.left=${arrow.left.toFixed(1)} < chip.right=${chip.right.toFixed(1)})`
          )
        } else if (arrow.left - chip.right > 16) {
          problems.push(`seta descolada do chip (gap=${(arrow.left - chip.right).toFixed(1)}px)`)
        }
        const overlapX = Math.min(arrow.right, chip.right) - Math.max(arrow.left, chip.left)
        if (overlapX > 1) problems.push(`seta sobrepõe o chip em ${overlapX.toFixed(1)}px`)
        const overlapY = Math.min(arrow.bottom, chip.bottom) - Math.max(arrow.top, chip.top)
        if (overlapY <= 0.5) {
          problems.push('seta e chip em linhas diferentes (quebra de linha no meio da unidade)')
        }
        const lineLeft = chipLineLeftFor(entry, arrow)
        if (lineLeft !== null && arrow.left < lineLeft - 1) {
          problems.push(
            `seta inicia a linha (arrow.left=${arrow.left.toFixed(1)} é o primeiro elemento da linha)`
          )
        }
      }
    }
    if (geoValid(step) && geoValid(container) && !geoContains(container, step)) {
      problems.push('wrapper do participante estoura o container .drawer-participants')
    }
    if (problems.length > 0) {
      participantIssues.push({ viewport, index, problems })
      issues.push({
        rule: 'participant-arrow-coupled',
        message: `[${viewport}] Bots participantes (${participantCount}) passo ${index + 1}: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'participant-arrow-coupled',
    ok: participantIssues.length === 0,
    detail: `${participantChecked} passo(s) de participantes (3+) verificado(s) (${participantSteps.length} coletado(s))`
  })
}

export function evaluateDrawerEdgeGeometryBlock(input, issues, results) {
  const elements = Array.isArray(input.drawerEdgeElements) ? input.drawerEdgeElements : null
  if (!elements || elements.length === 0) return
  const siblingGroups = (Array.isArray(input.siblingGroups) ? input.siblingGroups : []).filter(
    (group) => typeof group?.group === 'string' && group.group.startsWith('drawer-edge:')
  )
  const boxOf = (rect) => {
    const r = rect ?? {}
    const left = Number(r.left ?? 0)
    const top = Number(r.top ?? 0)
    const right = Number(r.right ?? left + Number(r.width ?? 0))
    const bottom = Number(r.bottom ?? top + Number(r.height ?? 0))
    return { left, top, right, bottom }
  }
  const overflowIssues = []
  for (const entry of elements) {
    const viewport = String(entry?.viewport ?? '')
    const kind = String(entry?.kind ?? '')
    const selector = String(entry?.selector ?? '')
    const box = boxOf(entry?.rect)
    const drawerBox = boxOf(entry?.drawerRect)
    const viewportWidth = Number(entry?.viewportWidth ?? 0)
    const problems = []
    if (
      ![box.left, box.top, box.right, box.bottom].every(Number.isFinite) ||
      box.right - box.left <= 0 ||
      box.bottom - box.top <= 0
    ) {
      problems.push('rect inválido')
    }
    if (![drawerBox.left, drawerBox.right].every(Number.isFinite)) {
      problems.push('drawerRect inválido')
    } else if (box.right > drawerBox.right + 1 || box.left < drawerBox.left - 1) {
      problems.push(
        `excede a borda do Drawer (${box.left.toFixed(1)}..${box.right.toFixed(1)} vs ${drawerBox.left.toFixed(1)}..${drawerBox.right.toFixed(1)})`
      )
    }
    if (
      Number.isFinite(viewportWidth) &&
      viewportWidth > 0 &&
      (box.left < -1 || box.right > viewportWidth + 1)
    ) {
      problems.push(`excede a viewport ${viewportWidth}px`)
    }
    if (problems.length > 0) {
      overflowIssues.push({ viewport, kind, selector, problems })
      issues.push({
        rule: 'drawer-edge-no-overflow',
        message: `[${viewport}] ${kind || 'elemento'} do Drawer (${selector || entry?.label || '?'}): ${problems.join('; ')}`
      })
    }
  }

  const collisions = findSiblingCollisions(siblingGroups)
  for (const collision of collisions) {
    issues.push({
      rule: 'drawer-edge-no-collision',
      message: `[${collision.viewport || 'viewport'}] colisão entre controles adjacentes do Drawer em ${collision.group}: ${collision.pair[0]} × ${collision.pair[1]} (${collision.overlapX}×${collision.overlapY}px)`
    })
  }

  const kinds = new Set(elements.map((entry) => String(entry?.kind ?? '')).filter(Boolean))
  const requiredKinds = ['close', 'status-badge', 'meta-card', 'footer-button']
  const missingKinds = requiredKinds.filter((kind) => !kinds.has(kind))
  if (missingKinds.length > 0) {
    issues.push({
      rule: 'drawer-edge-coverage',
      message: `cobertura geométrica da borda direita do Drawer: kinds ausentes: ${missingKinds.join(', ')}`
    })
  }

  results.push({
    id: 'drawer-edge-no-overflow',
    ok: overflowIssues.length === 0,
    detail: `${elements.length} elemento(s) do Drawer dentro de drawerRect.right + 1`
  })
  results.push({
    id: 'drawer-edge-no-collision',
    ok: collisions.length === 0,
    detail: `${siblingGroups.length} grupo(s) de controles adjacentes do Drawer verificado(s)`
  })
  results.push({
    id: 'drawer-edge-coverage',
    ok: missingKinds.length === 0,
    detail: `${kinds.size} tipo(s) de elemento do Drawer verificado(s)`
  })
}

export function evaluateInsightsTimeGeometryBlock(input, issues, results) {
  const insightsTimeBars = Array.isArray(input.insightsTimeBars) ? input.insightsTimeBars : []
  const insightsTimeIssues = []
  for (const block of insightsTimeBars) {
    const viewport = String(block?.viewport ?? '')
    const segments = Array.isArray(block?.segments) ? block.segments : []
    const rows = Array.isArray(block?.rows) ? block.rows : []
    const problems = []
    let widthSum = 0
    for (const segment of segments) {
      const rendered = Number(segment?.renderedWidthPct)
      const declared = Number(segment?.styleWidthPct)
      if (!Number.isFinite(rendered) || !Number.isFinite(declared)) {
        problems.push('largura de fatia inválida')
        continue
      }
      if (rendered < -0.01 || rendered > 100.5) {
        problems.push(`fatia ${segment?.bucket || '?'} com largura ${rendered.toFixed(2)}%`)
      }
      if (Math.abs(rendered - declared) > 1.5) {
        problems.push(
          `fatia ${segment?.bucket || '?'} renderizada=${rendered.toFixed(1)}% difere da declarada=${declared.toFixed(1)}%`
        )
      }
      widthSum += rendered
    }
    if (segments.length > 0 && (widthSum > 100.5 || widthSum <= 0)) {
      problems.push(`soma das larguras das fatias=${widthSum.toFixed(2)}% (máx 100% do tempo efetivo)`)
    }
    let pctSum = 0
    let pctCount = 0
    for (const row of rows) {
      const text = String(row?.text ?? '')
      const match = /(\d+(?:[.,]\d+)?)\s*%/.exec(text)
      if (!match) continue
      const pct = Number(match[1].replace(',', '.'))
      if (!Number.isFinite(pct) || pct < 0) {
        problems.push(`percentual inválido em ${row?.bucket || '?'}: "${text}"`)
        continue
      }
      pctSum += pct
      pctCount += 1
    }
    if (pctCount > 0 && pctSum > 100 + INSIGHTS_TIME_SUM_TOLERANCE_PCT) {
      problems.push(`soma dos percentuais=${pctSum.toFixed(2)}% > 100%`)
    }
    if (
      segments.length > 0 &&
      pctCount > 0 &&
      pctSum >= 99.5 &&
      Math.abs(widthSum - 100) > 1
    ) {
      problems.push(
        `barra não fecha 100% (larguras=${widthSum.toFixed(2)}%, percentuais=${pctSum.toFixed(2)}%)`
      )
    }
    if (problems.length > 0) {
      insightsTimeIssues.push({ viewport, problems })
      issues.push({
        rule: 'insights-time-sum-100',
        message: `[${viewport}] Distribuição de tempo: ${problems.join('; ')}`
      })
    }
  }
  results.push({
    id: 'insights-time-sum-100',
    ok: insightsTimeIssues.length === 0,
    detail: `${insightsTimeBars.length} bloco(s) de Distribuição de tempo verificado(s)`
  })
}
