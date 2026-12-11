import {
  type AgentActivity,
  MAX_MESSAGE_LENGTH,
  MAX_MESSAGES_PER_CHECK,
  type OwnerMessage,
  type Scan,
  type ScanNode,
  type ScanStatus,
  type Target
} from '@shared/api'
import { checklists } from '../checklists'
import type { AegisDb } from '../db'
import { Guard } from '../guard/guard'
import type { ScanModels } from '../llm'
import { getTarget, guardPolicy } from '../targets'
import type { Fetch } from '../tools/curl'
import type { PortProbe } from '../tools/nmap'
import type { TlsProbe } from '../tools/sslscan'
import type { Browse } from '../browser'
import { ActivityBoard } from './activity'
import { type PlannerTodo, runPlanner, snapshot } from './planner'
import { type InterruptedRun, ScanStore } from './store'
import { addVerifyIntent, type FindingToVerify, verifiesOf } from './verify'
import { resumeSection, runWorker, type WorkerNote, type WorkerResult } from './worker'
import type { AppMessage, IntentOutcome } from '@shared/api'
import { AppError, englishText, toAppMessage } from '@shared/i18n/errors'
import type { Locale } from '@shared/i18n/locale'
import { message } from '@shared/i18n/messages'

export interface ScanRunnerOptions {
  resolveLlm(): Promise<ScanModels>
  onUpdate(scanId: number, status: ScanStatus): void
  onActivity?(scanId: number, agents: AgentActivity[]): void
  onMessage?(scanId: number): void
  fetchImpl?: Fetch
  portProbe?: PortProbe
  tlsProbe?: TlsProbe
  browse?: Browse
  concurrency?: number
  maxTurns?: number
  plannerDelayMs?: number
  plannerHeartbeatMs?: number
}

const DEFAULT_MAX_TURNS = 40
const DEFAULT_CONCURRENCY = 3
const HIGH_PRIORITY_TURN_FACTOR = 2
const MAX_PLANNER_FAILURES = 3
const DEFAULT_PLANNER_DELAY_MS = 1500
const DEFAULT_PLANNER_HEARTBEAT_MS = 10 * 60 * 1000
const PLANNED_PER_ROUND = 4
const MAX_IDLE_ROUNDS = 2
const MAX_RESUMES = 3

export function workerBudget(priority: unknown, base: number): number {
  return priority === 'high' ? base * HIGH_PRIORITY_TURN_FACTOR : base
}

export class ScanRunner {
  readonly store: ScanStore
  readonly activity = new ActivityBoard(
    undefined,
    (scanId) => this.options.onActivity?.(scanId, this.agents(scanId)),
    (scanId) => this.options.onMessage?.(scanId)
  )
  private readonly running = new Map<number, AbortController>()
  private readonly intentRuns = new Map<number, Map<number, AbortController>>()
  private readonly rounds = new Map<number, AbortController>()
  private readonly closing = new Set<number>()
  private readonly deliver = new Map<number, Map<number, (note: WorkerNote) => void>>()
  private readonly todos = new Map<number, PlannerTodo[]>()
  private readonly plannerReady = new Set<number>()
  private readonly planned = new Set<number>()
  private readonly wakers = new Map<number, { promise: Promise<void>; resolve: () => void }>()

  constructor(
    private readonly db: AegisDb,
    private readonly options: ScanRunnerOptions
  ) {
    this.store = new ScanStore(db)
  }

  resumeInterrupted(): void {
    for (const run of this.store.interruptedRuns()) {
      const requeued = this.store.requeueInterrupted(run.scanId)
      if (requeued && run.resumes >= MAX_RESUMES) {
        this.store.finish(run.scanId, 'failed', message('scan.restart_loop', { times: run.resumes + 1 }))
        this.options.onUpdate(run.scanId, 'failed')
        continue
      }
      const controller = new AbortController()
      this.running.set(run.scanId, controller)
      void this.relaunch(run, controller)
    }
  }

