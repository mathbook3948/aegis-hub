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
  return { planner: llm, worker: llm }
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
          [fauxToolCall('add_intent', { title: 'Check the exposed Redis', detail: 'See whether 6379 answers PING.' })],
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
    expect(added).toMatchObject({ title: 'Check the exposed Redis', state: 'done' })
    const goal = detail.nodes.find((n) => n.kind === 'goal')
    expect(detail.edges).toContainEqual({ srcId: goal?.id, dstId: added?.id, rel: 'spawns' })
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
