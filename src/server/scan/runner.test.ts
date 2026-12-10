import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  registerFauxProvider,
  type Context,
  type FauxResponseFactory
} from '@mariozechner/pi-ai'
import type { ScanStatus } from '@shared/api'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { checklists } from '../checklists'
import { listAssets } from '../assets'
import { openDatabase, type AegisDb } from '../db'
import { createTarget, getTarget } from '../targets'
import { ScanRunner } from './runner'

let db: AegisDb
let faux: ReturnType<typeof registerFauxProvider>

const fauxModels = () => {
  const llm = { model: faux.getModel(), apiKey: 'test' }
  return { planner: llm, worker: llm, retest: llm }
}
const requested: string[] = []
const updates: ScanStatus[] = []

const fakeFetch: typeof fetch = async (input) => {
  requested.push(String(input))
  return new Response('<html>admin</html>', { status: 200, headers: { server: 'demo/1.0' } })
}

function runner(maxTurns = 10, concurrency = 1): ScanRunner {
  return new ScanRunner(db, {
    concurrency,
    resolveLlm: async () => fauxModels(),
    onUpdate: (_id, status) => updates.push(status),
    fetchImpl: fakeFetch,
    maxTurns
  })
}

function finishEach(): ReturnType<typeof fauxAssistantMessage>[] {
  return checklists.map(() =>
    fauxAssistantMessage([fauxToolCall('finish', { summary: 'nothing found' })], { stopReason: 'toolUse' })
  )
}

beforeEach(() => {
  db = openDatabase(':memory:')
  faux = registerFauxProvider()
  requested.length = 0
  updates.length = 0
})

afterEach(() => {
  faux.unregister()
  db.close()
})

