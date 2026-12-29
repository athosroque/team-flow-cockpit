// Auditoria automatizada anti-vazamento (Item #204 — vitrine pública).
// Varre fixtures, DOM renderizado (innerText + innerHTML) e metadados dos arquivos
// gerados contra uma blocklist rígida. Qualquer termo proibido reprova com exit code != 0.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const FORBIDDEN_TERMS = [
  'xeon',
  'homelab',
  'tailscale',
  'inovacau',
  'auris',
  'fabrica',
  'fábrica',
  'taktilab',
  'claro',
  'cebraspe',
  'genesys',
  'zulip',
  'c:\\users\\athos',
  'c:/users/athos',
  '/home/athos',
  'athos@',
  'producao-3d',
  'repo-xeon',
  'infra-xeon',
  'pentest-xeon',
  'telemetria-orca',
  'orca-dev',
  'validador-entregas',
  'weblab',
  'curriculo',
  'currículo'
]

// Termos extras de defesa em profundidade (identidade/credenciais da máquina autora).
export const EXTRA_FORBIDDEN_TERMS = ['athosroque', 'athos']

export const ALL_FORBIDDEN_TERMS = [...new Set([...FORBIDDEN_TERMS, ...EXTRA_FORBIDDEN_TERMS])]

const NORMALIZED_TERMS = ALL_FORBIDDEN_TERMS.map((term) => ({
  term,
  needle: term.toLowerCase()
}))

function excerptAround(text, index, length) {
  const start = Math.max(0, index - 36)
  const end = Math.min(text.length, index + length + 36)
  return text.slice(start, end).replace(/\s+/g, ' ').trim()
}

/**
 * Varre um texto contra a blocklist. Retorna lista de achados com termo, offset e trecho.
 * @param {string} text
 * @param {string} label
 * @returns {{label: string, term: string, index: number, excerpt: string}[]}
 */
export function scanText(text, label = 'text') {
  const raw = typeof text === 'string' ? text : String(text ?? '')
  if (!raw) return []
  const haystacks = [raw]
  const normalizedSlashes = raw.replace(/\\/g, '/')
  if (normalizedSlashes !== raw) haystacks.push(normalizedSlashes)
  const findings = []
  const seen = new Set()
  for (const haystack of haystacks) {
    const lowered = haystack.toLowerCase()
    for (const { term, needle } of NORMALIZED_TERMS) {
      let from = 0
      for (;;) {
        const index = lowered.indexOf(needle, from)
        if (index < 0) break
        const key = `${term}:${index}`
        if (!seen.has(key)) {
          seen.add(key)
          findings.push({
            label,
            term,
            index,
            excerpt: excerptAround(haystack, index, needle.length)
          })
        }
        from = index + Math.max(1, needle.length)
      }
    }
  }
  return findings
}

/**
 * Varre recursivamente strings (chaves e valores) de qualquer estrutura JSON.
 * @param {unknown} value
 * @param {string} label
 */
export function scanValueDeep(value, label = 'fixture', findings = [], seen = new Set()) {
  if (value === null || value === undefined) return findings
  if (typeof value === 'string') {
    findings.push(...scanText(value, label))
    return findings
  }
  if (typeof value !== 'object') return findings
  if (seen.has(value)) return findings
  seen.add(value)
  if (Array.isArray(value)) {
    value.forEach((entry, index) => scanValueDeep(entry, `${label}[${index}]`, findings, seen))
    return findings
  }
  for (const [key, entry] of Object.entries(value)) {
    findings.push(...scanText(key, `${label}.${key}#key`))
    scanValueDeep(entry, `${label}.${key}`, findings, seen)
  }
  return findings
}

/**
 * Varre todas as strings do(s) cenário(s) de showcase (fixtures completas).
 * @param {object[]} scenarios
 */
export function scanScenarios(scenarios) {
  const findings = []
  for (const scenario of scenarios ?? []) {
    const label = `scenario:${scenario?.id ?? 'unknown'}`
    scanValueDeep(scenario, label, findings)
  }
  return findings
}

/**
 * Extrai chunks de texto de um PNG (tEXt, zTXt, iTXt) e varre contra a blocklist.
 * @param {Buffer} buffer
 * @param {string} label
 */