  private async relaunch(run: InterruptedRun, controller: AbortController): Promise<void> {
    let start: { target: Target; models: ScanModels; goalId: number }
    try {
      const target = getTarget(this.db, run.targetId)
      const models = await this.options.resolveLlm()
      const goal = this.store.goalOf(run.scanId)
      if (!goal) throw new AppError(message('scan.not_found', { id: run.scanId }))
      start = { target, models, goalId: goal.id }
    } catch (error) {
      this.running.delete(run.scanId)
      const [status, reason] = controller.signal.aborted
        ? outcomeOf(controller.signal, 0, null)
        : (['failed', toAppMessage(error)] as const)
      this.store.finish(run.scanId, status, reason)
      this.options.onUpdate(run.scanId, status)
      return
    }
    const finished = this.store.nodesOf(run.scanId, 'intent').filter((n) => n.state === 'done').length
    await this.run(run.scanId, start.goalId, start.target, start.models, run.locale, controller, run.planned, finished)
  }

  start(target: Target, locale: Locale = 'en'): Promise<Scan> {
    return this.launch(target, locale, null)
  }

  verify(target: Target, finding: FindingToVerify, locale: Locale = 'en'): Promise<Scan> {
    return this.launch(target, locale, finding)
  }

  private async launch(target: Target, locale: Locale, finding: FindingToVerify | null): Promise<Scan> {
    const models = await this.options.resolveLlm()
    if (!this.store.targetExists(target.id))
      throw new AppError(message('scan.target_removed', { target: target.value }))
    const current = this.store.scanOf(target.id)
    if (finding && current && this.isLive(current.id)) {
      addVerifyIntent(this.store, current.id, finding, true)
      this.reopenGoal(current.id)
      this.wake(current.id)
      this.options.onUpdate(current.id, 'running')
      return this.store.getScan(current.id)
    }
    if (this.store.isActive(target.id)) {
      throw new AppError(message('scan.already_running', { target: target.value }))
    }
    const { scan, goalId } = this.store.transaction(() => {
      const created = this.store.ensureScan(target.id)
      this.store.markRunning(created.id, locale, finding === null)
      const existing = this.store.goalOf(created.id)
      const goal =
        existing?.id ??
        this.store.addNode(created.id, {
          kind: 'goal',
          state: 'open',
          title: englishText(message('scan.goal', { host: target.value })),
          payload: { label: message('scan.goal', { host: target.value }) }
        })
      if (!finding) {
        this.reopenGoal(created.id)
        for (const n of this.store.nodesOf(created.id, 'intent')) {
          const outcome = n.payload.outcome as IntentOutcome | undefined
          if (n.state === 'blocked' && outcome?.kind === 'stopped' && outcome.reason.code === CANCELLED.code)
            this.store.setNodeState(n.id, 'open', { outcome: null, resume: true })
        }
      }
      if (this.store.nodesOf(created.id, 'intent').length === 0) {
        for (const c of checklists.slice(0, 1)) {
          const intentId = this.store.addNode(created.id, {
            kind: 'intent',
            state: 'open',
            title: c.title,
            detail: c.body,
            payload: { checklist: c.id }
          })
          this.store.link(goal, 'spawns', intentId)
        }
      }
      if (finding) addVerifyIntent(this.store, created.id, finding, true)
      return { scan: this.store.getScan(created.id), goalId: goal }
    })
    const controller = new AbortController()
    this.running.set(scan.id, controller)
    void this.run(scan.id, goalId, target, models, locale, controller, finding === null)
    return scan
  }

  private isLive(scanId: number): boolean {
    const controller = this.running.get(scanId)
    return controller !== undefined && !controller.signal.aborted && !this.closing.has(scanId)
  }

  private reopenGoal(scanId: number): void {
    const goal = this.store.goalOf(scanId)
    if (goal && goal.state !== 'open') this.store.setNodeState(goal.id, 'open', { summary: null })
  }

  private reopen(scanId: number, nodeId: number): void {
    this.store.reopenIntent(nodeId)
    this.reopenGoal(scanId)
  }

