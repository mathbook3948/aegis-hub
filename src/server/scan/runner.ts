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
  resolveLlm(): ResolvedLlm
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

  start(target: Target): Scan {
    const llm = this.options.resolveLlm()
    if (this.store.listScans(target.id).some((s) => s.status === 'queued' || s.status === 'running')) {
      throw new Error(`a scan of ${target.value} is already running`)
    }
    const scan = this.store.createScan(target.id)
    const goalId = this.store.addNode(scan.id, {
      kind: 'goal',
      state: 'open',
      title: `Find vulnerabilities on ${target.host}`
    })
    for (const checklist of checklists) {
      const intentId = this.store.addNode(scan.id, {
        kind: 'intent',
        state: 'open',
        title: checklist.title,
        detail: checklist.body,
        payload: { checklist: checklist.id }
      })
      this.store.link(goalId, 'spawns', intentId)
    }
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
    const guard = new Guard(guardPolicy(target))
    this.store.markRunning(scanId)
    this.options.onUpdate(scanId, 'running')
    try {
      for (let intent = this.store.openIntents(scanId)[0]; intent; intent = this.store.openIntents(scanId)[0]) {
        if (controller.signal.aborted) break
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
        if (result.kind === 'finished')
          this.store.setNodeState(intent.id, 'done', `${intent.detail}\n\nResult: ${result.summary}`)
        else this.store.setNodeState(intent.id, 'blocked', `${intent.detail}\n\nStopped: ${result.reason}`)
        this.options.onUpdate(scanId, 'running')
      }
      const status = controller.signal.aborted ? stoppedStatus(controller.signal.reason) : 'done'
      this.store.setNodeState(goalId, status === 'done' ? 'met' : 'abandoned')
      this.store.finish(scanId, status, status === 'done' ? null : String(controller.signal.reason))
      this.options.onUpdate(scanId, status)
    } catch (error) {
      this.store.setNodeState(goalId, 'abandoned')
      this.store.finish(scanId, 'failed', error instanceof Error ? error.message : String(error))
      this.options.onUpdate(scanId, 'failed')
    } finally {
      clearTimeout(timer)
      this.running.delete(scanId)
    }
  }
}

function stoppedStatus(reason: unknown): 'cancelled' | 'failed' {
  return reason === 'cancelled by the user' ? 'cancelled' : 'failed'
}
