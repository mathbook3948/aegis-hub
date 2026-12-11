import {
  type AssistantMessage,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  registerFauxProvider,
  type Context,
  type FauxResponseFactory
} from '@mariozechner/pi-ai'
import type { ScanStatus } from '@shared/api'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { pageAssets } from '../assets'
import { openDatabase, type AegisDb } from '../db'
import { createTarget, getTarget, updateTarget } from '../targets'
import { listFindings } from '../findings'
import { openWithRecon } from './opening-fixture'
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
  if (String(input).includes('/aegis-')) return new Response('not found', { status: 404 })
  return new Response('<html>admin</html>', { status: 200, headers: { server: 'demo/1.0' } })
}

function runner(maxTurns = 10, concurrency = 1, plannerDelayMs = 0): ScanRunner {
  return new ScanRunner(db, {
    concurrency,
    resolveLlm: async () => fauxModels(),
    onUpdate: (_id, status) => updates.push(status),
    fetchImpl: fakeFetch,
    maxTurns,
    plannerDelayMs
  })
}

const finishMessage = () =>
  fauxAssistantMessage([fauxToolCall('finish', { summary: 'nothing found' })], { stopReason: 'toolUse' })

const checklists = [
  'Recon',
  'Configuration',
  'Authentication and access control',
  'Input handling',
  'LLM features',
  'Network services and TLS',
  'Business logic'
].map((title) => ({ title }))

function planMenu(before?: () => void): FauxResponseFactory {
  let next = 0
  const menu = checklists.slice(1)
  return (context) => {
    if (lastRole(context) === 'user' && next < menu.length) {
      if (next === 0) before?.()
      const batch = menu.slice(next, next + 4)
      next += batch.length
      return fauxAssistantMessage(
        [
          fauxToolCall('add_intent', {
            intents: batch.map((c) => ({ summary: c.title, detail: 'From the reference.' }))
          })
        ],
        { stopReason: 'toolUse' }
      )
    }
    return fauxAssistantMessage([fauxText('enough')])
  }
}

function respond(worker: AssistantMessage[] = [], planner: FauxResponseFactory = planMenu()): FauxResponseFactory[] {
  const queue = [...worker]
  return Array.from(
    { length: 80 },
    () =>
      ((context, options, state, model) =>
        context.systemPrompt?.startsWith('You are the "planner"')
          ? planner(context, options, state, model)
          : (queue.shift() ?? finishMessage())) as FauxResponseFactory
  )
}

const workerMessages = (r: ScanRunner, scanId: number) =>
  r.store.timeline(scanId, { limit: 200 }).items.filter((e) => e.kind === 'message' && e.agent === 'worker')

let rawResponses: ReturnType<typeof registerFauxProvider>['setResponses']