  cancel(scanId: number): boolean {
    const controller = this.running.get(scanId)
    if (!controller) return false
    controller.abort(CANCELLED)
    return true
  }

  pause(scanId: number): boolean {
    if (!this.running.has(scanId) || !this.store.setPaused(scanId, true)) return false
    for (const own of this.intentRuns.get(scanId)?.values() ?? []) own.abort(PAUSED)
    this.rounds.get(scanId)?.abort(PAUSED)
    this.options.onUpdate(scanId, 'running')
    return true
  }

  resume(scanId: number): boolean {
    if (!this.running.has(scanId) || !this.store.setPaused(scanId, false)) return false
    this.wake(scanId)
    this.options.onUpdate(scanId, 'running')
    return true
  }

  private todosOf(scanId: number): PlannerTodo[] {
    let list = this.todos.get(scanId)
    if (!list) {
      list = []
      this.todos.set(scanId, list)
    }
    return list
  }

  private stopRunning(scanId: number, nodeId: number, reason: AppMessage): boolean {
    const own = this.intentRuns.get(scanId)?.get(nodeId)
    if (!own || own.signal.aborted) return false
    own.abort(reason)
    return true
  }

  cancelIntent(scanId: number, nodeId: number): boolean {
    if (this.intentRuns.get(scanId)?.has(nodeId)) return this.stopRunning(scanId, nodeId, INTENT_CANCELLED)
    const intent = this.store.intentOf(scanId, nodeId)
    if (!this.running.has(scanId) || intent?.state !== 'open') return false
    this.store.setNodeState(nodeId, 'blocked', { outcome: { kind: 'stopped', reason: INTENT_CANCELLED } })
    this.options.onUpdate(scanId, 'running')
    return true
  }

  message(scanId: number, nodeId: number | null, raw: unknown): OwnerMessage {
    const text = typeof raw === 'string' ? raw.trim() : ''
    if (text.length === 0 || text.length > MAX_MESSAGE_LENGTH) {
      throw new AppError(message('scan.bad_message', { max: MAX_MESSAGE_LENGTH }))
    }
    const controller = this.running.get(scanId)
    if (!controller || controller.signal.aborted || this.closing.has(scanId)) {
      throw new AppError(message('scan.message_not_running'))
    }
    if (nodeId === null) return this.messagePlanner(scanId, text)
    const intent = this.store.intentOf(scanId, nodeId)
    if (!intent) throw new AppError(message('scan.message_no_check'))
    if (this.store.ownerMessages(scanId, nodeId).length >= MAX_MESSAGES_PER_CHECK) {
      throw new AppError(message('scan.too_many_messages', { max: MAX_MESSAGES_PER_CHECK }))
    }
    const saved = this.store.addOwnerMessage(scanId, nodeId, text)
    const live = this.deliver.get(scanId)?.get(nodeId)
    if (live) live({ from: 'owner', id: saved.id, text: saved.text })
    else if (intent.state === 'done' || intent.state === 'blocked') this.reopen(scanId, nodeId)
    this.wake(scanId)
    this.options.onUpdate(scanId, 'running')
    return saved
  }

  private messagePlanner(scanId: number, text: string): OwnerMessage {
    const goal = this.store.goalOf(scanId)
    if (!goal || !this.planned.has(scanId)) throw new AppError(message('scan.message_no_planner'))
    if (this.store.ownerMessages(scanId, goal.id).length >= MAX_MESSAGES_PER_CHECK) {
      throw new AppError(message('scan.too_many_messages', { max: MAX_MESSAGES_PER_CHECK }))
    }
    const saved = this.store.addOwnerMessage(scanId, goal.id, text)
    this.wake(scanId)
    this.options.onUpdate(scanId, 'running')
    return saved
  }

