import type { Scan, ScanStatus, Target } from '@shared/api'
import { checklists } from '../checklists'
import type { AegisDb } from '../db'
import { Guard } from '../guard/guard'
import type { ResolvedLlm } from '../llm'
import { guardPolicy } from '../targets'
import type { Fetch } from '../tools/curl'
import { ScanStore } from './store'
import { runWorker } from './worker'

export interface ScanRunnerOptions {
  resolveLlm(): Promise<ResolvedLlm>
  onUpdate(scanId: number, status: ScanStatus): void
  fetchImpl?: Fetch
  maxTurns?: number
  timeLimitMs?: number
}

const DEFAULT_MAX_TURNS = 40
const DEFAULT_TIME_LIMIT_MS = 60 * 60 * 1000

export class ScanRunner {
  readonly store: ScanStore
  private readonly running = new Map<number, AbortController>()

  constructor(
    db: AegisDb,
    private readonly options: ScanRunnerOptions
  ) {
    this.store = new ScanStore(db)
    this.store.failInterrupted()
  }

  async start(target: Target): Promise<Scan> {
    const llm = await this.options.resolveLlm()
    if (!this.store.targetExists(target.id)) throw new Error(`${target.value} was removed`)
    if (this.store.isActive(target.id)) throw new Error(`a scan of ${target.value} is already running`)
    const { scan, goalId } = this.store.transaction(() => {
      const created = this.store.createScan(target.id)
      const goal = this.store.addNode(created.id, {
        kind: 'goal',
        state: 'open',
        title: `Find vulnerabilities on ${target.host}`
      })
      for (const checklist of checklists) {
        const intentId = this.store.addNode(created.id, {
          kind: 'intent',
          state: 'open',
          title: checklist.title,
          detail: checklist.body,
          payload: { checklist: checklist.id }
        })
        this.store.link(goal, 'spawns', intentId)
      }
      return { scan: created, goalId: goal }
    })
    const controller = new AbortController()
    this.running.set(scan.id, controller)
    void this.run(scan.id, goalId, target, llm, controller)
    return scan
  }

  cancel(scanId: number): boolean {
    const controller = this.running.get(scanId)
    if (!controller) return false
    controller.abort('cancelled by the user')
    return true
  }

  async idle(): Promise<void> {
    while (this.running.size > 0) await new Promise((resolve) => setTimeout(resolve, 10))
  }

  private async run(
    scanId: number,
    goalId: number,
    target: Target,
    llm: ResolvedLlm,
    controller: AbortController
  ): Promise<void> {
    const timer = setTimeout(
      () => controller.abort('the scan time limit was reached'),
      this.options.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS
    )
    let current: number | null = null
    let finished = 0
    let lastStop: string | null = null
    try {
      const guard = new Guard(guardPolicy(target))
      this.store.markRunning(scanId)
      this.options.onUpdate(scanId, 'running')
      for (let intent = this.store.openIntents(scanId)[0]; intent; intent = this.store.openIntents(scanId)[0]) {
        if (controller.signal.aborted) break
        current = intent.id
        this.store.setNodeState(intent.id, 'running')
        this.options.onUpdate(scanId, 'running')
        const result = await runWorker({
          llm,
          host: target.host,
          intent,
          maxTurns: this.options.maxTurns ?? DEFAULT_MAX_TURNS,
          signal: controller.signal,
          context: {
            store: this.store,
            guard,
            scanId,
            intentId: intent.id,
            fetchImpl: this.options.fetchImpl,
            onBudgetExhausted: () => controller.abort('the request budget is used up')
          }
        })
        if (result.kind === 'finished') {
          finished += 1
          this.store.setNodeState(intent.id, 'done', `${intent.detail}\n\nResult: ${result.summary}`)
        } else {
          lastStop = result.reason
          this.store.setNodeState(intent.id, 'blocked', `${intent.detail}\n\nStopped: ${result.reason}`)
        }
        current = null
        this.options.onUpdate(scanId, 'running')
      }
      const [status, error] = outcomeOf(controller.signal, finished, lastStop)
      this.store.setNodeState(goalId, status === 'done' ? 'met' : 'abandoned')
      this.store.finish(scanId, status, error)
      this.options.onUpdate(scanId, status)
    } catch (error) {
      if (current !== null) this.store.setNodeState(current, 'blocked')
      this.store.setNodeState(goalId, 'abandoned')
      this.store.finish(scanId, 'failed', error instanceof Error ? error.message : String(error))
      this.options.onUpdate(scanId, 'failed')
    } finally {
      clearTimeout(timer)
      this.running.delete(scanId)
    }
  }
}

function outcomeOf(
  signal: AbortSignal,
  finished: number,
  lastStop: string | null
): ['done' | 'cancelled' | 'failed', string | null] {
  if (signal.aborted) {
    const reason = String(signal.reason)
    return [reason === 'cancelled by the user' ? 'cancelled' : 'failed', reason]
  }
  if (finished === 0) return ['failed', `no checklist finished: ${lastStop ?? 'nothing ran'}`]
  return ['done', null]
}
