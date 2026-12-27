import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const PANEL_CSS_IMPORT = /^@import\s+'\.\/(panel-css\/[^']+\.css)';\s*$/

export function readPanelCss(): string {
  const entryPath = resolve(import.meta.dirname, 'panel.css')
  const entry = readFileSync(entryPath, 'utf8')
  return entry
    .split('\n')
    .map((line) => {
      const match = PANEL_CSS_IMPORT.exec(line.trim())
      if (!match) return line
      return readFileSync(resolve(import.meta.dirname, match[1]), 'utf8').replace(/\n$/, '')
    })
    .join('\n')
}
