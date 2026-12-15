// Painel compacto nativo (components) — interativo, clicável e filtrável.
// Permite filtrar por status, host, motor, busca textual e bot, além de inspecionar
// detalhes de qualquer item e forçar atualização do snapshot.
import {
  atom,
  Badge,
  Box,
  Button,
  Card,
  Code,
  Collapsible,
  EmptyState,
  Heading,
  IconButton,
  Input,
  Link,
  List,
  ListItem,
  Progress,
  plugin,
  read,
  Row,
  set,
  shell,
  Spinner,
  Stack,
  Text,
  type IconName,
  type PanelContext
} from 'orca'
import './protocol'
import {
  applyBotOrder,
  countBotStateFilters,
  filterBotsByState,
  loadSavedBotOrder,
  type BotStateFilter
} from './data/bot-view'
import {
  openErrorFeedback,
  openFailureFeedback
} from './data/open-feedback'
import {
  classifyWorkerAttention,
  formatBrasiliaDateTime,
  formatUtcTimesToBrasilia,
  hostKindOf,
  prLabelForItem,
  stageLongLabel,
  taskStatusLabel
} from './data/view-helpers'
import type {
  BotNode,
  TaskFlowItem,
  TelemetrySnapshot,
  WorkerAttentionKind,
  WorkerExecution
} from './types'

type StatusFilter = 'all' | 'needs-you' | 'in-progress' | 'waiting' | 'local' | 'ssh'
type EngineFilter = 'all' | 'antigravity' | 'opencode'

/** Tipo de host de um worker (`hostKind` explícito ou inferido do rótulo legado). */
function workerHostKind(worker: WorkerExecution): 'local' | 'ssh' {
  return hostKindOf(worker.hostKind, worker.hostId ?? worker.host)
}

function botHostKind(bot: BotNode): 'local' | 'ssh' | undefined {
  if (bot.hostKind) return bot.hostKind
  if (bot.hostId) return hostKindOf(undefined, bot.hostId)
  const kinds = bot.activeWorkers.map(workerHostKind)
  if (kinds.includes('ssh')) return 'ssh'
  if (kinds.includes('local')) return 'local'
  return undefined
}

function workerAttention(worker: WorkerExecution): WorkerAttentionKind {
  if (worker.attentionKind) return worker.attentionKind
  return classifyWorkerAttention({
    state: worker.state,
    attentionCategories: worker.attentionCategories,
    permissionBlocked: worker.permissionBlocked,
    interrupted: worker.interrupted,
    lastMessage: worker.lastMessage
  }).kind
}

const snapshot = atom<TelemetrySnapshot | null>(null)
const error = atom<string | null>(null)
const loading = atom(true)
const refreshing = atom(false)

const statusFilter = atom<StatusFilter>('tf-status-filter', 'all')
const engineFilter = atom<EngineFilter>('tf-engine-filter', 'all')
const botStateFilter = atom<BotStateFilter>('tf-bot-state-filter', 'all')
const selectedBotId = atom<string | null>('tf-selected-bot', null)
const selectedItemNumber = atom<number | null>('tf-selected-item', null)
const searchQuery = atom<string>('tf-search', '')
const actionFeedback = atom<{ message: string; command?: string } | null>(
  'tf-action-feedback',
  null
)
const openingAction = atom<string | null>('tf-opening-action', null)
const clockNow = atom<number>('tf-clock-now', Date.now())