beforeEach(() => {
  db = openDatabase(':memory:')
  faux = registerFauxProvider()
  rawResponses = openWithRecon(faux)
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
    faux.setResponses(
      respond([
        fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/admin' })], {
          stopReason: 'toolUse'
        }),
        fauxAssistantMessage(
          [
            fauxToolCall('report_finding', {
              title: 'Admin panel without login',
              severity: 'high',
              category: 'A01',
              evidence: 'GET /admin returned 200 with the admin page',
              detail: 'Require authentication for /admin.'
            })
          ],
          { stopReason: 'toolUse' }
        ),
        fauxAssistantMessage([fauxToolCall('finish', { summary: 'admin panel is open' })], { stopReason: 'toolUse' })
      ])
    )
    const r = runner()
    const scan = await r.start(target)
    await r.idle()

    const detail = r.store.detail(scan.id)
    expect(detail.scan.status).toBe('done')
    expect(requested).toEqual(['https://app.example.com/admin'])
    const kinds = detail.nodes.map((n) => n.kind)
    expect(kinds.filter((k) => k === 'intent')).toHaveLength(checklists.length + 1)
    expect(detail.nodes.filter((n) => n.kind === 'intent').every((n) => n.state === 'done')).toBe(true)
    const finding = detail.nodes.find((n) => n.kind === 'finding')
    expect(finding).toMatchObject({
      title: 'Admin panel without login',
      payload: { severity: 'high', category: 'A01' }
    })
    expect(detail.edges.some((e) => e.rel === 'proves' && e.dstId === finding?.id)).toBe(true)
    expect(r.store.countAttempts(scan.id)).toBe(1)
    const recon = detail.nodes.find((n) => n.kind === 'intent' && n.title === checklists[0]?.title)
    expect(r.store.attemptsOf(scan.id, recon?.id ?? 0).items).toMatchObject([
      { tool: 'curl', request: { url: 'https://app.example.com/admin' }, error: null }
    ])
    const transcript = r.store.messagesOf(scan.id, recon?.id ?? 0).items
    expect(transcript.map((m) => m.toolCalls.map((c) => c.name))).toEqual([['curl'], ['report_finding'], ['finish']])
    expect(transcript[0]).toMatchObject({ agent: 'worker', stopReason: 'toolUse' })
    expect(JSON.parse(transcript[0]?.toolCalls[0]?.args ?? '{}')).toEqual({ url: 'https://app.example.com/admin' })
    expect(workerMessages(r, scan.id)).toHaveLength(checklists.length + 3)
    const verify = detail.nodes.filter((n) => n.kind === 'intent' && n.payload.verifies === finding?.id)
    expect(verify).toHaveLength(1)
    const planned = detail.nodes.filter(
      (n) => n.kind === 'intent' && n.id !== recon?.id && n.payload.verifies === undefined
    )
    expect(planned.map((n) => n.title)).toEqual(checklists.slice(1).map((c) => c.title))
    expect(planned.every((n) => n.detail === 'From the reference.')).toBe(true)
    expect(r.store.toolCallsOf(scan.id)).toMatchObject({
      tools: ['curl'],
      next: null,
      items: [{ tool: 'curl', nodeId: recon?.id, summary: 'https://app.example.com/admin', error: false }]
    })
    const timeline = r.store.timeline(scan.id, { limit: 200 }).items
    expect(timeline.at(-1)).toMatchObject({ kind: 'scan', phase: 'started' })
    expect(timeline[0]).toMatchObject({ kind: 'scan', phase: 'finished' })
    expect(timeline.filter((e) => e.kind === 'node')).toHaveLength(detail.nodes.length)
    expect(timeline.filter((e) => e.kind === 'message' && e.agent === 'planner').length).toBeGreaterThan(0)
    const call = timeline.findIndex((e) => e.kind === 'attempt')
    const asked = timeline.findIndex((e) => e.kind === 'message' && e.tools.includes('curl'))
    expect(asked).toBeGreaterThan(-1)
    expect(call).toBeLessThan(asked)
    expect(timeline.map((e) => e.at)).toEqual(
      timeline
        .map((e) => e.at)
        .toSorted()
        .toReversed()
    )
    const paged: typeof timeline = []
    let cursor: string | null = null
    do {
      const page = r.store.timeline(scan.id, { cursor, limit: 3 })
      paged.push(...page.items)
      cursor = page.next
    } while (cursor !== null)
    expect(paged).toEqual(timeline)
    const [listed] = r.store.toolCallsOf(scan.id).items
    expect(r.store.toolCall(scan.id, listed?.id ?? 0)).toMatchObject({
      tool: 'curl',
      nodeId: recon?.id,
      request: { url: 'https://app.example.com/admin' }
    })
    expect(() => r.store.toolCall(scan.id + 1, listed?.id ?? 0)).toThrow(/does not exist/)
    const calls = r.store.toolCallsOf(scan.id, { tool: 'nmap' })
    expect(calls).toMatchObject({ items: [], tools: ['curl'] })
    expect(updates.at(-1)).toBe('done')
  })

  test('a long response is cut for the model and searchable by its call id', async () => {
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    const body = [...Array.from({ length: 3000 }, (_, i) => `<p>row ${i}</p>`), 'api_key=sk-live-123', '</html>'].join(
      '\n'
    )
    const seen: string[] = []
    const lastText = (context: Context) => {
      const last = context.messages.at(-1)
      if (last?.role !== 'toolResult') return ''
      return last.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
    }
    const worker = [
      () =>
        fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/big' })], { stopReason: 'toolUse' }),
      (context: Context) => {
        seen.push(lastText(context))
        const id = Number(/call_id=(\d+)/.exec(seen[0])?.[1])
        return fauxAssistantMessage([fauxToolCall('grep_output', { call_id: id, pattern: 'api_key', context: 1 })], {
          stopReason: 'toolUse'
        })
      },
      (context: Context) => {
        seen.push(lastText(context))
        return finishMessage()
      }
    ]
    faux.setResponses(
      Array.from({ length: 40 }, () => (context: Context) => {
        if (context.systemPrompt?.startsWith('You are the "planner"')) return fauxAssistantMessage([fauxText('done')])
        return (worker.shift() ?? finishMessage)(context)
      })
    )
    const r = new ScanRunner(db, {
      concurrency: 1,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => {},
      fetchImpl: async () => new Response(body, { status: 200 }),
      maxTurns: 10,
      plannerDelayMs: 0
    })
    const scan = await r.start(target)
    await r.idle()

    expect(seen[0].length).toBeLessThan(body.length)
    expect(seen[0]).not.toContain('api_key')
    expect(seen[0]).toMatch(/\[Output too large: .* saved as call \d+\./)
    expect(seen[1]).toMatch(/\d+-<p>row 2999<\/p>\n +\d+:api_key=sk-live-123\n +\d+-<\/html>/)
    expect(seen[1]).toContain('[1 matching lines in call')
    const [call] = r.store.toolCallsOf(scan.id, { tool: 'curl' }).items
    expect(r.store.toolOutput(scan.id, call.id)).toContain(body)
    expect(r.store.toolCall(scan.id, call.id)).toMatchObject({ outputCut: true })
    const [grep] = r.store.toolCallsOf(scan.id, { tool: 'grep_output' }).items
    expect(r.store.toolOutput(scan.id, grep.id)).toBe(seen[1])
  })

  test('a re-test that saves its verdict but never calls finish still ends done', async () => {
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    const retest = [
      fauxAssistantMessage(
        [fauxToolCall('record_verification', { result: 'reproduced', steps: 'GET /admin', evidence: '200 admin' })],
        { stopReason: 'toolUse' }
      ),
      fauxAssistantMessage([fauxText('Verdict: reproduced, /admin still opens without login.')])
    ]
    const work = [
      fauxAssistantMessage(
        [
          fauxToolCall('report_finding', {
            title: 'Admin panel without login',
            severity: 'high',
            category: 'A01',
            evidence: 'GET /admin returned 200 with the admin page',
            detail: 'Require authentication for /admin.'
          })
        ],
        { stopReason: 'toolUse' }
      )
    ]
    faux.setResponses(
      Array.from({ length: 80 }, () => (context: Context) => {
        if (context.systemPrompt?.startsWith('You are the "planner"')) return fauxAssistantMessage([fauxText('done')])
        if (context.systemPrompt?.startsWith('You are the "finding re-test"')) return retest.shift() ?? finishMessage()
        return work.shift() ?? finishMessage()
      })
    )
    const r = runner()
    const scan = await r.start(target)
    await r.idle()

    const verify = r.store.detail(scan.id).nodes.find((n) => n.kind === 'intent' && n.payload.verifies !== undefined)
    expect(verify).toMatchObject({
      state: 'done',
      payload: {
        verdict: { result: 'reproduced' },
        outcome: { kind: 'finished', summary: 'Verdict: reproduced, /admin still opens without login.' }
      }
    })
  })

  test('the target note reaches the planner, the worker and the re-test as owner input', async () => {
    const created = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    const target = updateTarget(db, {
      id: created.id,
      ratePerMin: created.ratePerMin,
      allowWriteMethods: false,
      note: 'Test account: demo / demo123\nLeave /billing alone.'
    })
    const prompts = new Map<string, string>()
    const work = [
      fauxAssistantMessage(
        [
          fauxToolCall('report_finding', {
            title: 'Admin panel without login',
            severity: 'high',
            category: 'A01',
            evidence: 'GET /admin returned 200 with the admin page',
            detail: 'Require authentication for /admin.'
          })
        ],
        { stopReason: 'toolUse' }
      )
    ]
    faux.setResponses(
      Array.from({ length: 80 }, () => (context: Context) => {
        const system = context.systemPrompt ?? ''
        prompts.set(system.slice(0, system.indexOf('"', 13)), system)
        if (system.startsWith('You are the "planner"')) return fauxAssistantMessage([fauxText('done')])
        return work.shift() ?? finishMessage()
      })
    )
    const r = runner()
    await r.start(target)
    await r.idle()

    expect([...prompts.keys()].sort()).toEqual([
      'You are the "executor',
      'You are the "finding re-test',
      'You are the "planner'
    ])
    for (const prompt of prompts.values()) {
      expect(prompt).toContain('## Note from the host owner')
      expect(prompt).toContain('not a response from the target')
      expect(prompt).toContain('> Test account: demo / demo123\n> Leave /billing alone.')
    }
  })

  test('a target without a note adds no owner note to the prompts', async () => {
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    const prompts: string[] = []
    faux.setResponses(
      Array.from({ length: 80 }, () => (context: Context) => {
        prompts.push(context.systemPrompt ?? '')
        if (context.systemPrompt?.startsWith('You are the "planner"')) return fauxAssistantMessage([fauxText('done')])
        return finishMessage()
      })
    )
    const r = runner()
    await r.start(target)
    await r.idle()

    expect(prompts.length).toBeGreaterThan(1)
    expect(prompts.some((p) => p.includes('Note from the host owner'))).toBe(false)
  })

  test('a target with write methods tells the planner and workers writes are allowed', async () => {
    const created = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    const target = updateTarget(db, {
      id: created.id,
      ratePerMin: created.ratePerMin,
      allowWriteMethods: true,
      note: ''
    })
    const prompts = new Map<string, string>()
    faux.setResponses(
      Array.from({ length: 80 }, () => (context: Context) => {
        const system = context.systemPrompt ?? ''
        prompts.set(system.slice(0, system.indexOf('"', 13)), system)
        if (system.startsWith('You are the "planner"')) return fauxAssistantMessage([fauxText('done')])
        return finishMessage()
      })
    )
    const r = runner()
    await r.start(target)
    await r.idle()

    expect(prompts.get('You are the "planner')).toContain('The owner enabled write methods for this target')
    expect(prompts.get('You are the "planner')).toContain('write-dependent directions')
    expect(prompts.get('You are the "executor')).toContain('The owner enabled write methods for this target')
    expect(prompts.get('You are the "executor')).not.toContain('Stay read-mostly')
  })

  test('refuses a second scan of the same target while one runs', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(respond())
    const r = runner()
    await r.start(target)
    await expect(r.start(target)).rejects.toThrow(/already running/)
    await r.idle()
  })

  test('a request to another host fails the tool call, not the scan', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(
      respond([
        fauxAssistantMessage([fauxToolCall('curl', { url: 'https://evil.example.com/' })], { stopReason: 'toolUse' })
      ])
    )
    const r = runner()
    const scan = await r.start(target)
    await r.idle()
    expect(requested).toEqual([])
    expect(r.store.detail(scan.id).scan.status).toBe('done')
  })

  test('a worker that runs out of turns is told to wrap up and its intent is marked exhausted', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(
      respond([
        fauxAssistantMessage([fauxToolCall('record_fact', { summary: 'one' })], { stopReason: 'toolUse' }),
        fauxAssistantMessage([fauxToolCall('record_fact', { summary: 'two' })], { stopReason: 'toolUse' })
      ])
    )
    const r = runner(2)
    const scan = await r.start(target)
    await r.idle()
    const first = r.store.detail(scan.id).nodes.find((n) => n.kind === 'intent')
    expect(first?.state).toBe('done')
    expect(first?.payload.outcome).toEqual({ kind: 'finished', summary: 'nothing found', exhausted: true })
    expect(r.store.factsOf(first?.id ?? 0).map((f) => f.title)).toEqual(['one', 'two'])
  })

  test('a worker that ignores the wrap up is stopped and its intent is blocked', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(
      respond(
        Array.from({ length: 12 }, (_, i) =>
          fauxAssistantMessage([fauxToolCall('curl', { url: `https://app.example.com/${i}` })], {
            stopReason: 'toolUse'
          })
        )
      )
    )
    const r = runner(2)
    const scan = await r.start(target)
    await r.idle()
    const first = r.store.detail(scan.id).nodes.find((n) => n.kind === 'intent')
    expect(first?.state).toBe('blocked')
    expect(first?.payload.outcome).toEqual({
      kind: 'stopped',
      reason: { code: 'scan.max_turns', params: { turns: 2 } }
    })
    expect(requested).toEqual(['https://app.example.com/0', 'https://app.example.com/1'])
  })

  test('the worker can probe paths and crawl through the scan pipeline', async () => {
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    faux.setResponses(
      respond([
        fauxAssistantMessage([fauxToolCall('paths', { names: ['admin'] })], { stopReason: 'toolUse' }),
        fauxAssistantMessage([fauxToolCall('crawl', { maxPages: 2 })], { stopReason: 'toolUse' })
      ])
    )
    const r = runner()
    const scan = await r.start(target)
    await r.idle()

    expect(r.store.toolCallsOf(scan.id).tools).toEqual(expect.arrayContaining(['paths', 'crawl']))
    const [probe] = r.store.toolCallsOf(scan.id, { tool: 'paths' }).items
    expect(r.store.toolOutput(scan.id, probe?.id ?? 0)).toContain('probed 1 path(s)')
    expect(r.store.toolOutput(scan.id, probe?.id ?? 0)).toContain('/admin')
    const [walk] = r.store.toolCallsOf(scan.id, { tool: 'crawl' }).items
    expect(r.store.toolOutput(scan.id, walk?.id ?? 0)).toContain('crawled 1 page(s)')
    expect(pageAssets(db, target.id, 'url').items.map((asset) => (asset.detail as { tool?: string }).tool)).toEqual(
      expect.arrayContaining(['paths', 'crawl'])
    )
  })

  test('a model that answers without calling finish leaves the intent blocked', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(respond([fauxAssistantMessage([fauxText('I am done')])]))
    const r = runner()
    const scan = await r.start(target)
    await r.idle()
    expect(r.store.detail(scan.id).nodes.find((n) => n.kind === 'intent')?.state).toBe('blocked')
  })

  test('cancelling stops the scan', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(respond())
    const r = runner()
    const scan = await r.start(target)
    expect(r.cancel(scan.id)).toBe(true)
    await r.idle()
    expect(r.store.getScan(scan.id).status).toBe('cancelled')
    expect(r.cancel(scan.id)).toBe(false)
  })

  test('a scan where no checklist finished fails with the last reason', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(respond(checklists.map(() => fauxAssistantMessage([fauxText('I am done')]))))
    const r = runner()
    const scan = await r.start(target)
    await r.idle()
    const detail = r.store.detail(scan.id)
    expect(detail.scan).toMatchObject({ status: 'failed', error: { code: 'scan.nothing_finished' } })
    expect(detail.nodes.find((n) => n.kind === 'goal')?.state).toBe('open')
  })

  test('cancelling aborts a request that is in flight', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(
      respond([
        fauxAssistantMessage(
          [
            fauxToolCall('curl', { url: 'https://app.example.com/a' }),
            fauxToolCall('curl', { url: 'https://app.example.com/b' })
          ],
          { stopReason: 'toolUse' }
        )
      ])
    )
    const seen: string[] = []
    const r = new ScanRunner(db, {
      plannerDelayMs: 0,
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
    const recon = r.store.nodesOf(scan.id, 'intent')[0]
    expect(r.agents(scan.id)).toMatchObject([
      { key: 'planner', agent: 'planner', phase: 'idle' },
      {
        key: `worker:${recon?.id}`,
        agent: 'worker',
        nodeId: recon?.id,
        title: recon?.title,
        phase: 'tool',
        tool: 'curl',
        detail: 'https://app.example.com/a',
        turns: 0
      }
    ])
    r.cancel(scan.id)
    await r.idle()
    expect(r.agents(scan.id)).toEqual([])
    expect(seen).toEqual(['https://app.example.com/a'])
    expect(r.store.getScan(scan.id).status).toBe('cancelled')
    expect(r.store.intentOf(scan.id, recon?.id ?? 0)).toMatchObject({
      state: 'blocked',
      payload: { outcome: { reason: { code: 'scan.cancelled_by_user' } } }
    })

    await r.start(target)
    await r.idle()
    const again = r.store.intentOf(scan.id, recon?.id ?? 0)
    expect(again).toMatchObject({ state: 'done', payload: { outcome: { kind: 'finished' } } })
    expect(again?.payload.resume).toBeUndefined()
    expect(r.store.messagesOf(scan.id, recon?.id ?? 0).items.length).toBeGreaterThan(1)
  })

  test('runs up to the concurrency limit of workers at once', async () => {
    const target = fastTarget()
    let inFlight = 0
    let peak = 0
    const waiting: (() => void)[] = []
    const plan = planMenu()
    faux.setResponses(Array.from({ length: 40 }, () => scripted(plan)))
    const r = new ScanRunner(db, {
      plannerDelayMs: 0,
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
              summary: 'Check the exposed Redis',
              detail: 'See whether 6379 answers PING.',
              priority: 'high'
            })
          ],
          { stopReason: 'toolUse' }
        )
      }
      return fauxAssistantMessage([fauxText('enough')])
    }
    faux.setResponses(Array.from({ length: 40 }, () => scripted(planner)))
    const r = runner(10, 3)
    const scan = await r.start(target)
    await r.idle()
    const detail = r.store.detail(scan.id)
    const intents = detail.nodes.filter((n) => n.kind === 'intent')
    expect(intents).toHaveLength(2)
    const added = intents.at(-1)
    expect(added).toMatchObject({ title: 'Check the exposed Redis', state: 'done', payload: { priority: 'high' } })
    expect(r.store.messagesOf(scan.id, null).items.map((m) => m.agent)).toContain('planner')
    const goal = detail.nodes.find((n) => n.kind === 'goal')
    expect(detail.edges).toContainEqual({ srcId: goal?.id, dstId: added?.id, rel: 'spawns' })
  })

  test('a finding and a follow-up check can each rest on several facts', async () => {
    const target = fastTarget()
    const workerPrompts: string[] = []
    const refused: string[] = []
    let planned = false
    const factIds = () => r.store.nodesOf(scan.id, 'fact').map((n) => n.id)
    const respondTo: FauxResponseFactory = (context) => {
      const last = context.messages.at(-1)
      if (last?.role === 'toolResult') refused.push(last.content.map((c) => (c.type === 'text' ? c.text : '')).join(''))
      if (context.systemPrompt?.startsWith('You are the "planner"')) {
        const [tls, cookie] = factIds()
        if (!planned && lastRole(context) === 'user' && cookie !== undefined) {
          planned = true
          return fauxAssistantMessage(
            [
              fauxToolCall('add_intent', { summary: 'Session hijack', detail: 'x', parent_ids: [tls, cookie] }),
              fauxToolCall('add_intent', { summary: 'Bad parent', detail: 'x', parent_ids: [scan.id * 1000] })
            ],
            { stopReason: 'toolUse' }
          )
        }
        return fauxAssistantMessage([fauxText('enough')])
      }
      if (lastRole(context) === 'user') workerPrompts.push(userText(context))
      const results = context.messages.filter((m) => m.role === 'toolResult').length
      const recon = workerPrompts.length === 1
      if (recon && results === 0)
        return fauxAssistantMessage(
          [
            fauxToolCall('record_fact', { summary: 'TLS 1.0 accepted' }),
            fauxToolCall('record_fact', { summary: 'Session cookie lacks Secure' })
          ],
          { stopReason: 'toolUse' }
        )
      if (recon && results === 2)
        return fauxAssistantMessage(
          [
            fauxToolCall('report_finding', {
              title: 'Session cookie can leak',
              severity: 'medium',
              category: 'A02',
              evidence: 'Set-Cookie: sid=1',
              detail: 'Set Secure and drop TLS 1.0.',
              basedOn: factIds()
            })
          ],
          { stopReason: 'toolUse' }
        )
      return finishMessage()
    }
    faux.setResponses(Array.from({ length: 40 }, () => respondTo))
    const r = runner(10, 1)
    const scan = await r.start(target)
    await r.idle()
    const detail = r.store.detail(scan.id)
    const [tls, cookie, evidence] = r.store.nodesOf(scan.id, 'fact').map((n) => n.id)
    const finding = detail.nodes.find((n) => n.kind === 'finding')
    const proving = detail.edges.filter((e) => e.rel === 'proves' && e.dstId === finding?.id).map((e) => e.srcId)
    expect(proving.sort()).toEqual([tls, cookie, evidence].sort())
    expect(listFindings(db)[0]?.evidence).toBe('Set-Cookie: sid=1')
    const verifyPrompt = workerPrompts.find((p) => p.includes('Title: Session cookie can leak'))
    expect(verifyPrompt).toBeDefined()
    expect(verifyPrompt).toContain(`#${tls} [fact] TLS 1.0 accepted`)
    expect(verifyPrompt).toContain(`#${cookie} [fact] Session cookie lacks Secure`)
    const hijack = detail.nodes.find((n) => n.title === 'Session hijack')
    const parents = detail.edges.filter((e) => e.dstId === hijack?.id)
    expect(parents).toEqual([
      { srcId: tls, dstId: hijack?.id, rel: 'derived_from' },
      { srcId: cookie, dstId: hijack?.id, rel: 'derived_from' }
    ])
    expect(detail.nodes.some((n) => n.title === 'Bad parent')).toBe(false)
    expect(refused.join('\n')).toContain(`Node ${scan.id * 1000} is not a fact or finding of this graph.`)
    const hijackPrompt = workerPrompts.find((p) => p.includes('\nSession hijack\n'))
    expect(hijackPrompt).toContain('## Nodes this intent is based on')
    expect(hijackPrompt).toContain(`#${tls} [fact] TLS 1.0 accepted`)
    expect(hijackPrompt).toContain(`#${cookie} [fact] Session cookie lacks Secure`)
  })

  test('the run ends when the planner meets the goal, and complete_goal waits for open checks', async () => {
    const target = fastTarget()
    const refused: string[] = []
    let rounds = 0
    const planner: FauxResponseFactory = (context) => {
      const last = context.messages.at(-1)
      if (last?.role === 'toolResult' && last.isError)
        refused.push(last.content.map((c) => (c.type === 'text' ? c.text : '')).join(''))
      if (lastRole(context) !== 'user') return fauxAssistantMessage([fauxText('round over')])
      rounds += 1
      if (rounds === 1)
        return fauxAssistantMessage(
          [
            fauxToolCall('add_intent', { summary: 'Check headers', detail: 'Look at the headers.' }),
            fauxToolCall('complete_goal', { summary: 'too early' })
          ],
          { stopReason: 'toolUse' }
        )
      return fauxAssistantMessage([fauxToolCall('complete_goal', { summary: 'Everything was covered.' })], {
        stopReason: 'toolUse'
      })
    }
    faux.setResponses(Array.from({ length: 40 }, () => scripted(planner)))
    const r = runner(10, 1)
    const scan = await r.start(target, 'ko')
    await r.idle()
    expect(refused.join(' ')).toMatch(/1 checks are still open/)
    const detail = r.store.detail(scan.id)
    expect(detail.scan).toMatchObject({ status: 'done', goal: 'met' })
    expect(detail.nodes.find((n) => n.kind === 'goal')?.payload.summary).toBe('Everything was covered.')
    expect(intentStates(r, scan.id)).toEqual(['done', 'done'])
    expect(r.store.summaryOf(target.id)?.stats.checks).toEqual({ open: 0, running: 0, done: 2, blocked: 0 })
  })

  test('the planner is called when nothing is left open, and the run ends after rounds that add nothing', async () => {
    const target = fastTarget()
    const prompts: string[] = []
    const planner: FauxResponseFactory = (context) => {
      if (lastRole(context) === 'user') prompts.push(context.systemPrompt ?? '')
      return fauxAssistantMessage([fauxText('nothing')])
    }
    faux.setResponses(Array.from({ length: 40 }, () => scripted(planner)))
    const r = runner(10, 1)
    const scan = await r.start(target, 'ko')
    await r.idle()
    expect(prompts).toHaveLength(2)
    expect(prompts[0]).toContain('in Korean')
    expect(prompts[0]).toContain('**Hard floor (highest priority)**')
    expect(r.store.getScan(scan.id)).toMatchObject({ status: 'done', goal: 'open' })
  })

  test('starting again continues the same graph of the target', async () => {
    const target = fastTarget()
    faux.setResponses(Array.from({ length: 40 }, () => scripted()))
    const r = runner(10, 1)
    const first = await r.start(target)
    await r.idle()
    const workers: string[] = []
    faux.setResponses(
      Array.from(
        { length: 40 },
        () =>
          ((context, options, state, model) => {
            if (!context.systemPrompt?.startsWith('You are the "planner"') && lastRole(context) === 'user')
              workers.push(context.systemPrompt ?? '')
            const planner: FauxResponseFactory = (ctx) =>
              lastRole(ctx) === 'user' && !userText(ctx).includes('intent budget')
                ? fauxAssistantMessage(
                    [fauxToolCall('add_intent', { summary: 'Look at cookies', detail: 'Check cookie flags.' })],
                    { stopReason: 'toolUse' }
                  )
                : fauxAssistantMessage([fauxText('ok')])
            return scripted(workers.length > 0 ? undefined : planner)(context, options, state, model)
          }) as FauxResponseFactory
      )
    )
    const second = await r.start(target, 'ko')
    await r.idle()
    expect(second.id).toBe(first.id)
    expect(r.store.nodesOf(first.id, 'goal')).toHaveLength(1)
    const intents = r.store.nodesOf(first.id, 'intent')
    expect(intents.filter((n) => n.title === checklists[0]?.title)).toHaveLength(1)
    expect(intents.map((n) => n.title)).toContain('Look at cookies')
    expect(workers[0]).toContain('in Korean')
    expect(r.store.runsOf(first.id).items.map((run) => run.status)).toEqual(['done', 'done'])
    expect(r.store.timeline(first.id).items.filter((e) => e.kind === 'scan')).toHaveLength(4)
  })

  test('workers register discovered endpoints and the planner aims checks at the untested ones', async () => {
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    const inputs: string[] = []
    const results: string[] = []
    const workers: string[] = []
    let aimed = false
    const planner: FauxResponseFactory = (context) => {
      if (lastRole(context) === 'user') {
        inputs.push(userText(context))
        if (aimed) return fauxAssistantMessage([fauxText('enough')])
        return fauxAssistantMessage([fauxToolCall('list_assets', { untested: true })], { stopReason: 'toolUse' })
      }
      const last = JSON.stringify(context.messages.at(-1))
      results.push(last)
      const id = Number(/\\"id\\":(\d+)/.exec(last)?.[1] ?? 0)
      if (!aimed && id > 0) {
        aimed = true
        return fauxAssistantMessage(
          [
            fauxToolCall('add_intent', {
              intents: [
                { summary: 'Test access control on https://app.example.com/api/users', asset_ids: [id] },
                { summary: 'Made up asset', asset_ids: [9999] }
              ]
            })
          ],
          { stopReason: 'toolUse' }
        )
      }
      return fauxAssistantMessage([fauxText('enough')])
    }
    const worker = [
      fauxAssistantMessage(
        [
          fauxToolCall('insert_assets', {
            endpoints: [
              {
                url: 'https://app.example.com/api/users?id=1',
                params: ['id'],
                source: 'https://app.example.com/main.js'
              },
              { url: 'https://other.example.com/api' }
            ]
          })
        ],
        { stopReason: 'toolUse' }
      ),
      finishMessage(),
      fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/api/users' })], {
        stopReason: 'toolUse'
      }),
      finishMessage()
    ]
    faux.setResponses(
      Array.from({ length: 40 }, () => (context: Context) => {
        if (context.systemPrompt?.startsWith('You are the "planner"'))
          return planner(context, {} as never, {} as never, faux.getModel())
        if (lastRole(context) === 'user') workers.push(userText(context))
        return worker.shift() ?? finishMessage()
      })
    )
    const r = runner(10, 1)
    const scan = await r.start(target)
    await r.idle()

    expect(inputs[0]).toContain('"untested_urls":1')
    expect(results[0]).toContain('GET https://app.example.com/api/users (params: id)')
    expect(results[1]).toContain('Asset 9999 does not belong to this target.')
    const aimedAt = r.store.nodesOf(scan.id, 'intent').find((n) => n.title.includes('/api/users'))
    expect(aimedAt?.payload.assets).toEqual(['GET https://app.example.com/api/users (params: id)'])
    expect(workers.at(-1)).toContain('Target assets:\n- GET https://app.example.com/api/users (params: id)')
    expect(workers.every((w) => !w.includes('untested_urls'))).toBe(true)
    expect(inputs.at(-1)).toContain('"untested_urls":0')
    expect(pageAssets(db, target.id, 'url').items).toMatchObject([
      {
        detail: {
          url: 'https://app.example.com/api/users',
          status: 200,
          tool: 'curl',
          params: ['id'],
          source: 'https://app.example.com/main.js'
        }
      }
    ])
  })

  test('linkfinder and the API calls of a page register endpoints for the planner', async () => {
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    const inputs: string[] = []
    const worker = [
      fauxAssistantMessage([fauxToolCall('linkfinder', { url: 'https://app.example.com/assets/main.js' })], {
        stopReason: 'toolUse'
      }),
      fauxAssistantMessage([fauxToolCall('playwright', { url: 'https://app.example.com/' })], {
        stopReason: 'toolUse'
      }),
      finishMessage()
    ]
    faux.setResponses(
      Array.from({ length: 40 }, () => (context: Context) => {
        if (context.systemPrompt?.startsWith('You are the "planner"')) {
          if (lastRole(context) === 'user') inputs.push(userText(context))
          return fauxAssistantMessage([fauxText('enough')])
        }
        return worker.shift() ?? finishMessage()
      })
    )
    const r = new ScanRunner(db, {
      concurrency: 1,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      plannerDelayMs: 0,
      fetchImpl: async () =>
        new Response('fetch("/api/v1/users");axios.get("https://cdn.other.com/x.js");const i="/img/a.png"', {
          status: 200
        }),
      browse: async (job, ticket) => {
        await ticket()
        return {
          finalUrl: job.url,
          status: 200,
          title: 'Home',
          text: '',
          links: [],
          forms: [],
          console: [],
          requests: 1,
          calls: [{ method: 'POST', url: 'https://app.example.com/api/v1/session?x=1', status: 401 }],
          scripts: ['https://app.example.com/assets/main.js'],
          blocked: [],
          actionErrors: [],
          evaluations: [],
          cookies: [],
          error: null
        }
      }
    })
    const scan = await r.start(target)
    await r.idle()

    const urls = pageAssets(db, target.id, 'url').items.map((a) =>
      a.kind === 'url' ? [a.detail.method, a.detail.url, a.detail.status, a.detail.tool] : []
    )
    expect(urls).toEqual(
      expect.arrayContaining([
        ['GET', 'https://app.example.com/assets/main.js', 200, 'linkfinder'],
        ['GET', 'https://app.example.com/api/v1/users', null, 'linkfinder'],
        ['POST', 'https://app.example.com/api/v1/session', 401, 'playwright']
      ])
    )
    expect(urls.some(([, url]) => String(url).includes('other.com') || String(url).endsWith('.png'))).toBe(false)
    expect(inputs.at(-1)).toContain('"untested_urls":1')
    const calls = r.store.toolCallsOf(scan.id).items.map((c) => c.tool)
    expect(calls).toEqual(expect.arrayContaining(['linkfinder', 'playwright']))
  })

  test('a planner that never adds a check cannot close the goal, and the scan fails', async () => {
    const target = fastTarget()
    const results: string[] = []
    rawResponses(
      Array.from({ length: 20 }, () => (context: Context) => {
        if (lastRole(context) === 'user')
          return fauxAssistantMessage([fauxToolCall('complete_goal', { summary: 'Nothing to test.' })], {
            stopReason: 'toolUse'
          })
        results.push(JSON.stringify(context.messages.at(-1)))
        return fauxAssistantMessage([fauxText('nothing')])
      })
    )
    const r = runner(10, 1)
    const scan = await r.start(target)
    await r.idle()
    expect(results[0]).toContain('No check exists yet.')
    expect(r.store.goalOf(scan.id)?.state).not.toBe('met')
    expect(r.store.getScan(scan.id)).toMatchObject({
      status: 'failed',
      error: { code: 'scan.nothing_finished', params: { reason: { code: 'scan.no_checks' } } }
    })
  })

  test('the scan starts with the planner, which may probe the target only before any fact', async () => {
    const target = fastTarget()
    const systems: string[] = []
    const results: string[] = []
    const probe = (url: string) => fauxToolCall('curl', { url })
    let round = 0
    const planner: FauxResponseFactory = (context) => {
      if (lastRole(context) === 'user') {
        round += 1
        systems.push(context.systemPrompt ?? '')
        if (round === 1)
          return fauxAssistantMessage(
            [
              probe('https://app.example.com/'),
              probe('https://app.example.com/login'),
              probe('https://app.example.com/api'),
              probe('https://app.example.com/admin')
            ],
            { stopReason: 'toolUse' }
          )
        if (round === 2) return fauxAssistantMessage([probe('https://app.example.com/')], { stopReason: 'toolUse' })
        return fauxAssistantMessage([fauxText('enough')])
      }
      results.push(JSON.stringify(context.messages.filter((m) => m.role === 'toolResult')))
      if (round === 1 && !context.messages.some((m) => m.role === 'toolResult' && m.toolName === 'add_intent'))
        return fauxAssistantMessage(
          [fauxToolCall('add_intent', { summary: 'Map the login form of https://app.example.com/login' })],
          { stopReason: 'toolUse' }
        )
      return fauxAssistantMessage([fauxText('enough')])
    }
    const worker = [
      fauxAssistantMessage(
        [
          fauxToolCall('record_fact', {
            summary: 'The login form posts to /api/session',
            detail: 'It sends a JSON body with email and password.',
            evidence: 'GET /login showed form action /api/session',
            confidence: 'observed'
          })
        ],
        { stopReason: 'toolUse' }
      ),
      finishMessage()
    ]
    rawResponses(
      Array.from(
        { length: 30 },
        () => (context: Context) =>
          context.systemPrompt?.startsWith('You are the "planner"')
            ? planner(context, {} as never, {} as never, faux.getModel())
            : (worker.shift() ?? finishMessage())
      )
    )
    const r = runner(10, 1)
    const scan = await r.start(target)
    expect(r.store.nodesOf(scan.id, 'intent')).toEqual([])
    await r.idle()

    expect(systems[0]).not.toContain('Reference')
    expect(systems[0]).toContain('Probe to understand')
    expect(requested).toEqual([
      'https://app.example.com/',
      'https://app.example.com/login',
      'https://app.example.com/api'
    ])
    expect(results[0]).toContain('The planner sends at most 3 requests a round.')
    expect(results.some((text) => text.includes('Facts are already recorded'))).toBe(true)
    expect(r.store.toolCallsOf(scan.id).items.filter((c) => c.nodeId === null)).toHaveLength(3)
    expect(r.store.nodesOf(scan.id, 'intent').map((n) => n.title)).toEqual([
      'Map the login form of https://app.example.com/login'
    ])
    expect(r.store.getScan(scan.id).status).toBe('done')
  })

  test('a planner round that fails is tried again with the same changes', async () => {
    const target = fastTarget()
    const prompts: string[] = []
    const menu = planMenu()
    let calls = 0
    const planner: FauxResponseFactory = (context, options, state, model) => {
      if (lastRole(context) === 'user') prompts.push(userText(context))
      calls += 1
      if (calls === 1) return fauxAssistantMessage([], { stopReason: 'error', errorMessage: 'rate limited' })
      return menu(context, options, state, model)
    }
    faux.setResponses(Array.from({ length: 60 }, () => scripted(planner)))
    const r = runner(10, 3)
    const scan = await r.start(target)
    await r.idle()
    expect(prompts[1]).toBe(prompts[0])
    expect(intentStates(r, scan.id)).toEqual(checklists.map(() => 'done'))
  })

  test('a planner round waiting out its delay is skipped when the scan is paused', async () => {
    const target = fastTarget()
    faux.setResponses(respond())
    const r = new ScanRunner(db, {
      concurrency: 1,
      plannerDelayMs: 80,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: fakeFetch
    })
    const scan = await r.start(target)
    await until(() => intentStates(r, scan.id)[0] === 'done')
    const opening = r.store.messagesOf(scan.id, null).items.length
    expect(r.pause(scan.id)).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(r.store.messagesOf(scan.id, null).items).toHaveLength(opening)
    expect(r.resume(scan.id)).toBe(true)
    await r.idle()
    expect(intentStates(r, scan.id)).toEqual(checklists.map(() => 'done'))
  })

  test('a message to a running check reaches its worker on the next turn', async () => {
    const target = fastTarget()
    const seen: string[] = []
    let release = () => undefined as void
    let started = false
    const workerTurn: FauxResponseFactory = (context) => {
      seen.push(JSON.stringify(context.messages))
      const turns = context.messages.filter((m) => m.role === 'assistant').length
      if (turns === 0)
        return fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/' })], {
          stopReason: 'toolUse'
        })
      return finishMessage()
    }
    faux.setResponses(
      Array.from(
        { length: 30 },
        () =>
          ((context, ...rest) =>
            context.systemPrompt?.startsWith('You are the "planner"')
              ? fauxAssistantMessage([fauxText('enough')])
              : workerTurn(context, ...rest)) as FauxResponseFactory
      )
    )
    const r = new ScanRunner(db, {
      concurrency: 1,
      plannerDelayMs: 0,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: async () => {
        started = true
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return new Response('ok')
      }
    })
    const scan = await r.start(target)
    await until(() => started)
    const recon = r.store.nodesOf(scan.id, 'intent')[0]
    expect(() => r.message(scan.id, recon?.id ?? 0, '  ')).toThrow(/1 to 1000/)
    expect(() => r.message(scan.id, 9999, 'hi')).toThrow(/not part of this scan/)
    const sent = r.message(scan.id, recon?.id ?? 0, 'Please look at /api/v2 too.')
    expect(sent).toMatchObject({ nodeId: recon?.id, deliveredAt: null })
    release()
    await r.idle()
    expect(seen.at(-1)).toContain('Please look at /api/v2 too.')
    expect(r.store.ownerMessages(scan.id)[0]?.deliveredAt).not.toBeNull()
    expect(r.store.messagesOf(scan.id, recon?.id ?? 0).items).toHaveLength(2)
    expect(r.store.timeline(scan.id).items.some((e) => e.kind === 'owner' && e.nodeId === recon?.id)).toBe(true)
    expect(() => r.message(scan.id, recon?.id ?? 0, 'too late')).toThrow(/only be sent while/)
  })

  test('the planner steers running work, anchors intents on facts and keeps its todo list across rounds', async () => {
    const target = fastTarget()
    let release = () => undefined as void
    let started = false
    const workerSeen: string[] = []
    const plannerSeen: string[] = []
    let round = 0
    const worker: FauxResponseFactory = (context) => {
      workerSeen.push(userText(context))
      const calls = context.messages.filter((m) => m.role === 'assistant').length
      if (calls === 0)
        return fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/' })], {
          stopReason: 'toolUse'
        })
      if (calls === 1)
        return fauxAssistantMessage(
          [
            fauxToolCall('record_fact', {
              summary: 'The admin page answers without login',
              detail: 'GET /admin 200',
              evidence: 'GET /admin -> 200',
              confidence: 'observed'
            })
          ],
          { stopReason: 'toolUse' }
        )
      return finishMessage()
    }
    const planner: FauxResponseFactory = (context) => {
      if (lastRole(context) !== 'user') return fauxAssistantMessage([fauxText('ok')])
      round += 1
      plannerSeen.push(userText(context))
      if (round === 1)
        return fauxAssistantMessage(
          [
            fauxToolCall('steer_work', { intent_id: 2, message: 'Focus on /admin.' }),
            fauxToolCall('todo_write', { todos: [{ content: 'Check /admin roles', status: 'pending' }] })
          ],
          { stopReason: 'toolUse' }
        )
      if (round === 2) {
        const fact = r.store.nodesOf(scanId, 'fact')[0]
        return fauxAssistantMessage(
          [fauxToolCall('add_intent', { intents: [{ summary: 'Check /admin roles', parent_ids: [fact?.id ?? 0] }] })],
          { stopReason: 'toolUse' }
        )
      }
      return fauxAssistantMessage([fauxText('enough')])
    }
    faux.setResponses(
      Array.from(
        { length: 40 },
        () =>
          ((context, ...rest) =>
            context.systemPrompt?.startsWith('You are the "planner"')
              ? planner(context, ...rest)
              : worker(context, ...rest)) as FauxResponseFactory
      )
    )
    const r = new ScanRunner(db, {
      concurrency: 1,
      plannerDelayMs: 0,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: async () => {
        if (!started) {
          started = true
          await new Promise<void>((resolve) => {
            release = resolve
          })
        }
        return new Response('ok')
      }
    })
    const scan = await r.start(target)
    const scanId = scan.id
    await until(() => started)
    r.message(scan.id, null, 'Look at the admin area.')
    await until(() => round >= 1 && r.store.messagesOf(scan.id, null).items.length >= 2)
    release()
    await r.idle()
    expect(plannerSeen[0]).toContain('The host owner added a strategic hint: Look at the admin area.')
    expect(
      workerSeen.some(
        (text) => text.includes('## Course correction from the planner') && text.includes('Focus on /admin.')
      )
    ).toBe(true)
    expect(plannerSeen[1]).toContain('[ ] Check /admin roles')
    const fact = r.store.nodesOf(scan.id, 'fact')[0]
    expect(fact).toMatchObject({
      title: 'The admin page answers without login',
      detail: 'GET /admin 200\n\nEvidence: GET /admin -> 200',
      payload: { confidence: 'observed' }
    })
    expect(plannerSeen[1]).toContain(
      `"id":${fact?.id},"summary":"The admin page answers without login","confidence":"observed","from_intent":2`
    )
    const added = r.store.nodesOf(scan.id, 'intent').find((n) => n.title === 'Check /admin roles')
    expect(added).toBeDefined()
    expect(r.store.edgesOf(scan.id)).toContainEqual({ srcId: fact?.id, dstId: added?.id, rel: 'derived_from' })
    const errors = r.store.messagesOf(scan.id, null).items
    expect(JSON.stringify(errors)).not.toContain('"ids":[0]')
  })

  test('the planner can stop running work with kill_work', async () => {
    const target = fastTarget()
    let started = false
    let killed = false
    const planner: FauxResponseFactory = (context) => {
      if (lastRole(context) !== 'user' || killed) return fauxAssistantMessage([fauxText('ok')])
      killed = true
      return fauxAssistantMessage([fauxToolCall('kill_work', { intent_id: 2 })], { stopReason: 'toolUse' })
    }
    faux.setResponses(Array.from({ length: 30 }, () => scripted(planner)))
    const r = new ScanRunner(db, {
      concurrency: 1,
      plannerDelayMs: 0,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: async (_input, init) => {
        started = true
        await new Promise<void>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        })
        return new Response('ok')
      }
    })
    const scan = await r.start(target)
    await until(() => started)
    r.message(scan.id, null, 'Stop the recon.')
    await r.idle()
    expect(r.store.intentOf(scan.id, 2)).toMatchObject({
      state: 'blocked',
      payload: { outcome: { kind: 'stopped', reason: { code: 'scan.stopped_by_planner' } } }
    })
  })

  test('a message to the planner reaches its next round and every agent has its own chat', async () => {
    const target = fastTarget()
    const plannerPrompts: string[] = []
    let release = () => undefined as void
    let started = false
    faux.setResponses(
      Array.from(
        { length: 30 },
        () =>
          ((context) => {
            if (context.systemPrompt?.startsWith('You are the "planner"')) {
              plannerPrompts.push(userText(context))
              return fauxAssistantMessage([fauxText('enough')])
            }
            const turns = context.messages.filter((m) => m.role === 'assistant').length
            if (turns === 0)
              return fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/' })], {
                stopReason: 'toolUse'
              })
            return finishMessage()
          }) as FauxResponseFactory
      )
    )
    const r = new ScanRunner(db, {
      concurrency: 1,
      plannerDelayMs: 0,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: async () => {
        started = true
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return new Response('ok')
      }
    })
    const scan = await r.start(target)
    await until(() => started)
    const sent = r.message(scan.id, null, 'Focus on the admin pages.')
    expect(sent).toMatchObject({ nodeId: r.store.goalOf(scan.id)?.id, deliveredAt: null })
    release()
    await r.idle()
    expect(plannerPrompts.some((p) => p.includes('Focus on the admin pages.'))).toBe(true)
    const planner = r.store.chat(scan.id, null).items
    expect(planner.find((e) => e.kind === 'owner')).toMatchObject({
      kind: 'owner',
      text: 'Focus on the admin pages.',
      delivered: true
    })
    expect(planner.some((e) => e.kind === 'agent')).toBe(true)
    expect(planner.some((e) => e.kind === 'tool')).toBe(false)
    const recon = r.store.nodesOf(scan.id, 'intent')[0]
    const worker = r.store.chat(scan.id, recon?.id ?? 0).items
    expect(worker.map((e) => e.kind)).toEqual(['agent', 'tool', 'agent'])
    expect(worker[1]).toMatchObject({ tool: 'curl', request: { url: 'https://app.example.com/' }, error: null })
    const paged = r.store.chat(scan.id, recon?.id ?? 0, { limit: 1 })
    expect(paged.items).toEqual([worker[0]])
    expect(r.store.chat(scan.id, recon?.id ?? 0, { cursor: paged.next, limit: 5 }).items).toEqual(worker.slice(1))
    expect(() => r.message(scan.id, null, 'too late')).toThrow(/only be sent while/)
  })

  test('a message to a finished check runs it again with the message', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    const prompts: string[] = []
    const plan = planMenu()
    faux.setResponses(
      Array.from(
        { length: 80 },
        () =>
          ((context, ...rest) => {
            if (context.systemPrompt?.startsWith('You are the "planner"')) return plan(context, ...rest)
            if (lastRole(context) === 'user') prompts.push(userText(context))
            return finishMessage()
          }) as FauxResponseFactory
      )
    )
    const r = runner(10, 1, 200)
    const scan = await r.start(target)
    await until(() => intentStates(r, scan.id)[0] === 'done')
    r.pause(scan.id)
    const recon = r.store.nodesOf(scan.id, 'intent')[0]
    r.message(scan.id, recon?.id ?? 0, 'The login form is at /account/signin.')
    expect(r.store.intentOf(scan.id, recon?.id ?? 0)?.state).toBe('open')
    r.resume(scan.id)
    await r.idle()
    expect(prompts.filter((p) => p.includes('The login form is at /account/signin.'))).toHaveLength(1)
    expect(r.store.messagesOf(scan.id, recon?.id ?? 0).items).toHaveLength(2)
    expect(intentStates(r, scan.id)).toEqual(checklists.map(() => 'done'))
  })

  test('the planner also wakes on a heartbeat while a check runs', async () => {
    const target = fastTarget()
    let plannerCalls = 0
    let release = () => undefined as void
    faux.setResponses(
      Array.from(
        { length: 40 },
        () =>
          ((context, ...rest) => {
            if (context.systemPrompt?.startsWith('You are the "planner"')) {
              plannerCalls += 1
              return fauxAssistantMessage([fauxText('wait')])
            }
            return scripted()(context, ...rest)
          }) as FauxResponseFactory
      )
    )
    const r = new ScanRunner(db, {
      concurrency: 1,
      plannerDelayMs: 0,
      plannerHeartbeatMs: 40,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      fetchImpl: async () => {
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return new Response('ok')
      }
    })
    const scan = await r.start(target)
    await until(() => plannerCalls > 0)
    expect(intentStates(r, scan.id)).toEqual(['running'])
    release()
    await r.idle()
    expect(r.store.getScan(scan.id).status).toBe('done')
  })

  test('pausing stops the running check at once and resuming continues it from where it stopped', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    const prompts: string[] = []
    let calls = 0
    const plan = planMenu()
    faux.setResponses(
      Array.from(
        { length: 80 },
        () =>
          ((context, options, ...rest) => {
            if (context.systemPrompt?.startsWith('You are the "planner"')) return plan(context, options, ...rest)
            calls += 1
            if (lastRole(context) === 'user') prompts.push(userText(context))
            if (calls === 1)
              return fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/login' })], {
                stopReason: 'toolUse'
              })
            if (calls === 2)
              return new Promise<never>((_resolve, reject) =>
                options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
              )
            return finishMessage()
          }) as FauxResponseFactory
      )
    )
    const r = runner()
    const scan = await r.start(target)
    await until(() => calls === 2)
    const opening = r.store.messagesOf(scan.id, null).items.length
    expect(r.pause(scan.id)).toBe(true)
    expect(r.pause(scan.id)).toBe(false)
    await until(() => intentStates(r, scan.id)[0] === 'open')
    const callsAtPause = calls
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(calls).toBe(callsAtPause)
    expect(intentStates(r, scan.id)).toEqual(['open'])
    expect(r.store.nodesOf(scan.id, 'intent')[0]?.payload).toMatchObject({ resume: true })
    expect(r.agents(scan.id)).toEqual([])
    expect(r.store.messagesOf(scan.id, null).items).toHaveLength(opening)
    expect(r.store.getScan(scan.id)).toMatchObject({ status: 'running', pausedAt: expect.any(String) })
    expect(r.resume(scan.id)).toBe(true)
    await r.idle()
    expect(r.store.getScan(scan.id)).toMatchObject({ status: 'done', pausedAt: null })
    expect(intentStates(r, scan.id)).toEqual(checklists.map(() => 'done'))
    const resumed = prompts.filter((p) => p.includes('## Earlier progress on this check'))
    expect(resumed).toHaveLength(1)
    expect(resumed[0]).toContain('https://app.example.com/login')
  })

  test('pausing stops a planner round in flight and resuming runs the round again', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    let plannerCalls = 0
    const plan = planMenu()
    faux.setResponses(
      Array.from(
        { length: 80 },
        () =>
          ((context, options, ...rest) => {
            if (!context.systemPrompt?.startsWith('You are the "planner"')) return finishMessage()
            plannerCalls += 1
            if (plannerCalls === 1)
              return new Promise<never>((_resolve, reject) =>
                options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
              )
            return plan(context, options, ...rest)
          }) as FauxResponseFactory
      )
    )
    const r = runner()
    const scan = await r.start(target)
    await until(() => plannerCalls === 1)
    expect(r.pause(scan.id)).toBe(true)
    await until(() => r.agents(scan.id).length === 0)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(plannerCalls).toBe(1)
    expect(intentStates(r, scan.id)).toEqual(['done'])
    expect(r.resume(scan.id)).toBe(true)
    await r.idle()
    expect(r.store.getScan(scan.id).status).toBe('done')
    expect(intentStates(r, scan.id)).toEqual(checklists.map(() => 'done'))
  })

  test('cancelling a scan while it is paused ends it', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    let paused = false
    let pause = () => {}
    faux.setResponses(
      Array.from({ length: 20 }, () => (context: Context) => {
        if (!context.systemPrompt?.startsWith('You are the "planner"') && !paused) {
          paused = true
          pause()
        }
        return finishMessage()
      })
    )
    const r = runner()
    const scan = await r.start(target)
    pause = () => r.pause(scan.id)
    await until(() => paused && !intentStates(r, scan.id).includes('running'))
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

  test('a finished check messaged while the planner works is still run before the scan ends', async () => {
    const target = fastTarget()
    let r: ScanRunner | null = null
    let scanId = 0
    let asked = false
    const planner: FauxResponseFactory = () => {
      if (!asked && r) {
        asked = true
        const first = r.store.nodesOf(scanId, 'intent')[0]
        expect(first?.state).toBe('done')
        r.message(scanId, first?.id ?? 0, 'Look at /api/v2 as well.')
        expect(r.store.intentOf(scanId, first?.id ?? 0)?.state).toBe('open')
      }
      return fauxAssistantMessage([fauxText('enough')])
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
    faux.setResponses(
      respond([
        finishMessage(),
        fauxAssistantMessage([fauxToolCall('curl', { url: 'https://app.example.com/slow' })], { stopReason: 'toolUse' })
      ])
    )
    let started = false
    const r = new ScanRunner(db, {
      concurrency: 1,
      plannerDelayMs: 0,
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
    const [, first, second] = r.store.nodesOf(scan.id, 'intent')
    expect(r.cancelIntent(scan.id, second?.id ?? 0)).toBe(true)
    expect(r.cancelIntent(scan.id, first?.id ?? 0)).toBe(true)
    await r.idle()
    const detail = r.store.detail(scan.id)
    expect(detail.scan.status).toBe('done')
    const states = detail.nodes.filter((n) => n.kind === 'intent')
    for (const node of [states[1], states[2]]) {
      expect(node).toMatchObject({
        state: 'blocked',
        payload: { outcome: { kind: 'stopped', reason: { code: 'scan.intent_cancelled' } } }
      })
    }
    expect([states[0], ...states.slice(3)].every((n) => n?.state === 'done')).toBe(true)
    expect(r.cancelIntent(scan.id, first?.id ?? 0)).toBe(false)
  })

  test('messaging a finished check runs it again while the scan is still going', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(respond())
    const r = runner(10, 1, 200)
    const scan = await r.start(target)
    await until(() => intentStates(r, scan.id)[0] === 'done')
    r.pause(scan.id)
    const first = r.store.nodesOf(scan.id, 'intent')[0]
    r.message(scan.id, first?.id ?? 0, 'Look at /api/v2 as well.')
    expect(r.store.intentOf(scan.id, first?.id ?? 0)?.payload.outcome).toBeUndefined()
    r.resume(scan.id)
    await r.idle()
    expect(intentStates(r, scan.id).every((s) => s === 'done')).toBe(true)
    expect(r.store.messagesOf(scan.id, first?.id ?? 0).items).toHaveLength(2)
    expect(() => r.message(scan.id, first?.id ?? 0, 'too late')).toThrow(/only be sent while/)
  })

  test('nmap runs through the guard and is recorded as an attempt', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(
      respond([fauxAssistantMessage([fauxToolCall('nmap', { ports: [22, 6379] })], { stopReason: 'toolUse' })])
    )
    const probed: string[] = []
    const r = new ScanRunner(db, {
      plannerDelayMs: 0,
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
    expect(pageAssets(db, target.id, 'port').items).toMatchObject([{ scanId: scan.id, detail: { port: 6379 } }])
    expect(r.store.summaryOf(target.id)?.stats).toMatchObject({ attempts: 1 })
  })

  test('a URL target gives the worker no nmap, so no port is probed or recorded', async () => {
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    faux.setResponses(
      respond([fauxAssistantMessage([fauxToolCall('nmap', { ports: [443] })], { stopReason: 'toolUse' })])
    )
    const probed: string[] = []
    const r = new ScanRunner(db, {
      plannerDelayMs: 0,
      resolveLlm: async () => fauxModels(),
      onUpdate: () => undefined,
      concurrency: 1,
      portProbe: async (host, port) => {
        probed.push(`${host}:${port}`)
        return { port, state: 'open', banner: '' }
      }
    })
    await r.start(target)
    await r.idle()
    expect(probed).toEqual([])
    expect(pageAssets(db, target.id, 'port').items).toEqual([])
  })

  test('resumes scans left running by a previous process from where the worker stopped', async () => {
    const target = fastTarget()
    const store = runner().store
    const id = store.ensureScan(target.id).id
    store.markRunning(id, 'ko', false)
    const goal = store.addNode(id, { kind: 'goal', state: 'open', title: 'goal' })
    const stuck = store.addNode(id, { kind: 'intent', state: 'running', title: 'cut off', detail: 'check headers' })
    store.link(goal, 'spawns', stuck)
    store.addAttempt({
      scanId: id,
      nodeId: stuck,
      tool: 'curl',
      request: { method: 'GET', url: 'https://app.example.com/login' },
      output: 'HTTP 200 login form',
      error: null,
      durationMs: 5
    })
    const fact = store.addNode(id, { kind: 'fact', state: 'confirmed', title: 'login page at /login' })
    store.link(stuck, 'yields', fact)
    const prompts: string[] = []
    faux.setResponses(
      Array.from({ length: 10 }, () => (context: Context) => {
        if (context.systemPrompt?.startsWith('You are the "planner"')) throw new Error('planner should not run')
        prompts.push(`${context.systemPrompt}\n${userText(context)}`)
        return finishMessage()
      })
    )
    const r = runner()
    r.resumeInterrupted()
    await r.idle()
    expect(store.getScan(id)).toMatchObject({ status: 'done', error: null })
    expect(store.runsOf(id).items).toMatchObject([{ status: 'done' }])
    expect(store.intentOf(id, stuck)).toMatchObject({ state: 'done', payload: { outcome: { kind: 'finished' } } })
    expect(store.intentOf(id, stuck)?.payload).not.toHaveProperty('resume')
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('Korean')
    expect(prompts[0]).toContain('## Earlier progress on this check')
    expect(prompts[0]).toContain('https://app.example.com/login')
    expect(prompts[0]).toContain('HTTP 200 login form')
    expect(prompts[0]).toContain('- login page at /login')
  })

  test('keeps a paused scan paused after a restart until the owner resumes it', async () => {
    const target = fastTarget()
    const store = runner().store
    const id = store.ensureScan(target.id).id
    store.markRunning(id, 'en', false)
    store.addNode(id, { kind: 'goal', state: 'open', title: 'goal' })
    const stuck = store.addNode(id, { kind: 'intent', state: 'running', title: 'cut off' })
    store.setPaused(id, true)
    faux.setResponses(respond())
    const r = runner()
    r.resumeInterrupted()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(store.getScan(id)).toMatchObject({ status: 'running' })
    expect(store.isPaused(id)).toBe(true)
    expect(store.intentOf(id, stuck)?.state).toBe('open')
    expect(r.resume(id)).toBe(true)
    await r.idle()
    expect(store.getScan(id).status).toBe('done')
    expect(store.intentOf(id, stuck)?.state).toBe('done')
  })

  test('stops resuming a scan that keeps getting interrupted without progress', async () => {
    const target = fastTarget()
    const store = runner().store
    const id = store.ensureScan(target.id).id
    store.markRunning(id, 'en', false)
    store.addNode(id, { kind: 'goal', state: 'open', title: 'goal' })
    const stuck = store.addNode(id, { kind: 'intent', state: 'running', title: 'cut off' })
    faux.setResponses(
      Array.from(
        { length: 10 },
        () => (_context: Context, options?: { signal?: AbortSignal }) =>
          new Promise<never>((_resolve, reject) =>
            options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
          )
      )
    )
    const cutOff: ScanRunner[] = []
    for (let restart = 0; restart < 3; restart += 1) {
      const r = runner()
      r.resumeInterrupted()
      await until(() => store.intentOf(id, stuck)?.state === 'running')
      cutOff.push(r)
    }
    const last = runner()
    last.resumeInterrupted()
    await last.idle()
    expect(store.getScan(id)).toMatchObject({
      status: 'failed',
      error: { code: 'scan.restart_loop', params: { times: 4 } }
    })
    expect(store.intentOf(id, stuck)).toMatchObject({ state: 'open', payload: { resume: true } })
    for (const r of cutOff) {
      r.cancel(id)
      await r.idle()
    }
  })

  test('counts checks finished before the restart when the resumed check stops', async () => {
    const target = fastTarget()
    const store = runner().store
    const id = store.ensureScan(target.id).id
    store.markRunning(id, 'en', false)
    store.addNode(id, { kind: 'goal', state: 'open', title: 'goal' })
    store.addNode(id, { kind: 'intent', state: 'done', title: 'finished earlier' })
    const stuck = store.addNode(id, { kind: 'intent', state: 'running', title: 'cut off' })
    faux.setResponses(Array.from({ length: 10 }, () => fauxAssistantMessage([fauxText('gave up')])))
    const r = runner()
    r.resumeInterrupted()
    await r.idle()
    expect(store.intentOf(id, stuck)?.state).toBe('blocked')
    expect(store.getScan(id)).toMatchObject({ status: 'done', error: null })
  })

  test('does not count a restart against a scan that had no check running', async () => {
    const target = fastTarget()
    const store = runner().store
    const id = store.ensureScan(target.id).id
    store.markRunning(id, 'en', false)
    store.addNode(id, { kind: 'goal', state: 'open', title: 'goal' })
    const waiting = store.addNode(id, { kind: 'intent', state: 'open', title: 'not started' })
    db.prepare('UPDATE scan_run SET resumes = 3 WHERE scan_id = ?').run(id)
    faux.setResponses(respond())
    const r = runner()
    r.resumeInterrupted()
    await r.idle()
    expect(store.getScan(id).status).toBe('done')
    expect(store.intentOf(id, waiting)?.state).toBe('done')
  })

  test('records a real failure when an interrupted scan cannot resume', async () => {
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    const store = runner().store
    const id = store.ensureScan(target.id).id
    store.markRunning(id, 'en', true)
    store.addNode(id, { kind: 'goal', state: 'open', title: 'goal' })
    const stuck = store.addNode(id, { kind: 'intent', state: 'running', title: 'cut off' })
    const r = new ScanRunner(db, {
      resolveLlm: async () => {
        throw new Error('no API key for anthropic')
      },
      onUpdate: () => undefined
    })
    r.resumeInterrupted()
    await r.idle()
    expect(store.getScan(id)).toMatchObject({
      status: 'failed',
      error: { params: { detail: expect.stringMatching(/no API key/) } }
    })
    expect(store.runsOf(id).items).toMatchObject([{ status: 'failed' }])
    expect(store.intentOf(id, stuck)).toMatchObject({ state: 'open', payload: { resume: true } })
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
    expect(r.store.scanOf(target.id)).toBeNull()
  })
})

function intentStates(r: ScanRunner, scanId: number): string[] {
  return r.store.nodesOf(scanId, 'intent').map((n) => n.state)
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 5))
  expect(check()).toBe(true)
}

function userText(context: Context): string {
  const last = context.messages.at(-1)
  if (last?.role !== 'user') return ''
  return typeof last.content === 'string'
    ? last.content
    : last.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
}

function lastRole(context: Context): string | undefined {
  return context.messages.at(-1)?.role
}

function scripted(planner?: FauxResponseFactory): FauxResponseFactory {
  return (context, options, state, model) => {
    if (context.systemPrompt?.startsWith('You are the "planner"')) {
      return planner ? planner(context, options, state, model) : fauxAssistantMessage([fauxText('nothing more')])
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