describe('ScanRunner', () => {
  test('runs every checklist and records the graph', async () => {
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/admin' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage(
        [
          fauxToolCall('record_finding', {
            title: 'Admin panel without login',
            severity: 'high',
            category: 'A01',
            evidence: 'GET /admin returned 200 with the admin page',
            detail: 'Require authentication for /admin.'
          })
        ],
        { stopReason: 'toolUse' }
      ),
      fauxAssistantMessage([fauxToolCall('finish', { summary: 'admin panel is open' })], { stopReason: 'toolUse' }),
      ...finishEach().slice(1)
    ])
    const r = runner()
    const scan = await r.start(target)
    await r.idle()

    const detail = r.store.detail(scan.id)
    expect(detail.scan.status).toBe('done')
    expect(requested).toEqual(['https://app.example.com/admin'])
    const kinds = detail.nodes.map((n) => n.kind)
    expect(kinds.filter((k) => k === 'intent')).toHaveLength(checklists.length)
    expect(detail.nodes.filter((n) => n.kind === 'intent').every((n) => n.state === 'done')).toBe(true)
    const finding = detail.nodes.find((n) => n.kind === 'finding')
    expect(finding).toMatchObject({
      title: 'Admin panel without login',
      payload: { severity: 'high', category: 'A01' }
    })
    expect(detail.edges.some((e) => e.rel === 'proves' && e.dstId === finding?.id)).toBe(true)
    expect(r.store.countAttempts(scan.id)).toBe(1)
    const recon = detail.nodes.find((n) => n.kind === 'intent' && n.payload.checklist === checklists[0]?.id)
    expect(r.store.attemptsOf(scan.id, recon?.id ?? 0)).toMatchObject([
      { tool: 'curl', request: { url: 'https://app.example.com/admin' }, error: null }
    ])
    const transcript = r.store.messagesOf(scan.id, recon?.id ?? 0)
    expect(transcript.map((m) => m.toolCalls.map((c) => c.name))).toEqual([['curl'], ['record_finding'], ['finish']])
    expect(transcript[0]).toMatchObject({ agent: 'worker', stopReason: 'toolUse' })
    expect(JSON.parse(transcript[0]?.toolCalls[0]?.args ?? '{}')).toEqual({ url: 'https://app.example.com/admin' })
    expect(detail.usage.messages).toBe(checklists.length + 3)
    expect(r.store.toolCallsOf(scan.id)).toMatchObject({
      total: 1,
      items: [{ tool: 'curl', nodeId: recon?.id, summary: 'https://app.example.com/admin', error: false }]
    })
    const timeline = r.store.timeline(scan.id)
    expect(timeline[0]).toMatchObject({ kind: 'scan', phase: 'created' })
    expect(timeline.at(-1)).toMatchObject({ kind: 'scan', phase: 'finished' })
    expect(timeline.filter((e) => e.kind === 'node')).toHaveLength(detail.nodes.length)
    expect(timeline.filter((e) => e.kind === 'message')).toHaveLength(checklists.length + 3)
    const call = timeline.findIndex((e) => e.kind === 'attempt')
    const asked = timeline.findIndex((e) => e.kind === 'message' && e.tools.includes('curl'))
    expect(asked).toBeGreaterThan(-1)
    expect(call).toBeGreaterThan(asked)
    expect(timeline.map((e) => e.at)).toEqual(timeline.map((e) => e.at).toSorted())
    expect(updates.at(-1)).toBe('done')
  })

  test('refuses a second scan of the same target while one runs', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(finishEach())
    const r = runner()
    await r.start(target)
    await expect(r.start(target)).rejects.toThrow(/already running/)
    await r.idle()
  })

  test('a request to another host fails the tool call, not the scan', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('curl', { url: 'https://evil.example.com/' })], { stopReason: 'toolUse' }),
      ...finishEach()
    ])
    const r = runner()
    const scan = await r.start(target)
    await r.idle()
    expect(requested).toEqual([])
    expect(r.store.detail(scan.id).scan.status).toBe('done')
  })

  test('marks an intent blocked when the worker runs out of turns', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('add_fact', { title: 'one' })], { stopReason: 'toolUse' }),
      fauxAssistantMessage([fauxToolCall('add_fact', { title: 'two' })], { stopReason: 'toolUse' }),
      ...finishEach().slice(1)
    ])
    const r = runner(2)
    const scan = await r.start(target)
    await r.idle()
    const first = r.store.detail(scan.id).nodes.find((n) => n.kind === 'intent')
    expect(first?.state).toBe('blocked')
    expect(first?.payload.outcome).toEqual({
      kind: 'stopped',
      reason: { code: 'scan.max_turns', params: { turns: 2 } }
    })
  })

  test('a model that answers without calling finish leaves the intent blocked', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses([fauxAssistantMessage([fauxText('I am done')]), ...finishEach().slice(1)])
    const r = runner()
    const scan = await r.start(target)
    await r.idle()
    expect(r.store.detail(scan.id).nodes.find((n) => n.kind === 'intent')?.state).toBe('blocked')
  })

  test('cancelling stops the scan', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(finishEach())
    const r = runner()
    const scan = await r.start(target)
    expect(r.cancel(scan.id)).toBe(true)
    await r.idle()
    expect(r.store.getScan(scan.id).status).toBe('cancelled')
    expect(r.cancel(scan.id)).toBe(false)
  })

  test('a scan where no checklist finished fails with the last reason', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(checklists.map(() => fauxAssistantMessage([fauxText('I am done')])))
    const r = runner()
    const scan = await r.start(target)
    await r.idle()
    const detail = r.store.detail(scan.id)
    expect(detail.scan).toMatchObject({ status: 'failed', error: { code: 'scan.nothing_finished' } })
    expect(detail.nodes.find((n) => n.kind === 'goal')?.state).toBe('abandoned')
  })

  test('cancelling aborts a request that is in flight', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses([
      fauxAssistantMessage(
        [
          fauxToolCall('curl', { url: 'https://app.example.com/a' }),
          fauxToolCall('curl', { url: 'https://app.example.com/b' })
        ],
        { stopReason: 'toolUse' }
      ),
      ...finishEach()
    ])
    const seen: string[] = []
    const r = new ScanRunner(db, {
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: (input, init) => {
        seen.push(String(input))
        return new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        )
      }
    })
    const scan = await r.start(target)
    while (seen.length === 0) await new Promise((resolve) => setTimeout(resolve, 5))
    r.cancel(scan.id)
    await r.idle()
    expect(seen).toEqual(['https://app.example.com/a'])
    expect(r.store.getScan(scan.id).status).toBe('cancelled')
  })

  test('runs up to the concurrency limit of workers at once', async () => {
    const target = fastTarget()
    let inFlight = 0
    let peak = 0
    const waiting: (() => void)[] = []
    faux.setResponses(Array.from({ length: 40 }, () => scripted()))
    const r = new ScanRunner(db, {
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: async () => {
        inFlight += 1
        peak = Math.max(peak, inFlight)
        if (inFlight === 3) for (const release of waiting.splice(0)) release()
        else await new Promise<void>((resolve) => waiting.push(resolve) && setTimeout(resolve, 2000))
        inFlight -= 1
        return new Response('ok')
      }
    })
    const scan = await r.start(target)
    await r.idle()
    expect(peak).toBe(3)
    expect(
      r.store
        .detail(scan.id)
        .nodes.filter((n) => n.kind === 'intent')
        .every((n) => n.state === 'done')
    ).toBe(true)
    expect(r.store.getScan(scan.id).status).toBe('done')
  })

  test('the planner adds a follow-up check that a worker then runs', async () => {
    const target = fastTarget()
    let planned = 0
    const planner: FauxResponseFactory = (context) => {
      if (lastRole(context) === 'user' && planned === 0) {
        planned += 1
        return fauxAssistantMessage(
          [
            fauxToolCall('add_intent', {
              title: 'Check the exposed Redis',
              detail: 'See whether 6379 answers PING.',
              priority: 'high'
            })
          ],
          { stopReason: 'toolUse' }
        )
      }
      return fauxAssistantMessage([fauxToolCall('done', { reason: 'enough' })], { stopReason: 'toolUse' })
    }
    faux.setResponses(Array.from({ length: 40 }, () => scripted(planner)))
    const r = runner(10, 3)
    const scan = await r.start(target)
    await r.idle()
    const detail = r.store.detail(scan.id)
    const intents = detail.nodes.filter((n) => n.kind === 'intent')
    expect(intents).toHaveLength(checklists.length + 1)
    const added = intents.at(-1)
    expect(added).toMatchObject({ title: 'Check the exposed Redis', state: 'done', payload: { priority: 'high' } })
    expect(r.store.messagesOf(scan.id, null).map((m) => m.agent)).toContain('planner')
    const goal = detail.nodes.find((n) => n.kind === 'goal')
    expect(detail.edges).toContainEqual({ srcId: goal?.id, dstId: added?.id, rel: 'spawns' })
  })

  test('a hint sent during the scan reaches the planner and the workers', async () => {
    const target = fastTarget()
    const workerPrompts: string[] = []
    let hintedPlan = false
    const text = (context: Context) => {
      const last = context.messages.at(-1)
      return last?.role === 'user'
        ? typeof last.content === 'string'
          ? last.content
          : JSON.stringify(last.content)
        : ''
    }
    const planner: FauxResponseFactory = (context) => {
      if (lastRole(context) === 'user' && text(context).includes('check /api/v2') && !hintedPlan) {
        hintedPlan = true
        return fauxAssistantMessage(
          [fauxToolCall('add_intent', { title: 'Check /api/v2', detail: 'The owner asked for it.' })],
          { stopReason: 'toolUse' }
        )
      }
      return fauxAssistantMessage([fauxToolCall('done', { reason: 'enough' })], { stopReason: 'toolUse' })
    }
    const step = scripted(planner)
    faux.setResponses(
      Array.from(
        { length: 60 },
        () =>
          ((context, options, state, model) => {
            if (!context.systemPrompt?.startsWith('You plan') && lastRole(context) === 'user')
              workerPrompts.push(text(context))
            return step(context, options, state, model)
          }) as FauxResponseFactory
      )
    )
    const r = runner(10, 1)
    const scan = await r.start(target)
    expect(r.pause(scan.id)).toBe(true)
    expect(() => r.hint(scan.id, '   ')).toThrow(/1 to 1000/)
    const hint = r.hint(scan.id, 'Please check /api/v2 too.')
    expect(hint).toMatchObject({ text: 'Please check /api/v2 too.', readAt: null })
    expect(r.resume(scan.id)).toBe(true)
    await r.idle()
    expect(hintedPlan).toBe(true)
    expect(r.store.nodesOf(scan.id, 'intent').map((n) => n.title)).toContain('Check /api/v2')
    expect(r.store.hintsOf(scan.id)[0]?.readAt).not.toBeNull()
    expect(workerPrompts.some((p) => p.includes('Please check /api/v2 too.'))).toBe(true)
    expect(r.store.timeline(scan.id).some((e) => e.kind === 'hint')).toBe(true)
    expect(() => r.hint(scan.id, 'too late')).toThrow(/only be sent while/)
  })

  test('a paused scan starts no new checks until it is resumed', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(finishEach())
    const r = runner()
    const scan = await r.start(target)
    expect(r.pause(scan.id)).toBe(true)
    expect(r.pause(scan.id)).toBe(false)
    await until(() => intentStates(r, scan.id).filter((s) => s === 'done').length === 1)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(intentStates(r, scan.id).filter((s) => s === 'open')).toHaveLength(checklists.length - 1)
    expect(r.store.getScan(scan.id)).toMatchObject({ status: 'running', pausedAt: expect.any(String) })
    expect(r.resume(scan.id)).toBe(true)
    await r.idle()
    expect(r.store.getScan(scan.id)).toMatchObject({ status: 'done', pausedAt: null })
    expect(intentStates(r, scan.id).every((s) => s === 'done')).toBe(true)
  })

  test('cancelling a scan while it is paused ends it', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(finishEach())
    const r = runner()
    const scan = await r.start(target)
    r.pause(scan.id)
    await until(() => !intentStates(r, scan.id).includes('running'))
    r.cancel(scan.id)
    await r.idle()
    expect(r.store.getScan(scan.id)).toMatchObject({ status: 'cancelled', pausedAt: null })
    const left = r.store.nodesOf(scan.id, 'intent').filter((n) => n.state !== 'done')
    expect(left.length).toBeGreaterThan(0)
    for (const node of left) {
      expect(node).toMatchObject({
        state: 'blocked',
        payload: { outcome: { kind: 'stopped', reason: { code: 'scan.cancelled_by_user' } } }
      })
    }
  })

  test('a check run again while the planner works is still run before the scan ends', async () => {
    const target = fastTarget()
    let r: ScanRunner | null = null
    let scanId = 0
    let asked = false
    const planner: FauxResponseFactory = () => {
      if (!asked && r) {
        asked = true
        const first = r.store.nodesOf(scanId, 'intent')[0]
        expect(r.rerunIntent(scanId, first?.id ?? 0)).toBe(true)
      }
      return fauxAssistantMessage([fauxToolCall('done', { reason: 'enough' })], { stopReason: 'toolUse' })
    }
    faux.setResponses(Array.from({ length: 40 }, () => scripted(planner)))
    r = runner(10, 3)
    const scan = await r.start(target)
    scanId = scan.id
    await r.idle()
    expect(asked).toBe(true)
    expect(intentStates(r, scan.id).every((state) => state === 'done')).toBe(true)
    expect(r.store.getScan(scan.id).status).toBe('done')
  })

  test('one check can be cancelled while the others go on', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/slow' })], { stopReason: 'toolUse' }),
      ...finishEach()
    ])
    let started = false
    const r = new ScanRunner(db, {
      concurrency: 1,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: (_input, init) => {
        started = true
        return new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        )
      }
    })
    const scan = await r.start(target)
    await until(() => started)
    const [first, second] = r.store.nodesOf(scan.id, 'intent')
    expect(r.cancelIntent(scan.id, second?.id ?? 0)).toBe(true)
    expect(r.cancelIntent(scan.id, first?.id ?? 0)).toBe(true)
    await r.idle()
    const detail = r.store.detail(scan.id)
    expect(detail.scan.status).toBe('done')
    const states = detail.nodes.filter((n) => n.kind === 'intent')
    for (const node of [states[0], states[1]]) {
      expect(node).toMatchObject({
        state: 'blocked',
        payload: { outcome: { kind: 'stopped', reason: { code: 'scan.intent_cancelled' } } }
      })
    }
    expect(states.slice(2).every((n) => n.state === 'done')).toBe(true)
    expect(r.cancelIntent(scan.id, first?.id ?? 0)).toBe(false)
  })

  test('a finished check can be run again while the scan is still going', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses([...finishEach(), ...finishEach().slice(0, 1)])
    const r = runner()
    const scan = await r.start(target)
    r.pause(scan.id)
    await until(() => intentStates(r, scan.id)[0] === 'done')
    const first = r.store.nodesOf(scan.id, 'intent')[0]
    expect(r.rerunIntent(scan.id, first?.id ?? 0)).toBe(true)
    expect(r.store.intentOf(scan.id, first?.id ?? 0)?.payload.outcome).toBeUndefined()
    r.resume(scan.id)
    await r.idle()
    expect(intentStates(r, scan.id).every((s) => s === 'done')).toBe(true)
    expect(r.store.messagesOf(scan.id, first?.id ?? 0)).toHaveLength(2)
    expect(r.rerunIntent(scan.id, first?.id ?? 0)).toBe(false)
  })

  test('nmap runs through the guard and is recorded as an attempt', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall('nmap', { ports: [22, 6379] })], { stopReason: 'toolUse' }),
      ...finishEach()
    ])
    const probed: string[] = []
    const r = new ScanRunner(db, {
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      concurrency: 1,
      portProbe: async (host, port) => {
        probed.push(`${host}:${port}`)
        return { port, state: port === 6379 ? 'open' : 'closed', banner: '' }
      }
    })
    const scan = await r.start(target)
    await r.idle()
    expect(probed).toEqual(['app.example.com:22', 'app.example.com:6379'])
    expect(r.store.countAttempts(scan.id)).toBe(1)
    expect(listAssets(db, target.id).ports).toMatchObject([{ scanId: scan.id, detail: { port: 6379 } }])
    expect(r.store.listScans(target.id)[0]?.stats).toMatchObject({ attempts: 1, intentsDone: checklists.length })
  })

  test('fails scans left running by a previous process', () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    const store = runner().store
    const id = store.createScan(target.id).id
    store.markRunning(id)
    runner()
    expect(store.getScan(id)).toMatchObject({ status: 'failed', error: { code: 'scan.interrupted', params: {} } })
  })

  test('does not start without a usable model', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    const r = new ScanRunner(db, {
      resolveLlm: async () => {
        throw new Error('no API key for anthropic')
      },
      onUpdate: () => undefined
    })
    await expect(r.start(target)).rejects.toThrow(/no API key/)
    expect(r.store.listScans(target.id)).toEqual([])
  })
})

function intentStates(r: ScanRunner, scanId: number): string[] {
  return r.store.nodesOf(scanId, 'intent').map((n) => n.state)
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 5))
  expect(check()).toBe(true)
}

function lastRole(context: Context): string | undefined {
  return context.messages.at(-1)?.role
}

function scripted(planner?: FauxResponseFactory): FauxResponseFactory {
  return (context, options, state, model) => {
    if (context.systemPrompt?.startsWith('You plan')) {
      return planner
        ? planner(context, options, state, model)
        : fauxAssistantMessage([fauxToolCall('done', { reason: 'nothing more' })], { stopReason: 'toolUse' })
    }
    if (lastRole(context) === 'user') {
      return fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/' })], {
        stopReason: 'toolUse'
      })
    }
    return fauxAssistantMessage([fauxToolCall('finish', { summary: 'checked' })], { stopReason: 'toolUse' })
  }
}

function fastTarget() {
  const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
  db.prepare('UPDATE target SET rate_per_min = 600 WHERE id = ?').run(target.id)
  return getTarget(db, target.id)
}