  agents(scanId: number): AgentActivity[] {
    const live = this.activity.list(scanId)
    const running = this.running.has(scanId) && !this.closing.has(scanId)
    const planner = live.filter((a) => a.agent === 'planner')
    const idle: AgentActivity[] =
      running && this.plannerReady.has(scanId) && planner.length === 0
        ? [
            {
              key: 'planner',
              agent: 'planner',
              nodeId: null,
              title: '',
              phase: 'idle',
              tool: null,
              detail: null,
              thinking: '',
              text: '',
              turns: 0,
              startedAt: null,
              phaseAt: null
            }
          ]
        : []
    const workers = live.filter((a) => a.agent === 'worker').toSorted((a, b) => (a.nodeId ?? 0) - (b.nodeId ?? 0))
    return [...idle, ...planner, ...workers]
  }

  private nextWake(scanId: number): Promise<void> {
    let waker = this.wakers.get(scanId)
    if (!waker) {
      let resolve = () => undefined as void
      const promise = new Promise<void>((done) => {
        resolve = done
      })
      waker = { promise, resolve }
      this.wakers.set(scanId, waker)
    }
    return waker.promise
  }

  private wake(scanId: number): void {
    const waker = this.wakers.get(scanId)
    if (!waker) return
    this.wakers.delete(scanId)
    waker.resolve()
  }

  async idle(): Promise<void> {
    while (this.running.size > 0) await new Promise((resolve) => setTimeout(resolve, 10))
  }

