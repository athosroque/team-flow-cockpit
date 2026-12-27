import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const PANEL_MODULES = [
  'state',
  'charts',
  'bot-card-activity',
  'bot-delegation',
  'shared',
  'worker-thread',
  'task-checklist',
  'top-bar',
  'bot-card',
  'telemetry-dom',
  'render',
  'item-drawer',
  'item-drawer-parts',
  'worker-lookup',
  'board-views',
  'time-format',
  'events',
  'actions',
  'execution-graph',
  'chat-parent'
]

const PANEL_SUBMODULES: Record<string, readonly string[]> = {
  'item-drawer-parts': ['header-participants', 'tokens-cost-view', 'execution-rows', 'execution-list'],
  'execution-graph': ['inspector-metrics', 'inspector-rows', 'graph-gantt'],
  'worker-thread': ['worker-line', 'worker-card']
}

function panelModuleFiles(name: string): string[] {
  const root = resolve(import.meta.dirname, 'panel')
  const entry = resolve(root, `${name}.ts`)
  const parts = PANEL_SUBMODULES[name]
  if (!parts) return [entry]
  return [entry, ...parts.map((part) => resolve(root, name, `${part}.ts`))]
}

export function readPanelSource(): string {
  const files = [
    resolve(import.meta.dirname, 'panel-frame.ts'),
    ...PANEL_MODULES.flatMap(panelModuleFiles)
  ]
  return files
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n')
    .replaceAll('panelState.', '')
    .replaceAll("from '../../data/", "from './data/")
    .replaceAll("from '../data/", "from './data/")
    .replaceAll("from '../../types'", "from './types'")
    .replaceAll("from '../types'", "from './types'")
}