function relativeAgo(atMs: number | undefined, now: number): string {
  if (!atMs) return ''
  const diff = Math.max(0, now - atMs)
  const seconds = Math.floor(diff / 1000)
  if (seconds < 60) return `há ${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `há ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours}h`
  return `há ${Math.floor(hours / 24)}d`
}

function openBotKey(botId: string, chatId?: string | null): string {
  return `bot:${botId}:${chatId ?? ''}`
}

function openWorkspaceKey(workspaceId: string): string {
  return `ws:${workspaceId}`
}

function apply(next: TelemetrySnapshot | null, failure?: string): void {
  set(snapshot, next)
  set(error, failure ?? null)
  set(loading, false)
  set(refreshing, false)
}

async function load(): Promise<void> {
  set(loading, true)
  try {
    apply(await plugin.request('snapshot:initial'))
  } catch (cause) {
    apply(null, cause instanceof Error ? cause.message : 'Falha ao ler o snapshot')
  }
}

async function refreshNow(): Promise<void> {
  if (read(refreshing)) return
  set(refreshing, true)
  try {
    apply(await plugin.request('snapshot:refresh', { force: true }))
  } catch (cause) {
    set(refreshing, false)
    set(error, cause instanceof Error ? cause.message : 'Falha ao atualizar snapshot')
  }
}

function toggleStatus(next: StatusFilter): void {
  set(statusFilter, read(statusFilter) === next ? 'all' : next)
}

function toggleEngine(next: EngineFilter): void {
  set(engineFilter, read(engineFilter) === next ? 'all' : next)
}

function toggleBotState(next: BotStateFilter): void {
  set(botStateFilter, next === 'all' || read(botStateFilter) === next ? 'all' : next)
}

function toggleBot(botId: string): void {
  set(selectedBotId, read(selectedBotId) === botId ? null : botId)
}

function toggleItem(itemNumber: number): void {
  set(selectedItemNumber, read(selectedItemNumber) === itemNumber ? null : itemNumber)
}

async function requestOpenBot(bot: BotNode, chatId?: string | null): Promise<void> {
  const session = bot.activeWorkers.find((worker) => worker.kind === 'session')
  const resolvedChatId = chatId ?? session?.chatId ?? null
  const key = openBotKey(bot.id, resolvedChatId)
  if (read(openingAction) === key) return
  set(openingAction, key)
  try {
    const result = await plugin.request('action:open-bot', {
      botId: bot.id,
      botName: bot.name,
      folder: bot.folder,
      chatId: resolvedChatId,
      hostId: bot.hostId ?? session?.hostId ?? null
    })
    set(actionFeedback, result.ok ? null : openFailureFeedback('bot', result))
  } catch (cause) {
    set(actionFeedback, openErrorFeedback('bot', cause))
  } finally {
    if (read(openingAction) === key) set(openingAction, null)
  }
}

interface WorkspaceTarget {
  workspaceId: string
  label?: string
  branch?: string
  identityKey?: string
  hostId?: string
}

async function requestOpenWorkspace(target: WorkspaceTarget | undefined): Promise<void> {
  if (!target?.workspaceId) {
    set(actionFeedback, { message: 'Este item não tem workspace vinculado para abrir.' })
    return
  }
  const key = openWorkspaceKey(target.workspaceId)
  if (read(openingAction) === key) return
  set(openingAction, key)
  try {
    const result = await plugin.request('action:open-workspace', {
      workspaceId: target.workspaceId,
      identityKey: target.identityKey ?? null,
      branch: target.branch ?? null,
      hostId: target.hostId ?? null
    })
    set(actionFeedback, result.ok ? null : openFailureFeedback('workspace', result))
  } catch (cause) {
    set(actionFeedback, openErrorFeedback('workspace', cause))
  } finally {
    if (read(openingAction) === key) set(openingAction, null)
  }
}

function workspaceWorkerFor(item: TaskFlowItem, bot: BotNode | undefined): WorkerExecution | undefined {
  if (!bot) return undefined
  return (
    bot.activeWorkers.find((worker) => item.linkedDispatches.includes(worker.dispatchId)) ??
    bot.activeWorkers.find((worker) => worker.kind === 'session')
  )
}

/** Workspace ativo do worker ou o recuperado do próprio item (mesmo com worker encerrado). */
function workspaceTargetFor(
  item: TaskFlowItem,
  bot: BotNode | undefined
): WorkspaceTarget | undefined {
  const worker = workspaceWorkerFor(item, bot)
  if (worker?.workspaceId) {
    return {
      workspaceId: worker.workspaceId,
      label: worker.workspaceLabel,
      branch: worker.worktreeBranch,
      identityKey: worker.worktreeIdentityKey,
      hostId: worker.hostId
    }
  }
  if (item.linkedWorkspaceId) {
    return {
      workspaceId: item.linkedWorkspaceId,
      label: item.linkedWorkspaceLabel,
      branch: item.linkedWorkspaceBranch,
      identityKey: item.linkedWorkspaceIdentityKey,
      hostId: item.linkedWorkspaceHostId
    }
  }
  return undefined
}

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    set(actionFeedback, { message: 'Comando copiado.' })
  } catch {
    set(actionFeedback, { message: 'Não foi possível copiar; selecione o comando abaixo.', command: text })
  }
}

function clearFilters(): void {
  set(statusFilter, 'all')
  set(engineFilter, 'all')
  set(botStateFilter, 'all')
  set(selectedBotId, null)
  set(searchQuery, '')
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('snapshot', (payload) => apply(payload)))
  const hasDocument = typeof document !== 'undefined'
  const tick = (): void => {
    if (typeof document !== 'undefined' && document.hidden) return
    set(clockNow, Date.now())
  }
  let timer: ReturnType<typeof setInterval> | null = null
  const stopTicker = (): void => {
    if (timer !== null) clearInterval(timer)
    timer = null
  }
  const startTicker = (): void => {
    if (typeof document === 'undefined' || timer !== null || document.hidden) return
    timer = setInterval(tick, 15_000)
  }
  const onVisibility = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      stopTicker()
    } else {
      tick()
      startTicker()
    }
  }
  if (hasDocument) {
    document.addEventListener('visibilitychange', onVisibility)
    startTicker()
  }
  const dispose = (): void => {
    stopTicker()
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
  }
  ctx.subscriptions.push({ dispose })
  void load()
}

function initials(name: string): string {
  return (
    name
      .split(/[\s_-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || '?'
  )
}

function engineBadge(bot: BotNode): {
  tone: 'accent' | 'success' | 'neutral' | 'danger'
  label: string
} {
  if (bot.modelStatus === 'nonstandard') return { tone: 'danger', label: bot.modelLabel }
  if (bot.modelStatus === 'unspecified') return { tone: 'neutral', label: bot.modelLabel }
  if (bot.agent === 'antigravity') return { tone: 'accent', label: bot.modelLabel }
  if (bot.agent === 'opencode') return { tone: 'success', label: bot.modelLabel }
  return { tone: 'neutral', label: bot.modelLabel }
}

function statusTone(
  status: TaskFlowItem['status']
): 'warning' | 'accent' | 'success' | 'danger' | 'neutral' {
  if (status === 'needs-you') return 'warning'
  if (status === 'in-progress') return 'success'
  if (status === 'reviewing') return 'accent'
  if (status === 'done') return 'success'
  if (status === 'blocked') return 'danger'
  return 'neutral'
}

function statusLabel(status: TaskFlowItem['status']): string {
  return taskStatusLabel(status)
}

function statusIcon(status: TaskFlowItem['status']): IconName {
  if (status === 'needs-you') return 'warning'
  if (status === 'blocked') return 'error'
  if (status === 'done') return 'check'
  if (status === 'in-progress' || status === 'reviewing') return 'activity'
  if (status === 'waiting') return 'pause'
  return 'flag'
}

function matchesSearch(query: string, ...fields: (string | number | undefined)[]): boolean {
  if (!query) return true
  const haystack = fields
    .filter((v) => v !== undefined && v !== null)
    .map((v) => String(v).toLowerCase())
    .join(' ')
  return haystack.includes(query)
}

function ItemDetailsCard({
  item,
  ownerBot
}: {
  item: TaskFlowItem
  ownerBot: BotNode | undefined
}) {
  const workspaceTarget = workspaceTargetFor(item, ownerBot)
  const opening = read(openingAction)
  const botOpening = ownerBot ? opening === openBotKey(ownerBot.id, item.chatId ?? null) : false
  const workspaceOpening = workspaceTarget
    ? opening === openWorkspaceKey(workspaceTarget.workspaceId)
    : false
  return (
    <Card
      title={`Item #${item.number} · ${item.title}`}
      description={`${item.ownerBotName}${ownerBot ? ` · ${engineBadge(ownerBot).label}` : ''}`}
    >
      <Stack gap="sm">
        <Row gap="xs" wrap align="center" justify="between">
          <Row gap="xs" wrap>
            <Badge tone={statusTone(item.status)}>{statusLabel(item.status)}</Badge>
            <Badge tone="neutral">Estágio: {stageLongLabel(item.currentStage)}</Badge>
          </Row>
          <Button
            size="xs"
            variant="ghost"
            icon="close"
            onPress={() => set(selectedItemNumber, null)}
          >
            Fechar
          </Button>
        </Row>

        <Progress label={`Progresso (${item.progressPct}%)`} value={item.progressPct} />

        <Stack gap="xs">
          <Text size="xs" weight="semibold">
            Próximo passo
          </Text>
          <Text size="sm">{formatUtcTimesToBrasilia(item.nextStepLabel, item.updatedAtMs)}</Text>
        </Stack>

        {item.question ? (
          <Stack gap="xs">
            <Text size="xs" weight="semibold" tone="warning">
              Pergunta para o Athos
            </Text>
            <Text size="sm">{formatUtcTimesToBrasilia(item.question, item.updatedAtMs)}</Text>
          </Stack>
        ) : null}

        {item.waitText ? (
          <Stack gap="xs">
            <Text size="xs" weight="semibold" muted>
              Aguardando
            </Text>
            <Text size="sm" muted>
              {formatUtcTimesToBrasilia(item.waitText, item.updatedAtMs)}
            </Text>
          </Stack>
        ) : null}

        {item.description ? (
          <Stack gap="xs">
            <Text size="xs" weight="semibold" muted>
              Descrição
            </Text>
            <Text size="sm">{item.description}</Text>
          </Stack>
        ) : null}

        {item.doneMeans ? (
          <Stack gap="xs">
            <Text size="xs" weight="semibold" muted>
              Pronto quando
            </Text>
            <Text size="sm">{item.doneMeans}</Text>
          </Stack>
        ) : null}

        {item.assigneeBotName ? (
          <Row gap="xs" align="center" wrap>
            <Text size="xs" muted>
              Atribuído a:
            </Text>
            <Badge tone="neutral">{item.assigneeBotName}</Badge>
          </Row>
        ) : null}

        {item.snoozedUntilMs ? (
          <Row gap="xs" align="center" wrap>
            <Text size="xs" muted>
              Soneca até:
            </Text>
            <Text size="xs">{formatBrasiliaDateTime(item.snoozedUntilMs)}</Text>
          </Row>
        ) : null}

        {item.linkedDispatches.length > 0 ? (
          <Row gap="xs" wrap align="center">
            <Text size="xs" muted>
              Dispatches:
            </Text>
            {item.linkedDispatches.map((id) => (
              <Code key={id}>{id}</Code>
            ))}
          </Row>
        ) : null}

        {item.linkedPrUrl || item.linkedPrNumber != null ? (
          <Row gap="xs" align="center" wrap>
            <Text size="xs" muted>
              Pull Request:
            </Text>
            {item.linkedPrUrl ? (
              <Link
                href={item.linkedPrUrl}
                onPress={() => {
                  if (item.linkedPrUrl) void shell.openExternal(item.linkedPrUrl).catch(() => undefined)
                }}
              >
                {prLabelForItem(item) || `PR #${item.linkedPrNumber ?? ''}`}
              </Link>
            ) : (
              <Text size="xs">{prLabelForItem(item)}</Text>
            )}
            {item.linkedPrChecks ? (
              <Badge tone="neutral">checks: {item.linkedPrChecks}</Badge>
            ) : null}
          </Row>
        ) : null}

        {item.linkedIssueUrl ? (
          <Row gap="xs" align="center">
            <Text size="xs" muted>
              Issue:
            </Text>
            <Link
              href={item.linkedIssueUrl}
              onPress={() => {
                if (item.linkedIssueUrl)
                  void shell.openExternal(item.linkedIssueUrl).catch(() => undefined)
              }}
            >
              {item.linkedIssueUrl}
            </Link>
          </Row>
        ) : null}

        <Row gap="xs" wrap align="center">
          {ownerBot ? (
            <Button
              size="xs"
              variant="outline"
              icon="bot"
              disabled={botOpening}
              onPress={() => void requestOpenBot(ownerBot, item.chatId ?? null)}
            >
              {botOpening
                ? 'Abrindo…'
                : item.chatId
                  ? 'Abrir Chat do Item'
                  : 'Abrir Home / Chat'}
            </Button>
          ) : null}
          {workspaceTarget ? (
            <Button
              size="xs"
              variant="outline"
              icon="branch"
              disabled={workspaceOpening}
              onPress={() => void requestOpenWorkspace(workspaceTarget)}
            >
              {workspaceOpening
                ? 'Abrindo…'
                : workspaceTarget.label
                  ? `Ir para Workspace (${workspaceTarget.label})`
                  : 'Ir para Workspace'}
            </Button>
          ) : null}
        </Row>

        <Text size="xs" muted>
          Atualizado em {formatBrasiliaDateTime(item.updatedAtMs)}
        </Text>
      </Stack>
    </Card>
  )
}

