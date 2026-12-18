const AGENT_ICON_ASSET_PREFIX = 'assets/agent-icons'

const AGENT_ICON_FILES: Record<string, string> = {
  amp: 'amp.png',
  ante: 'ante.png',
  antigravity: 'antigravity.png',
  aug: 'aug.png',
  autohand: 'autohand.png',
  cline: 'cline.png',
  codebuddy: 'codebuddy.png',
  codebuff: 'codebuff.png',
  'command-code': 'command-code.png',
  continue: 'continue.png',
  copilot: 'copilot.png',
  cursor: 'cursor.png',
  crush: 'crush.png',
  devin: 'devin.png',
  droid: 'droid.png',
  dsh: 'dsh.png',
  freebuff: 'freebuff.png',
  gemini: 'gemini.png',
  goose: 'goose.png',
  grok: 'grok.png',
  hermes: 'hermes.png',
  jcode: 'jcode.png',
  kilo: 'kilo.png',
  kimi: 'kimi.png',
  kiro: 'kiro.png',
  'mimo-code': 'mimo-code.png',
  'minimax-code': 'minimax-code.png',
  'mistral-vibe': 'mistral-vibe.png',
  muse: 'muse.png',
  openclaude: 'openclaude.png',
  openclaw: 'openclaw.png',
  opencode: 'opencode.png',
  'prime-agent': 'prime-agent.png',
  qoder: 'qoder.png',
  'qoder-cn': 'qoder-cn.png',
  'qwen-code': 'qwen-code.png',
  reasonix: 'reasonix.png',
  rovo: 'rovo.png',
  trae: 'trae.png',
  zcode: 'zcode.png'
}

const AGENT_ICON_ALIASES: Record<string, string> = {
  'opencode-go': 'opencode.png',
  opencode2: 'opencode.png',
  'open-code': 'opencode.png',
  'open-claude': 'openclaude.png',
  claude: 'openclaude.png',
  'claude-code': 'openclaude.png',
  'claude-agent-teams': 'openclaude.png',
  anthropic: 'openclaude.png',
  'github-copilot': 'copilot.png',
  'gemini-cli': 'gemini.png',
  qwen: 'qwen-code.png',
  minimax: 'minimax-code.png',
  mimo: 'mimo-code.png',
  mistral: 'mistral-vibe.png',
  prime: 'prime-agent.png',
  commandcode: 'command-code.png',
  dsb: 'dsh.png',
  xai: 'grok.png',
  moonshot: 'kimi.png',
  kilocode: 'kilo.png',
  augment: 'aug.png',
  'rovo-dev': 'rovo.png'
}

const AGENT_ICON_PREFIXES: Array<[string, string]> = [
  ['opencode', 'opencode.png'],
  ['antigravity', 'antigravity.png'],
  ['openclaude', 'openclaude.png'],
  ['openclaw', 'openclaw.png'],
  ['claude', 'openclaude.png'],
  ['anthropic', 'openclaude.png'],
  ['gemini', 'gemini.png'],
  ['copilot', 'copilot.png'],
  ['cursor', 'cursor.png'],
  ['grok', 'grok.png'],
  ['kimi', 'kimi.png'],
  ['kilo', 'kilo.png'],
  ['qwen', 'qwen-code.png'],
  ['qoder', 'qoder.png'],
  ['cline', 'cline.png'],
  ['rovo', 'rovo.png'],
  ['droid', 'droid.png'],
  ['devin', 'devin.png'],
  ['hermes', 'hermes.png'],
  ['goose', 'goose.png'],
  ['crush', 'crush.png'],
  ['muse', 'muse.png'],
  ['trae', 'trae.png'],
  ['zcode', 'zcode.png'],
  ['dsh', 'dsh.png'],
  ['jcode', 'jcode.png'],
  ['codebuddy', 'codebuddy.png'],
  ['codebuff', 'codebuff.png'],
  ['command-code', 'command-code.png'],
  ['commandcode', 'command-code.png'],
  ['continue', 'continue.png'],
  ['freebuff', 'freebuff.png'],
  ['autohand', 'autohand.png'],
  ['reasonix', 'reasonix.png'],
  ['kiro', 'kiro.png'],
  ['mimo', 'mimo-code.png'],
  ['minimax', 'minimax-code.png'],
  ['mistral', 'mistral-vibe.png'],
  ['prime', 'prime-agent.png']
]

export function agentIconFileFor(agent: string | null | undefined): string | null {
  const value = (agent ?? '').trim().toLowerCase()
  if (!value) return null
  const base = value.split('/')[0].trim().replace(/[\s_]+/g, '-')
  if (!base || base === 'other' || base === 'motor') return null
  const exact = AGENT_ICON_FILES[base] ?? AGENT_ICON_ALIASES[base]
  if (exact) return exact
  for (const [prefix, file] of AGENT_ICON_PREFIXES) {
    if (!base.startsWith(prefix)) continue
    const rest = base.slice(prefix.length)
    if (!rest || rest.startsWith('-') || rest.startsWith('_') || /^\d/.test(rest)) return file
  }
  return null
}

export function agentIconFor(agent: string | null | undefined): string | null {
  const file = agentIconFileFor(agent)
  return file ? `${AGENT_ICON_ASSET_PREFIX}/${file}` : null
}
