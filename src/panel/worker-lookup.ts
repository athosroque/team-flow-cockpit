import { type BotNode, type TaskFlowItem, type WorkerExecution } from '../types'
import { panelState } from './state'

export function findActiveWorkerForDispatch(
  dispatchId: string,
  ownerBot: BotNode | undefined
): WorkerExecution | undefined {
  const direct = ownerBot?.activeWorkers.find(
    (worker) => worker.kind !== 'session' && worker.dispatchId === dispatchId
  )
  if (direct) return direct
  for (const bot of panelState.snapshot?.bots ?? []) {
    if (bot.id === ownerBot?.id) continue
    const found = bot.activeWorkers.find(
      (worker) => worker.kind !== 'session' && worker.dispatchId === dispatchId
    )
    if (found) return found
  }
  return undefined
}

export function itemDispatchIds(item: TaskFlowItem): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  const add = (value: string | null | undefined): void => {
    const clean = (value ?? '').trim()
    if (!clean || seen.has(clean)) return
    seen.add(clean)
    ids.push(clean)
  }
  for (const id of item.linkedDispatches ?? []) add(id)
  for (const node of item.timelineNodes ?? []) {
    if (node.kind === 'worker') add(node.dispatchId)
  }
  for (const id of Object.keys(item.usage?.dispatches ?? {})) add(id)
  for (const session of item.usage?.delegatedSessions ?? []) {
    for (const id of session.workerDispatchIds ?? []) add(id)
  }
  return ids
}

export function findActiveWorkerForItem(
  item: TaskFlowItem,
  ownerBot: BotNode | undefined
): WorkerExecution | undefined {
  for (const dispatchId of itemDispatchIds(item)) {
    const worker = findActiveWorkerForDispatch(dispatchId, ownerBot)
    if (worker) return worker
  }
  return undefined
}
