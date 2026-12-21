import { assert, test } from 'orca/testing'
import {
  DEFAULT_PIPELINE_VIEW_MODE,
  KANBAN_STAGE_ORDER,
  PIPELINE_VIEW_STORAGE_KEY,
  groupItemsByStage,
  kanbanStageTone,
  loadSavedPipelineViewMode,
  needsYouItems,
  normalizePipelineViewMode,
  savePipelineViewMode
} from './kanban-esteira'
import type { FlowStage, TaskFlowItem } from '../types'

function makeItem(number: number, stage: FlowStage, status: TaskFlowItem['status'] = 'in-progress'): TaskFlowItem {
  return {
    number,
    title: `Item ${number}`,
    ownerBotId: 'bot-orca',
    ownerBotName: 'Orca-Dev',
    currentStage: stage,
    nextStepLabel: 'Avançar',
    status,
    progressPct: 40,
    linkedDispatches: [],
    updatedAtMs: 1_700_000_000_000
  }
}

function makeStorage(initial: Record<string, string> = {}): {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
  dump: () => Record<string, string>
} {
  const data = { ...initial }
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value
    },
    removeItem: (key) => {
      delete data[key]
    },
    dump: () => ({ ...data })
  }
}

test('Kanban: modo padrão é Lista e normaliza apenas kanban/list', () => {
  assert.equal(DEFAULT_PIPELINE_VIEW_MODE, 'list')
  assert.equal(normalizePipelineViewMode('kanban'), 'kanban')
  assert.equal(normalizePipelineViewMode('list'), 'list')
  assert.equal(normalizePipelineViewMode('KANBAN'), 'list')
  assert.equal(normalizePipelineViewMode(''), 'list')
  assert.equal(normalizePipelineViewMode(null), 'list')
  assert.equal(normalizePipelineViewMode(undefined), 'list')
  assert.equal(normalizePipelineViewMode({ mode: 'kanban' }), 'list')
})

test('Kanban: preferência Lista | Kanban persiste em localStorage e tolera storage ausente/corrompido', () => {
  const storage = makeStorage()
  assert.equal(loadSavedPipelineViewMode(storage), 'list')
  assert.equal(savePipelineViewMode('kanban', storage), true)
  assert.equal(storage.dump()[PIPELINE_VIEW_STORAGE_KEY], 'kanban')
  assert.equal(loadSavedPipelineViewMode(storage), 'kanban')
  assert.equal(savePipelineViewMode('list', storage), true)
  assert.equal(loadSavedPipelineViewMode(storage), 'list')

  const junk = makeStorage({ [PIPELINE_VIEW_STORAGE_KEY]: 'galeria' })
  assert.equal(loadSavedPipelineViewMode(junk), 'list')

  const throwing = {
    getItem: () => {
      throw new Error('storage bloqueado')
    },
    setItem: () => {
      throw new Error('storage bloqueado')
    }
  }
  assert.equal(loadSavedPipelineViewMode(throwing), 'list')
  assert.equal(savePipelineViewMode('kanban', throwing), false)
  assert.equal(loadSavedPipelineViewMode(null), 'list')
  assert.equal(savePipelineViewMode('kanban', null), false)
})

test('Kanban: agrupa pelos estágios reais do domínio, na ordem do funil, mesclando rótulos iguais', () => {
  const items = [
    makeItem(1, 'spec'),
    makeItem(2, 'autor'),
    makeItem(3, 'review-local'),
    makeItem(4, 'auditor', 'reviewing'),
    makeItem(5, 'integration'),
    makeItem(6, 'release'),
    makeItem(7, 'human-gate', 'needs-you')
  ]
  const columns = groupItemsByStage(items)
  assert.deepEqual(
    columns.map((column) => column.label),
    ['1·Autor + Worker', '2·Revisão', '3·Integração', '4·Liderança', 'Decisão humana']
  )
  assert.deepEqual(
    columns.map((column) => column.tone),
    ['work', 'review', 'integration', 'release', 'gate']
  )
  assert.deepEqual(
    columns.map((column) => column.items.map((item) => item.number)),
    [[1, 2, 3], [4], [5], [6], [7]]
  )
  assert.deepEqual(columns[0].stages, ['spec', 'autor', 'review-local'])
  assert.equal(columns[0].id, 'stage:spec+autor+review-local')
  assert.equal(columns[1].id, 'stage:auditor')
  assert.equal(columns[2].id, 'stage:integration')
  assert.equal(columns[3].id, 'stage:release')
  assert.equal(columns[4].id, 'stage:human-gate')
  assert.equal(columns.every((column) => column.collapsed === false), true)
  assert.deepEqual([...KANBAN_STAGE_ORDER], [
    'spec',
    'autor',
    'review-local',
    'auditor',
    'integration',
    'release',
    'human-gate'
  ])
})

test('Kanban: colunas vazias colapsam e podem ser expandidas manualmente; coluna com item não colapsa', () => {
  const items = [makeItem(10, 'autor'), makeItem(11, 'release')]
  const columns = groupItemsByStage(items)
  assert.deepEqual(
    columns.map((column) => [column.label, column.items.length, column.collapsed]),
    [
      ['1·Autor + Worker', 1, false],
      ['2·Revisão', 0, true],
      ['3·Integração', 0, true],
      ['4·Liderança', 1, false],
      ['Decisão humana', 0, true]
    ]
  )
  const expanded = groupItemsByStage(items, undefined, {
    expandedEmptyColumns: new Set(['stage:auditor'])
  })
  assert.equal(expanded[1].collapsed, false)
  assert.equal(expanded[2].collapsed, true)
  assert.equal(expanded[0].collapsed, false)
})

test('Kanban: respeita stageLabels do overlay e mantém estágios desconhecidos como coluna real no fim', () => {
  const items = [
    makeItem(20, 'release'),
    { ...makeItem(21, 'auditor'), currentStage: 'custom-stage' as FlowStage }
  ]
  const columns = groupItemsByStage(items, { release: '4·Validação' })
  const release = columns.find((column) => column.stage === 'release')
  assert.ok(release)
  assert.equal(release.label, '4·Validação')
  assert.equal(release.items[0].number, 20)
  const last = columns[columns.length - 1]
  assert.equal(last.stage, 'custom-stage')
  assert.equal(last.label, 'custom-stage')
  assert.equal(last.tone, 'neutral')
  assert.equal(last.items[0].number, 21)
  assert.equal(columns.some((column) => column.stage === 'auditor' && column.items.length === 0), true)
})

test('Kanban: needsYouItems devolve somente itens ativos aguardando decisão humana', () => {
  const items = [
    makeItem(30, 'human-gate', 'needs-you'),
    makeItem(31, 'autor', 'in-progress'),
    makeItem(32, 'auditor', 'reviewing'),
    makeItem(33, 'integration', 'blocked')
  ]
  assert.deepEqual(
    needsYouItems(items).map((item) => item.number),
    [30]
  )
  assert.deepEqual(needsYouItems([]), [])
})

test('Kanban: tons semânticos derivam do estágio real e caem em neutral fora do mapa', () => {
  assert.equal(kanbanStageTone('spec'), 'work')
  assert.equal(kanbanStageTone('autor'), 'work')
  assert.equal(kanbanStageTone('review-local'), 'work')
  assert.equal(kanbanStageTone('auditor'), 'review')
  assert.equal(kanbanStageTone('integration'), 'integration')
  assert.equal(kanbanStageTone('release'), 'release')
  assert.equal(kanbanStageTone('human-gate'), 'gate')
  assert.equal(kanbanStageTone('outro'), 'neutral')
})