  private async run(
    scanId: number,
    goalId: number,
    target: Target,
    models: ScanModels,
    locale: Locale,
    controller: AbortController,
    planned: boolean,
    finishedBefore = 0
  ): Promise<void> {
    controller.signal.addEventListener('abort', () => this.wake(scanId), { once: true })
    const tally = { finished: finishedBefore, settled: 0, lastStop: null as AppMessage | null }
    const active = new Set<Promise<void>>()
    let planning: Promise<void> | null = null
    let fatal: unknown = null
    let plannerError: AppMessage | null = null
    if (planned) this.planned.add(scanId)
    try {
      const guard = new Guard(guardPolicy(target))
      this.options.onUpdate(scanId, 'running')
      const concurrency = Math.max(1, this.options.concurrency ?? DEFAULT_CONCURRENCY)
      const delayMs = this.options.plannerDelayMs ?? DEFAULT_PLANNER_DELAY_MS
      let plannedAt = 0
      let seen = snapshot(this.store, scanId)
      let failures = 0
      let idleRounds = 0
      const heartbeatMs = this.options.plannerHeartbeatMs ?? DEFAULT_PLANNER_HEARTBEAT_MS
      let lastRoundAt = Date.now()
      let beat = null as { at: number; stop: AbortController; promise: Promise<void> } | null
      for (;;) {
        const met = planned && this.store.goalOf(scanId)?.state === 'met'
        while (!controller.signal.aborted && !this.store.isPaused(scanId) && active.size < concurrency) {
          const intent = met ? undefined : this.store.openIntents(scanId)[0]
          if (!intent) break
          this.store.setNodeState(intent.id, 'running')
          this.options.onUpdate(scanId, 'running')
          const job: Promise<void> = this.runIntent(
            scanId,
            intent,
            target,
            models,
            locale,
            guard,
            controller,
            tally
          ).finally(() => active.delete(job))
          active.add(job)
        }
        const ready =
          planned &&
          failures < MAX_PLANNER_FAILURES &&
          !controller.signal.aborted &&
          !this.store.isPaused(scanId) &&
          !met
        if (failures >= MAX_PLANNER_FAILURES || met) this.planned.delete(scanId)
        if (ready !== this.plannerReady.has(scanId)) {
          if (ready) this.plannerReady.add(scanId)
          else this.plannerReady.delete(scanId)
          this.options.onActivity?.(scanId, this.agents(scanId))
        }
        const idle = active.size === 0 && this.store.openIntents(scanId).length === 0
        const heartbeat = active.size > 0 && Date.now() - lastRoundAt >= heartbeatMs
        const asked = this.store.ownerMessages(scanId, goalId).some((m) => m.deliveredAt === null)
        const due = tally.settled > plannedAt || heartbeat || asked || (idle && idleRounds < MAX_IDLE_ROUNDS)
        if (ready && planning === null && due) {
          lastRoundAt = Date.now()
          const before = plannedAt
          plannedAt = tally.settled
          const stop = new AbortController()
          this.rounds.set(scanId, stop)
          const signal = AbortSignal.any([controller.signal, stop.signal])
          const round: Promise<void> = (async () => {
            this.activity.waiting(scanId, 'planner')
            await pause(delayMs, signal)
            if (this.store.isPaused(scanId) || signal.aborted) {
              plannedAt = before
              return
            }
            plannedAt = tally.settled
            const wasIdle = active.size === 0 && this.store.openIntents(scanId).length === 0
            const key = this.activity.start(scanId, 'planner', null, '')
            const result = await runPlanner({
              observe: this.activity.observe(scanId, key),
              llm: models.planner,
              scope: guard.policy.scope,
              allowWriteMethods: guard.policy.allowWriteMethods,
              note: target.note,
              locale,
              store: this.store,
              scanId,
              goalId,
              maxNewIntents: PLANNED_PER_ROUND,
              signal,
              seen,
              todos: this.todosOf(scanId),
              control: {
                steer: (intentId, text) => {
                  const live = this.deliver.get(scanId)?.get(intentId)
                  live?.({ from: 'planner', text })
                  return live !== undefined
                },
                kill: (intentId) => this.stopRunning(scanId, intentId, STOPPED_BY_PLANNER)
              },
              onAdd: () => this.wake(scanId)
            })
            if (stop.signal.aborted) {
              plannedAt = before
              return
            }
            if (result.failed) throw new Error('planner round failed')
            failures = 0
            plannerError = null
            seen = result.seen
            if (result.added.length > 0) idleRounds = 0
            else if (wasIdle) idleRounds += 1
            this.options.onUpdate(scanId, 'running')
          })()
            .catch((error: unknown) => {
              console.error(`[server] planner round failed: ${String(error)}`)
              failures += 1
              plannerError = message('scan.planner_failed')
              plannedAt = before
            })
            .finally(() => {
              this.rounds.delete(scanId)
              this.activity.end(scanId, 'planner')
              lastRoundAt = Date.now()
              planning = null
            })
          planning = round
        }
        const wake = this.nextWake(scanId)
        if (active.size > 0 || planning !== null) {
          if (beat?.at !== lastRoundAt) {
            beat?.stop.abort()
            const stop = new AbortController()
            beat = {
              at: lastRoundAt,
              stop,
              promise: pause(
                Math.max(0, lastRoundAt + heartbeatMs - Date.now()),
                AbortSignal.any([controller.signal, stop.signal])
              )
            }
          }
          const beating = ready && planning === null ? [beat.promise] : []
          await Promise.race([...active, ...(planning ? [planning] : []), ...beating, wake])
          continue
        }
        if (controller.signal.aborted) break
        if (this.store.isPaused(scanId)) {
          await wake
          continue
        }
        if (!met && this.store.openIntents(scanId).length > 0) continue
        break
      }
      beat?.stop.abort()
    } catch (error) {
      fatal = error
      controller.abort(toAppMessage(error))
    }
    this.closing.add(scanId)
    this.options.onActivity?.(scanId, this.agents(scanId))
    await Promise.allSettled([...active, ...(planning ? [planning] : [])])
    try {
      const stopped = controller.signal.aborted
        ? { kind: 'stopped', reason: toAppMessage(controller.signal.reason) }
        : null
      for (const left of this.store.nodesOf(scanId, 'intent')) {
        if (left.state === 'running') this.store.setNodeState(left.id, 'blocked')
        else if (left.state === 'open' && stopped) this.store.setNodeState(left.id, 'blocked', { outcome: stopped })
      }
      const [status, reason] =
        fatal === null
          ? outcomeOf(controller.signal, tally.finished, tally.lastStop ?? plannerError)
          : (['failed', toAppMessage(fatal)] as const)
      this.store.finish(scanId, status, reason)
      this.options.onUpdate(scanId, status)
    } finally {
      this.running.delete(scanId)
      this.intentRuns.delete(scanId)
      this.rounds.delete(scanId)
      this.closing.delete(scanId)
      this.plannerReady.delete(scanId)
      this.planned.delete(scanId)
      this.deliver.delete(scanId)
      this.todos.delete(scanId)
      this.activity.clear(scanId)
      this.wakers.delete(scanId)
    }
  }