function SnapshotView({ snap }: { snap: TelemetrySnapshot }) {
  const curStatus = read(statusFilter)
  const curEngine = read(engineFilter)
  const curBotState = read(botStateFilter)
  const curBotId = read(selectedBotId)
  const curItemNum = read(selectedItemNumber)
  const query = read(searchQuery).trim().toLowerCase()
  const isRefreshing = read(refreshing)
  const feedback = read(actionFeedback)
  const opening = read(openingAction)
  read(clockNow)
  const now = Math.max(Date.now(), snap.generatedAtMs)

  const orderedBots = applyBotOrder(snap.bots, loadSavedBotOrder())
  const botById = new Map(orderedBots.map((bot) => [bot.id, bot]))
  const selectedBot = curBotId ? botById.get(curBotId) : undefined

  const scopedBots = orderedBots.filter((bot) => {
    if (curEngine !== 'all' && bot.agent !== curEngine) return false
    if (curStatus === 'needs-you' && bot.needsYouCount === 0) return false
    if (
      curStatus === 'in-progress' &&
      bot.liveState !== 'working' &&
      bot.liveState !== 'reviewing' &&
      !bot.activeWorkers.some((worker) => worker.state === 'working')
    ) {
      return false
    }
    if (curStatus === 'waiting' && bot.liveState !== 'waiting') return false
    if (curStatus === 'local' || curStatus === 'ssh') {
      const kind = curStatus
      const hasHost =
        botHostKind(bot) === kind ||
        bot.activeWorkers.some(
          (worker) => worker.state === 'working' && workerHostKind(worker) === kind
        )
      if (!hasHost) return false
    }
    if (!matchesSearch(query, bot.name, bot.roleLabel, bot.modelLabel)) return false
    return true
  })

  const botCounts = countBotStateFilters(scopedBots, snap.items)
  const filteredBots = filterBotsByState(scopedBots, snap.items, curBotState)
  const selectedBotHidden = Boolean(
    selectedBot && !filteredBots.some((bot) => bot.id === selectedBot.id)
  )

  const filteredItems = snap.items.filter((item) => {
    const owner = botById.get(item.ownerBotId)
    if (curBotId && item.ownerBotId !== curBotId) return false
    if (curEngine !== 'all' && owner?.agent !== curEngine) return false
    if (curStatus === 'needs-you' && item.status !== 'needs-you') return false
    if (curStatus === 'in-progress' && item.status !== 'in-progress' && item.status !== 'reviewing') {
      return false
    }
    if (curStatus === 'waiting' && item.status !== 'waiting') return false
    if (curStatus === 'local' || curStatus === 'ssh') {
      const kind = curStatus
      const hasHost =
        (owner ? botHostKind(owner) === kind : false) ||
        Boolean(item.linkedWorkspaceHostId && hostKindOf(undefined, item.linkedWorkspaceHostId) === kind) ||
        Boolean(
          owner?.activeWorkers.some(
            (worker) => worker.state === 'working' && workerHostKind(worker) === kind
          )
        )
      if (!hasHost) return false
    }
    if (
      !matchesSearch(
        query,
        item.number,
        item.title,
        item.ownerBotName,
        item.nextStepLabel,
        item.question,
        item.waitText
      )
    ) {
      return false
    }
    return true
  })

  const allWorkers = snap.bots.flatMap((bot) => bot.activeWorkers)
  const filteredWorkers = allWorkers.filter((worker) => {
    if (worker.state !== 'working') return false
    if (curBotId && worker.parentBotId !== curBotId) return false
    if (curEngine !== 'all' && worker.agent !== curEngine) return false
    if ((curStatus === 'local' || curStatus === 'ssh') && workerHostKind(worker) !== curStatus) {
      return false
    }
    if (!matchesSearch(query, worker.dispatchId, worker.parentBotName, worker.workspaceLabel, worker.modelLabel)) {
      return false
    }
    return true
  })

  const needs = filteredItems.filter((item) => item.status === 'needs-you')
  const selectedItemObj =
    curItemNum === null ? undefined : snap.items.find((item) => item.number === curItemNum)
  const anyFilter =
    curStatus !== 'all' ||
    curEngine !== 'all' ||
    curBotState !== 'all' ||
    curBotId !== null ||
    query !== ''

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading level={2}>Team Flow — Status</Heading>
        <Row gap="xs" align="center">
          <Badge tone={snap.summary.needsYou > 0 ? 'warning' : filteredWorkers.length > 0 ? 'accent' : 'neutral'}>
            {snap.summary.needsYou} pendência(s)
          </Badge>
          <IconButton
            icon="refresh"
            label="Atualizar snapshot"
            tooltip="Atualizar snapshot agora"
            size="xs"
            variant="outline"
            disabled={isRefreshing}
            onPress={() => void refreshNow()}
          />
        </Row>
      </Row>

      {selectedBot ? (
        <Row justify="between" align="center" wrap gap="xs">
          <Badge tone="accent">Filtrando por {selectedBot.name}</Badge>
          <Button size="xs" variant="ghost" icon="close" onPress={() => set(selectedBotId, null)}>
            Limpar filtro
          </Button>
        </Row>
      ) : null}

      <Row gap="xs" wrap>
        <Button
          size="xs"
          variant={curStatus === 'all' ? 'solid' : 'outline'}
          onPress={() => set(statusFilter, 'all')}
        >
          Todos ({snap.items.length})
        </Button>
        <Button
          size="xs"
          tone="warning"
          variant={curStatus === 'needs-you' ? 'solid' : 'outline'}
          onPress={() => toggleStatus('needs-you')}
        >
          Needs you: {snap.summary.needsYou}
        </Button>
        <Button
          size="xs"
          tone="accent"
          variant={curStatus === 'in-progress' ? 'solid' : 'outline'}
          onPress={() => toggleStatus('in-progress')}
        >
          Em execução: {snap.summary.inProgress}
        </Button>
        <Button
          size="xs"
          variant={curStatus === 'waiting' ? 'solid' : 'outline'}
          onPress={() => toggleStatus('waiting')}
        >
          Aguardando: {snap.summary.waiting}
        </Button>
        <Button
          size="xs"
          tone="success"
          variant={curStatus === 'local' ? 'solid' : 'outline'}
          onPress={() => toggleStatus('local')}
        >
          Local: {snap.summary.activeWorkersLocal}
        </Button>
        <Button
          size="xs"
          variant={curStatus === 'ssh' ? 'solid' : 'outline'}
          onPress={() => toggleStatus('ssh')}
        >
          SSH: {snap.summary.activeWorkersSsh}
        </Button>
      </Row>

      <Row gap="xs" wrap align="center">
        <Button
          size="xs"
          variant={curEngine === 'all' ? 'solid' : 'ghost'}
          onPress={() => set(engineFilter, 'all')}
        >
          Motores: Todos
        </Button>
        <Button
          size="xs"
          tone="accent"
          variant={curEngine === 'antigravity' ? 'solid' : 'ghost'}
          onPress={() => toggleEngine('antigravity')}
        >
          Antigravity
        </Button>
        <Button
          size="xs"
          tone="success"
          variant={curEngine === 'opencode' ? 'solid' : 'ghost'}
          onPress={() => toggleEngine('opencode')}
        >
          OpenCode Go
        </Button>
        {anyFilter ? (
          <Button size="xs" variant="ghost" icon="close" onPress={clearFilters}>
            Limpar filtros
          </Button>
        ) : null}
      </Row>

      <Input
        type="search"
        label="Filtrar tarefas e bots"
        labelHidden
        placeholder="Filtrar por bot, #item, tarefa ou branch..."
        value={read(searchQuery)}
        onChange={(value) => set(searchQuery, value)}
      />

      <Progress
        label="Itens abertos ativos"
        value={
          snap.items.length === 0
            ? 0
            : Math.round(
                (100 * (snap.summary.inProgress + snap.summary.needsYou + snap.summary.waiting)) /
                  snap.items.length
              )
        }
      />

      {selectedItemObj ? (
        <ItemDetailsCard
          item={selectedItemObj}
          ownerBot={botById.get(selectedItemObj.ownerBotId)}
        />
      ) : null}

      {feedback ? (
        <Card title="Ação">
          <Stack gap="xs">
            <Text size="sm">{feedback.message}</Text>
            {feedback.command ? <Code block>{feedback.command}</Code> : null}
            <Row gap="xs" wrap>
              {feedback.command ? (
                <Button
                  size="xs"
                  variant="outline"
                  icon="copy"
                  onPress={() => void copyText(feedback.command as string)}
                >
                  Copiar comando
                </Button>
              ) : null}
              <Button size="xs" variant="ghost" icon="close" onPress={() => set(actionFeedback, null)}>
                Fechar
              </Button>
            </Row>
          </Stack>
        </Card>
      ) : null}

      <Card title={`Depende de você (${needs.length})`}>
        {needs.length === 0 ? (
          <Text muted size="sm">
            Nenhuma pendência humana neste filtro.
          </Text>
        ) : (
          <List label="Pendências humanas">
            {needs.slice(0, 8).map((item) => (
              <ListItem
                key={item.number}
                icon="warning"
                current={curItemNum === item.number}
                title={`#${item.number} ${item.title}`}
                description={`${item.ownerBotName} · ${item.question ?? item.waitText ?? item.nextStepLabel}${
                  item.doneMeans ? ` · Pronto quando: ${item.doneMeans}` : ''
                }${item.assigneeBotName ? ` · Atribuído a: ${item.assigneeBotName}` : ''}`}
                onPress={() => toggleItem(item.number)}
              />
            ))}
          </List>
        )}
      </Card>

      <Card title={`Itens no fluxo (${filteredItems.length})`}>
        {filteredItems.length === 0 ? (
          <Text muted size="sm">
            Nenhum item corresponde aos filtros ativos.
          </Text>
        ) : (
          <List label="Itens no fluxo">
            {filteredItems.slice(0, 14).map((item) => {
              const workspaceTarget = workspaceTargetFor(item, botById.get(item.ownerBotId))
              return (
                <ListItem
                  key={item.number}
                  icon={statusIcon(item.status)}
                  current={curItemNum === item.number}
                  title={`#${item.number} ${item.title}`}
                  description={`${item.ownerBotName} · ${statusLabel(item.status)} (${item.progressPct}%) · ${item.nextStepLabel} · aberto ${relativeAgo(item.createdAtMs ?? item.updatedAtMs, now)}`}
                >
                  <Row gap="xs" wrap>
                    <Button
                      size="xs"
                      variant="ghost"
                      icon="filter"
                      onPress={() => toggleItem(item.number)}
                    >
                      Detalhes
                    </Button>
                    {workspaceTarget ? (
                      <Button
                        size="xs"
                        variant="outline"
                        icon="branch"
                        disabled={opening === openWorkspaceKey(workspaceTarget.workspaceId)}
                        onPress={() => void requestOpenWorkspace(workspaceTarget)}
                      >
                        {opening === openWorkspaceKey(workspaceTarget.workspaceId)
                          ? 'Abrindo…'
                          : workspaceTarget.label
                            ? `Ir para Workspace (${workspaceTarget.label})`
                            : 'Ir para Workspace'}
                      </Button>
                    ) : null}
                  </Row>
                </ListItem>
              )
            })}
          </List>
        )}
      </Card>

      <Card title={`Workers ativos (${filteredWorkers.length})`}>
        {filteredWorkers.length === 0 ? (
          <Text muted size="sm">
            Nenhum worker ativo neste filtro.
          </Text>
        ) : (
          <List label="Workers ativos">
            {filteredWorkers.slice(0, 8).map((worker: WorkerExecution) => (
              <ListItem
                key={worker.dispatchId}
                icon="bot"
                current={curBotId === worker.parentBotId}
                title={`${worker.kind === 'session' ? `💬 ${worker.title ?? 'Sessão viva'}` : worker.dispatchId} · ${worker.parentBotName}`}
                description={`${worker.modelLabel} · ${worker.host}${worker.hostDetail ? ` (${worker.hostDetail})` : ''} · ${worker.workspaceLabel}${
                  worker.progressHint ? ` · ${worker.progressHint}` : ''
                }`}
              >
                <Row gap="xs" wrap>
                  {worker.modelStatus === 'nonstandard' ? (
                    <Badge tone="danger">⚠ Modelo fora do padrão</Badge>
                  ) : null}
                  {worker.modelStatus === 'unspecified' ? (
                    <Badge tone="neutral">Modelo padrão (não especificado)</Badge>
                  ) : null}
                  {workerAttention(worker) === 'permission' ? (
                    <Badge tone="danger">🔐 Permissão</Badge>
                  ) : null}
                  {workerAttention(worker) === 'credit' ? (
                    <Badge tone="danger">💳 Sem crédito</Badge>
                  ) : null}
                  {workerAttention(worker) === 'error' ? <Badge tone="danger">⚠ Erro</Badge> : null}
                  {worker.failureSummary ? (
                    <Text size="xs" muted>
                      {worker.failureSummary}
                    </Text>
                  ) : null}
                  {worker.interrupted ? <Badge tone="warning">Interrompido</Badge> : null}
                  {(worker.attentionCategories ?? []).map((category) => (
                    <Badge key={category} tone="neutral">
                      {category}
                    </Badge>
                  ))}
                  <Button
                    size="xs"
                    variant="ghost"
                    icon="filter"
                    onPress={() => toggleBot(worker.parentBotId)}
                  >
                    Filtrar bot
                  </Button>
                  {worker.workspaceId ? (
                    <Button
                      size="xs"
                      variant="outline"
                      icon="branch"
                      disabled={opening === openWorkspaceKey(worker.workspaceId)}
                      onPress={() =>
                        void requestOpenWorkspace({
                          workspaceId: worker.workspaceId as string,
                          label: worker.workspaceLabel,
                          branch: worker.worktreeBranch,
                          identityKey: worker.worktreeIdentityKey,
                          hostId: worker.hostId
                        })
                      }
                    >
                      {opening === openWorkspaceKey(worker.workspaceId)
                        ? 'Abrindo…'
                        : worker.workspaceLabel && worker.workspaceLabel !== '—'
                          ? `Ir para Workspace (${worker.workspaceLabel})`
                          : 'Ir para Workspace'}
                    </Button>
                  ) : null}
                </Row>
                {worker.toolName || worker.lastMessage || (worker.children?.length ?? 0) > 0 ? (
                  <Collapsible
                    title="Detalhes da execução"
                    defaultOpen={workerAttention(worker) !== 'ok'}
                  >
                    <Stack gap="xs">
                      {worker.toolName ? (
                        <Row gap="xs" align="center" wrap>
                          <Text size="xs" muted>
                            Ferramenta:
                          </Text>
                          <Code>{`${worker.toolName}${worker.toolInput ? `: ${worker.toolInput}` : ''}`}</Code>
                        </Row>
                      ) : null}
                      {worker.lastMessage ? (
                        <Text size="xs" muted>
                          {worker.lastMessage}
                        </Text>
                      ) : null}
                      {(worker.children ?? []).map((child) => (
                        <Row key={child.id} gap="xs" align="center" wrap>
                          <Badge tone="neutral">{child.agent}</Badge>
                          <Text size="xs">
                            {child.name} · {child.state}
                          </Text>
                          {child.toolName ? <Code>{child.toolName}</Code> : null}
                        </Row>
                      ))}
                    </Stack>
                  </Collapsible>
                ) : null}
              </ListItem>
            ))}
          </List>
        )}
      </Card>

      <Card
        title={`Bots do time (${filteredBots.length} de ${snap.bots.length})`}
        description="Filtre por estado do bot ou clique em Filtrar para focar seus itens e workers"
      >
        <Stack gap="sm">
          <Row gap="xs" wrap>
            <Button
              size="xs"
              variant={curBotState === 'all' ? 'solid' : 'outline'}
              onPress={() => toggleBotState('all')}
            >
              Todos ({botCounts.all})
            </Button>
            <Button
              size="xs"
              tone="accent"
              variant={curBotState === 'working' ? 'solid' : 'outline'}
              onPress={() => toggleBotState('working')}
            >
              Trabalhando ({botCounts.working})
            </Button>
            <Button
              size="xs"
              tone="warning"
              variant={curBotState === 'waiting-review' ? 'solid' : 'outline'}
              onPress={() => toggleBotState('waiting-review')}
            >
              Aguardando revisão ({botCounts['waiting-review']})
            </Button>
            <Button
              size="xs"
              variant={curBotState === 'non-idle' ? 'solid' : 'outline'}
              onPress={() => toggleBotState('non-idle')}
            >
              Não ociosos ({botCounts['non-idle']})
            </Button>
          </Row>

          {selectedBotHidden && selectedBot ? (
            <Row justify="between" align="center" wrap gap="xs">
              <Text size="xs" tone="warning">
                Bot selecionado ({selectedBot.name}) está oculto pelo filtro atual.
              </Text>
              <Row gap="xs">
                <Button size="xs" variant="ghost" onPress={() => set(selectedBotId, null)}>
                  Limpar seleção
                </Button>
                <Button size="xs" variant="outline" onPress={() => set(botStateFilter, 'all')}>
                  Mostrar todos os bots
                </Button>
              </Row>
            </Row>
          ) : null}

          {filteredBots.length === 0 ? (
            <Text muted size="sm">
              Nenhum bot corresponde aos filtros ativos.
            </Text>
          ) : (
            <List label="Bots">
              {filteredBots.slice(0, 14).map((bot) => {
                const engine = engineBadge(bot)
                const liveSession = bot.activeWorkers.find((worker) => worker.kind === 'session')
                const attentionKinds = new Set(
                  bot.activeWorkers
                    .map(workerAttention)
                    .filter((kind) => kind !== 'ok')
                )
                const hostKind = botHostKind(bot)
                return (
                  <ListItem
                    key={bot.id}
                    icon="agent"
                    current={curBotId === bot.id}
                    title={`${initials(bot.name)} · ${bot.name}`}
                    description={`${bot.roleLabel} · ${engine.label}${hostKind ? ` · ${hostKind === 'ssh' ? 'SSH' : 'Local'}` : ''}${bot.hostDetail ? ` (${bot.hostDetail})` : ''} · ${bot.openItemsCount} aberto(s)${
                      bot.needsYouCount > 0 ? ` · ${bot.needsYouCount} Needs you` : ''
                    }${liveSession ? ` · ● ${liveSession.title ?? 'sessão viva'}` : ''}`}
                  >
                    <Row gap="xs" wrap>
                      <Badge tone={engine.tone}>{engine.label}</Badge>
                      {bot.modelStatus === 'nonstandard' ? (
                        <Badge tone="danger">⚠ Modelo fora do padrão</Badge>
                      ) : null}
                      {bot.modelStatus === 'unspecified' ? (
                        <Badge tone="neutral">Modelo padrão (não especificado)</Badge>
                      ) : null}
                      {bot.needsYouCount > 0 ? (
                        <Badge tone="warning">{bot.needsYouCount} Needs you</Badge>
                      ) : null}
                      {attentionKinds.has('permission') ? (
                        <Badge tone="danger">🔐 Permissão</Badge>
                      ) : null}
                      {attentionKinds.has('credit') ? (
                        <Badge tone="danger">💳 Sem crédito</Badge>
                      ) : null}
                      {attentionKinds.has('error') ? <Badge tone="danger">⚠ Erro</Badge> : null}
                      {attentionKinds.size === 0 &&
                      bot.activeWorkers.some((worker) => worker.state === 'working') ? (
                        <Badge tone="accent">● Executando</Badge>
                      ) : null}
                      {bot.paused === true ? <Badge tone="neutral">⏸ Pausado</Badge> : null}
                      {(bot.linked ?? []).map((name) => (
                        <Badge key={name} tone="neutral">
                          {name}
                        </Badge>
                      ))}
                      <Button
                        size="xs"
                        variant="ghost"
                        icon="filter"
                        onPress={() => toggleBot(bot.id)}
                      >
                        Filtrar
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        icon="bot"
                        disabled={opening === openBotKey(bot.id, liveSession?.chatId ?? null)}
                        onPress={() => void requestOpenBot(bot)}
                      >
                        {opening === openBotKey(bot.id, liveSession?.chatId ?? null)
                          ? 'Abrindo…'
                          : `Abrir Home${liveSession?.chatId ? ' / Chat' : ''}`}
                      </Button>
                    </Row>
                  </ListItem>
                )
              })}
            </List>
          )}
        </Stack>
      </Card>

      {snap.diagnostics ? (
        <Text muted size="xs">
          {snap.diagnostics}
        </Text>
      ) : null}

      <Text muted size="xs">
        Somente leitura · atualizado em {formatBrasiliaDateTime(snap.generatedAtMs)}
      </Text>
    </Stack>
  )
}

export default function Panel() {
  const snap = read(snapshot)
  const err = read(error)
  if (read(loading) && snap === null && err === null) {
    return (
      <Box padding="md">
        <Spinner label="Carregando o Team Flow Cockpit" />
      </Box>
    )
  }
  if (err !== null) {
    return (
      <Box padding="sm">
        <EmptyState
          icon="warning"
          title="Não foi possível carregar o snapshot"
          description={err}
        />
      </Box>
    )
  }
  if (snap === null) {
    return (
      <Box padding="sm">
        <EmptyState icon="activity" title="Sem dados" description="Nenhum snapshot recebido." />
      </Box>
    )
  }
  return <SnapshotView snap={snap} />
}

export { statusTone }
