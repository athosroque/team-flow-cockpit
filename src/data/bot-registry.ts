// Registro dos bots do Xeon (ambiente pareado homelab-backend-tailscale): casa id/nome do CLI
// com a pasta local e com os assets empacotados, para o painel funcionar também no Windows,
// onde ~/.orca/bots só tem os bots locais do notebook.

export interface KnownBot {
  id: string
  folder: string
  name: string
}

export const KNOWN_BOTS: KnownBot[] = [
  { id: '3e1b14e4-2112-420d-b412-08aaca447e19', folder: 'fabrica3d', name: 'Team lead-3D' },
  { id: 'c32a718e-bde6-47a0-bb3b-e61203567521', folder: 'frontend-3d', name: 'Frontend-3D' },
  { id: '8ce8ab72-4183-42bc-bead-ffb7c27b8e1e', folder: 'qa-fabrica3d', name: 'Auditor-3D' },
  { id: 'f2ceac4d-532a-496b-9240-960b3e27621f', folder: 'homelab-infra', name: 'Infra-Xeon' },
  { id: '8f1382e1-1bfc-4f2f-97c0-8a1adff61476', folder: 'custos-3d', name: 'Producao-3D' },
  { id: '6e62ee14-0374-40d2-aa2b-d448eadd225a', folder: 'pentest-xeon', name: 'Pentest-Xeon' },
  { id: '450e5fea-e28d-4048-beb4-197ec58c1737', folder: 'repo-xeon', name: 'Repo-Xeon' },
  { id: '9e8593d2-7c5c-40c5-8557-2561274528dc', folder: 'orca-dev', name: 'Orca-Dev' },
  { id: '7de75688-fb04-42aa-ae6b-c15702e6cd29', folder: 'weblab-3d', name: 'WebLab-3D' },
  { id: '0de5d36c-d887-4731-8908-3b4704a4df2d', folder: 'cebraspe', name: 'Cebraspe' },
  { id: '5657ae7c-93d6-49a1-ae29-978f6106acc2', folder: 'curriculo', name: 'Currículo' }
]

/** Bots cujo avatar foi empacotado como PNG 64x64 em `assets/bot-avatars/<pasta>.png`. */
export const PACKAGED_AVATAR_FOLDERS: ReadonlySet<string> = new Set([
  'fabrica3d',
  'qa-fabrica3d',
  'frontend-3d',
  'custos-3d',
  'homelab-infra',
  'pentest-xeon'
])

/** Mascotes oficiais para quem não tem avatar PNG empacotado. */
export const MASCOT_BY_FOLDER: Readonly<Record<string, string>> = {
  'repo-xeon': 'L2',
  'weblab-3d': 'J1',
  cebraspe: 'E1',
  'orca-dev': 'E1',
  frontend: 'F1',
  'unreviewed-agent-work': 'K2'
}

/** Nomes extras (sem id estável) que caem no mapa de mascotes. */
const NAME_ONLY_BOTS: KnownBot[] = [
  { id: '', folder: 'frontend', name: 'Frontend' },
  { id: '', folder: 'unreviewed-agent-work', name: 'Unreviewed agent work' }
]

const BY_ID = new Map<string, KnownBot>()
const BY_NAME = new Map<string, KnownBot>()
for (const bot of [...KNOWN_BOTS, ...NAME_ONLY_BOTS]) {
  if (bot.id) BY_ID.set(bot.id.toLowerCase(), bot)
  BY_NAME.set(normalizeBotKey(bot.name), bot)
}

export function normalizeBotKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

/** Acha o bot conhecido por id (primeiro) ou nome. */
export function knownBotFor(id: string | null | undefined, name: string | null | undefined): KnownBot | undefined {
  if (id) {
    const byId = BY_ID.get(id.trim().toLowerCase())
    if (byId) return byId
  }
  if (name) return BY_NAME.get(normalizeBotKey(name))
  return undefined
}

/** Pasta canônica (`fabrica3d`, `frontend-3d`, ...) a partir de id ou nome. */
export function folderForBot(id: string | null | undefined, name: string | null | undefined): string | null {
  return knownBotFor(id, name)?.folder ?? null
}

/** `assets/bot-avatars/<pasta>.png` quando o bot tem avatar empacotado. */
export function packagedAvatarFor(folder: string): string | null {
  return PACKAGED_AVATAR_FOLDERS.has(folder) ? `assets/bot-avatars/${folder}.png` : null
}

/** `assets/bot-mascots/<CODE>.svg` quando o bot cai no mapa de mascotes. */
export function mascotFor(folder: string): string | null {
  const code = MASCOT_BY_FOLDER[folder]
  return code ? `assets/bot-mascots/${code}.svg` : null
}