export function scanPngMetadata(buffer, label = 'png') {
  const findings = []
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return findings
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (!buffer.subarray(0, 8).equals(signature)) return findings
  let offset = 8
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd > buffer.length) break
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const text = buffer.toString('utf8', dataStart, Math.min(dataEnd, dataStart + 8192))
      findings.push(...scanText(text, `${label}:${type}`))
    }
    offset = dataEnd + 4
    if (type === 'IEND') break
  }
  return findings
}

/**
 * Varre extensões de texto/comentário de um GIF (0xFE comment, 0x01 plain text).
 * @param {Buffer} buffer
 * @param {string} label
 */
export function scanGifMetadata(buffer, label = 'gif') {
  const findings = []
  if (!Buffer.isBuffer(buffer) || buffer.length < 13) return findings
  const header = buffer.toString('ascii', 0, 6)
  if (header !== 'GIF89a' && header !== 'GIF87a') return findings
  const packed = buffer[10]
  let offset = 13
  if (packed & 0x80) offset += 3 * (1 << ((packed & 0x07) + 1))
  const skipSubBlocks = (start) => {
    let cursor = start
    for (;;) {
      if (cursor >= buffer.length) return buffer.length
      const size = buffer[cursor]
      cursor += 1
      if (size === 0) return cursor
      cursor += size
    }
  }
  while (offset < buffer.length) {
    const introducer = buffer[offset]
    if (introducer === 0x3b) break
    if (introducer === 0x21) {
      const labelByte = buffer[offset + 1]
      const dataStart = offset + 2
      if (labelByte === 0xfe || labelByte === 0x01) {
        let cursor = dataStart
        const chunks = []
        for (;;) {
          if (cursor >= buffer.length) break
          const size = buffer[cursor]
          cursor += 1
          if (size === 0) break
          chunks.push(buffer.toString('utf8', cursor, Math.min(buffer.length, cursor + size)))
          cursor += size
        }
        findings.push(...scanText(chunks.join(' '), `${label}:gif-block-${labelByte}`))
        offset = cursor
      } else {
        offset = skipSubBlocks(dataStart)
      }
      continue
    }
    if (introducer === 0x2c) {
      if (offset + 10 > buffer.length) break
      const imagePacked = buffer[offset + 9]
      let cursor = offset + 10
      if (imagePacked & 0x80) cursor += 3 * (1 << ((imagePacked & 0x07) + 1))
      cursor += 1
      offset = skipSubBlocks(cursor)
      continue
    }
    offset += 1
  }
  return findings
}

export function formatFindings(findings) {
  return findings
    .slice(0, 40)
    .map((finding) => `- [${finding.label}] termo "${finding.term}" em "${finding.excerpt}"`)
    .join('\n')
}

export class PrivacyLeakError extends Error {
  constructor(findings, context = 'privacy-check') {
    super(
      `${context}: ${findings.length} vazamento(s) detectado(s) contra a blocklist:\n${formatFindings(findings)}`
    )
    this.name = 'PrivacyLeakError'
    this.findings = findings
  }
}

export function assertNoLeaks(findings, context = 'privacy-check') {
  if (findings.length > 0) throw new PrivacyLeakError(findings, context)
}

export function scanBufferByKind(buffer, filePath) {
  const lowered = String(filePath ?? '').toLowerCase()
  if (lowered.endsWith('.png')) return scanPngMetadata(buffer, filePath)
  if (lowered.endsWith('.gif')) return scanGifMetadata(buffer, filePath)
  return []
}

async function main() {
  try {
    const { buildShowcaseScenarios } = await import('./showcase-fixtures.mjs')
    const scenarios = buildShowcaseScenarios()
    const findings = scanScenarios(scenarios)
    if (findings.length > 0) {
      console.error(`privacy-check: FALHOU — ${findings.length} termo(s) proibido(s) nas fixtures:`)
      console.error(formatFindings(findings))
      process.exitCode = 1
      return
    }
    console.log(
      `privacy-check: OK — ${scenarios.length} cenário(s) e ${ALL_FORBIDDEN_TERMS.length} termos da blocklist, zero vazamentos`
    )
    process.exitCode = 0
  } catch (error) {
    console.error(`privacy-check: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}

const isDirectRun = (() => {
  try {
    if (!process.argv[1]) return false
    const resolved = fs.realpathSync(path.resolve(process.argv[1]))
    const self = fs.realpathSync(fileURLToPath(import.meta.url))
    return resolved.toLowerCase() === self.toLowerCase()
  } catch {
    return false
  }
})()

if (isDirectRun) {
  await main()
}