  private async runIntent(
    scanId: number,
    intent: ScanNode,
    target: Target,
    models: ScanModels,
    locale: Locale,
    guard: Guard,
    controller: AbortController,
    tally: { finished: number; settled: number; lastStop: AppMessage | null }
  ): Promise<void> {
    let result: WorkerResult
    const own = new AbortController()
    let runs = this.intentRuns.get(scanId)
    if (!runs) {
      runs = new Map()
      this.intentRuns.set(scanId, runs)
    }
    runs.set(intent.id, own)
    const key = this.activity.start(scanId, 'worker', intent.id, intent.title)
    const verifies = verifiesOf(intent.payload)
    const resume = intent.payload.resume === true ? resumeSection(this.store, scanId, intent.id) : null
    try {
      result = await runWorker({
        observe: this.activity.observe(scanId, key),
        onReady: (send) => {
          let live = this.deliver.get(scanId)
          if (!live) {
            live = new Map()
            this.deliver.set(scanId, live)
          }
          live.set(intent.id, send)
        },
        llm: verifies === null ? models.worker : models.retest,
        scope: guard.policy.scope,
        note: target.note,
        locale,
        intent,
        resume,
        maxTurns: workerBudget(intent.payload.priority, this.options.maxTurns ?? DEFAULT_MAX_TURNS),
        signal: AbortSignal.any([controller.signal, own.signal]),
        context: {
          store: this.store,
          guard,
          scanId,
          intentId: intent.id,
          verifies,
          onAdd: () => this.wake(scanId),
          fetchImpl: this.options.fetchImpl,
          portProbe: this.options.portProbe,
          tlsProbe: this.options.tlsProbe,
          browse: this.options.browse,
          onBudgetExhausted: () => controller.abort(message('scan.budget_used'))
        }
      })
    } catch (error) {
      result = { kind: 'stopped', reason: toAppMessage(error) }
    } finally {
      runs.delete(intent.id)
      this.deliver.get(scanId)?.delete(intent.id)
      this.activity.end(scanId, key)
    }
    if (result.kind === 'stopped' && own.signal.reason === PAUSED && !controller.signal.aborted) {
      this.store.setNodeState(intent.id, 'open', { resume: true })
      this.options.onUpdate(scanId, 'running')
      return
    }
    if (result.kind === 'finished') {
      tally.finished += 1
      this.store.setNodeState(intent.id, 'done', { outcome: result, resume: null })
      this.store.markProgress(scanId)
    } else {
      tally.lastStop = result.reason
      this.store.setNodeState(intent.id, 'blocked', { outcome: result, resume: null })
    }
    tally.settled += 1
    const missed = this.store.ownerMessages(scanId, intent.id).some((m) => m.deliveredAt === null)
    if (missed && !own.signal.aborted && !controller.signal.aborted && !this.closing.has(scanId))
      this.reopen(scanId, intent.id)
    this.options.onUpdate(scanId, 'running')
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
  })
}

const CANCELLED = message('scan.cancelled_by_user')
const INTENT_CANCELLED = message('scan.intent_cancelled')
const PAUSED = message('scan.paused_by_user')
const STOPPED_BY_PLANNER = message('scan.stopped_by_planner')

function outcomeOf(
  signal: AbortSignal,
  finished: number,
  lastStop: AppMessage | null
): ['done' | 'cancelled' | 'failed', AppMessage | null] {
  if (signal.aborted) {
    const reason = toAppMessage(signal.reason)
    return [reason.code === CANCELLED.code ? 'cancelled' : 'failed', reason]
  }
  if (finished === 0 && lastStop !== null) return ['failed', message('scan.nothing_finished', { reason: lastStop })]
  return ['done', null]
}
