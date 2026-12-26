import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const PANEL_MODULES = [
  'state',
  'charts',
  'bot-card-activity',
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

export function readPanelSource(): string {
  const files = [
    resolve(import.meta.dirname, 'panel-frame.ts'),
    ...PANEL_MODULES.map((name) => resolve(import.meta.dirname, 'panel', `${name}.ts`))
  ]
  return files
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n')
    .replaceAll('panelState.', '')
    .replaceAll("from '../data/", "from './data/")
    .replaceAll("from '../types'", "from './types'")
}
