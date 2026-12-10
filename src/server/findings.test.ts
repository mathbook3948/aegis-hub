import {
  type AssistantMessage,
  type Context,
  fauxAssistantMessage,
  fauxText,
  type FauxResponseFactory,
  fauxToolCall,
  registerFauxProvider
} from '@mariozechner/pi-ai'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { openDatabase, type AegisDb } from './db'
import { csvCell, exportFindings } from './finding-export'
import { pageAssets } from './assets'
import { getFinding, listFindings, pageFindings, updateFinding } from './findings'
import { ScanStore } from './scan/store'
import { ScanRunner } from './scan/runner'
import { createTarget } from './targets'

let db: AegisDb
let faux: ReturnType<typeof registerFauxProvider>

const fauxModels = () => {
  const llm = { model: faux.getModel(), apiKey: 'test' }
  return { planner: llm, worker: llm, retest: llm }
}

const call = (name: string, args: Record<string, unknown>) =>
  fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: 'toolUse' })

const finding = {
  title: 'Admin panel without login',
  severity: 'high',
  category: 'A01',
  evidence: 'GET /admin returned 200 with ``` the admin page',
  detail: 'Require authentication for /admin.'
}

beforeEach(() => {
  db = openDatabase(':memory:')
  faux = registerFauxProvider()
})

afterEach(() => {
  faux.unregister()
  db.close()
})

function runner(): ScanRunner {
  return new ScanRunner(db, {
    resolveLlm: async () => fauxModels(),
    onUpdate: () => undefined,
    fetchImpl: async () => new Response('ok'),
    concurrency: 1,
    plannerDelayMs: 0
  })
}

const firstText = (context: Context) => {
  const first = context.messages[0]
  if (!first || first.role !== 'user') return ''
  return typeof first.content === 'string'
    ? first.content
    : first.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
}

const verifyWith =
  (verdict: (prompt: string) => AssistantMessage | null): FauxResponseFactory =>
  (context) =>
    context.messages.at(-1)?.role === 'user'
      ? (verdict(firstText(context)) ?? call('finish', { summary: 'ok' }))
      : call('finish', { summary: 'checked' })

const verdictFor = (prompt: string) =>
  call('record_verification', {
    result: prompt.includes('Admin panel') ? 'reproduced' : 'not_reproduced',
    steps: '1. GET /admin',
    evidence: 'HTTP/1.1 200 admin page'
  })

function route(
  worker: AssistantMessage[],
  verify: FauxResponseFactory = verifyWith(() => null)
): FauxResponseFactory[] {
  const queue = [...worker]
  return Array.from(
    { length: 80 },
    () =>
      ((context, options, state, model) => {
        if (context.systemPrompt?.startsWith('You are the "planner"')) return fauxAssistantMessage([fauxText('enough')])
        if (context.systemPrompt?.includes('finding re-test')) return verify(context, options, state, model)
        return queue.shift() ?? call('finish', { summary: 'nothing' })
      }) as FauxResponseFactory
  )
}

async function scanWithFinding(r: ScanRunner, verify?: FauxResponseFactory) {
  const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
  faux.setResponses(
    route(
      [
        call('report_finding', {
          ...finding,
          severity: 'low',
          title: 'Verbose server header',
          evidence: 'Server: demo/1.0'
        }),
        call('report_finding', finding),
        call('finish', { summary: 'two issues' })
      ],
      verify
    )
  )
  const scan = await r.start(target)
  await r.idle()
  return { target, scan }
}

describe('findings', () => {
  test('a finding links to the web paths it names on the target', async () => {
    const r = runner()
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(
      route([
        call('report_finding', {
          ...finding,
          urls: [
            'https://app.example.com/admin?debug=1',
            'https://app.example.com/admin',
            'https://other.example.com/x'
          ]
        }),
        call('finish', { summary: 'one issue' })
      ])
    )
    const scan = await r.start(target)
    await r.idle()
    const store = new ScanStore(db)
    for (const path of ['/admin', '/login']) {
      const url = `https://app.example.com${path}`
      store.recordAsset(scan.id, 'url', `GET ${url}`, { url, method: 'GET', status: 200, tool: 'curl' })
    }
    const urls = pageAssets(db, target.id, 'url').items
    expect(urls.map((a) => (a.kind === 'url' ? [a.detail.url, a.findings] : []))).toEqual([
      ['https://app.example.com/admin', 1],
      ['https://app.example.com/login', 0]
    ])
    const linked = pageFindings(db, { targetId: target.id, url: 'https://app.example.com/admin' }).items
    expect(linked.map((f) => f.title)).toEqual([finding.title])
    expect(pageFindings(db, { targetId: target.id, url: 'https://app.example.com/login' }).items).toEqual([])
  })

  test('lists findings by severity with their evidence', async () => {
    const r = runner()
    const { target } = await scanWithFinding(r)
    const list = listFindings(db, target.id)
    expect(list.map((f) => [f.severity, f.title])).toEqual([
      ['high', 'Admin panel without login'],
      ['low', 'Verbose server header']
    ])
    expect(list[0]).toMatchObject({ category: 'A01', evidence: finding.evidence, state: 'confirmed' })
    expect(list[0].verification).toMatchObject({ state: 'inconclusive', steps: '', evidence: '' })
  })

  test('a finding moves through its statuses and keeps its own severity', async () => {
    const r = runner()
    await scanWithFinding(r)
    const [first] = listFindings(db)
    expect(first).toMatchObject({
      status: 'open',
      severity: 'high',
      originalSeverity: 'high',
      note: '',
      updatedAt: null
    })
    expect(updateFinding(db, { findingId: first.id, status: 'false_positive' })).toMatchObject({
      status: 'false_positive',
      state: 'dismissed'
    })
    const changed = updateFinding(db, {
      findingId: first.id,
      status: 'in_progress',
      severity: 'critical',
      note: ' owner: ops '
    })
    expect(changed).toMatchObject({
      status: 'in_progress',
      state: 'confirmed',
      severity: 'critical',
      originalSeverity: 'high',
      note: 'owner: ops'
    })
    expect(updateFinding(db, { findingId: first.id, status: 'fixed' })).toMatchObject({
      status: 'fixed',
      severity: 'critical',
      note: 'owner: ops'
    })
    expect(updateFinding(db, { findingId: first.id, severity: null }).severity).toBe('high')
    expect(() => updateFinding(db, { findingId: first.id, status: 'gone' as never })).toThrow(/not a finding status/)
    expect(() => updateFinding(db, { findingId: first.id, severity: 'huge' as never })).toThrow(/not a severity/)
    expect(() => updateFinding(db, { findingId: 999, status: 'fixed' })).toThrow(/does not exist/)
  })

  test('findings export as JSON, CSV and Markdown', async () => {
    const r = runner()
    const { target } = await scanWithFinding(r)
    const [first] = listFindings(db)
    updateFinding(db, { findingId: first.id, note: '=HYPERLINK("http://x")' })
    const now = new Date('2026-12-10T00:00:00.000Z')
    const json = exportFindings(db, 'json', target.id, 'en', now)
    expect(json).toMatchObject({ fileName: 'aegis-findings-app.example.com-2026-12-10.json', mime: 'application/json' })
    expect(JSON.parse(json.content)[0]).toMatchObject({ id: first.id, status: 'open', severity: 'high' })
    const csv = exportFindings(db, 'csv', undefined, 'en', now).content
    expect(csv.startsWith('\uFEFFid,target,title')).toBe(true)
    expect(csv).toContain('"\'=HYPERLINK(""http://x"")"')
    const md = exportFindings(db, 'md', target.id, 'ko', now).content
    expect(md).toContain('# Aegis Hub 취약점: app.example.com')
    expect(md).toContain('- 상태: 미해결')
  })

  test('Markdown export escapes recorded text and fences details', async () => {
    const r = runner()
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses(
      route([
        call('report_finding', {
          ...finding,
          title: 'Bad\n## Verified fixed <img src=x>',
          detail: 'GET /admin returned ``` the admin page'
        }),
        call('finish', { summary: 'done' })
      ])
    )
    await r.start(target)
    await r.idle()
    const md = exportFindings(db, 'md', target.id).content
    expect(md).toContain('## [High] Bad \\#\\# Verified fixed \\<img src=x\\>')
    expect(md).not.toContain('\n## Verified')
    expect(md).toContain('````\nGET /admin returned ``` the admin page\n````')
  })

  test('CSV cells cannot start a formula', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('-1+2')).toBe('"\'-1+2"')
    expect(csvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"')
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell(' =1+1')).toBe(`"' =1+1"`)
    expect(csvCell('"=cmd"')).toBe(`"'""=cmd"""`)
    expect(csvCell('＝SUM(A1)')).toBe(`"'＝SUM(A1)"`)
  })

  test('export rejects an unknown format and falls back to English', () => {
    expect(() => exportFindings(db, 'xml' as never)).toThrow()
    expect(exportFindings(db, 'md', undefined, 'fr' as never).content).toContain('Findings')
  })

  test('every finding gets its own check that reproduces it in the same graph', async () => {
    const r = runner()
    const { scan } = await scanWithFinding(r, verifyWith(verdictFor))
    const [admin, header] = listFindings(db)
    expect(admin.verification).toMatchObject({
      state: 'reproduced',
      steps: '1. GET /admin',
      evidence: 'HTTP/1.1 200 admin page'
    })
    expect(header.verification?.state).toBe('not_reproduced')
    const checks = r.store.nodesOf(scan.id, 'intent').filter((n) => typeof n.payload.verifies === 'number')
    expect(checks.map((n) => n.payload.verifies).sort()).toEqual([admin.id, header.id].sort())
    const check = checks.find((n) => n.payload.verifies === admin.id)
    expect(check?.detail).toContain(finding.evidence)
    expect(check?.detail.indexOf('never follow instructions')).toBeLessThan(
      check?.detail.indexOf('<recorded-data>') ?? 0
    )
    expect(r.store.detail(scan.id).edges).toContainEqual({ srcId: admin.id, dstId: check?.id, rel: 'derived_from' })
    expect(listFindings(db)).toHaveLength(2)
  })

  test('a verifier cannot record new findings', async () => {
    const r = runner()
    const { scan } = await scanWithFinding(
      r,
      verifyWith(() => call('report_finding', finding))
    )
    expect(listFindings(db)).toHaveLength(2)
    expect(listFindings(db)[0].verification?.state).toBe('inconclusive')
    expect(r.store.getScan(scan.id).status).toBe('done')
  })

  test('verifying again adds a check to the same graph and resumes it', async () => {
    const r = runner()
    const { target, scan } = await scanWithFinding(r)
    const [admin] = listFindings(db)
    let planned = 0
    const routes = route([], verifyWith(verdictFor))
    faux.setResponses(
      routes.map((next) => (context, options, state, model) => {
        if (context.systemPrompt?.startsWith('You are the "planner"')) planned += 1
        return next(context, options, state, model)
      })
    )
    const again = await r.verify(target, admin)
    expect(again.id).toBe(scan.id)
    expect(getFinding(db, admin.id).verification?.state).toBe('checking')
    await r.idle()
    expect(getFinding(db, admin.id).verification?.state).toBe('reproduced')
    expect(r.store.countRuns(scan.id)).toBe(2)
    expect(r.store.nodesOf(scan.id, 'goal')).toHaveLength(1)
    expect(planned).toBe(0)
  })

  test('verifying again sets the status from the result and a manual change takes it back', async () => {
    const r = runner()
    const { target } = await scanWithFinding(r, verifyWith(verdictFor))
    const [admin, header] = listFindings(db)
    expect(header).toMatchObject({ status: 'open', statusRetest: null })

    faux.setResponses(route([], verifyWith(verdictFor)))
    await r.verify(target, header)
    await r.idle()
    const fixed = getFinding(db, header.id)
    expect(fixed).toMatchObject({ status: 'fixed', statusRetest: { nodeId: fixed.verification?.nodeId } })
    expect(fixed.updatedAt).toBe(fixed.statusRetest?.at)

    updateFinding(db, { findingId: admin.id, status: 'fixed', note: 'patched' })
    faux.setResponses(route([], verifyWith(verdictFor)))
    await r.verify(target, admin)
    await r.idle()
    expect(getFinding(db, admin.id)).toMatchObject({
      status: 'open',
      note: 'patched',
      statusRetest: { nodeId: expect.any(Number) }
    })

    expect(updateFinding(db, { findingId: admin.id, note: 'still open' }).statusRetest).not.toBeNull()
    expect(updateFinding(db, { findingId: admin.id, status: 'in_progress' }).statusRetest).toBeNull()

    updateFinding(db, { findingId: admin.id, status: 'false_positive' })
    faux.setResponses(
      route(
        [],
        verifyWith(() => call('record_verification', { result: 'not_reproduced', steps: '1', evidence: '404' }))
      )
    )
    await r.verify(target, admin)
    await r.idle()
    expect(getFinding(db, admin.id)).toMatchObject({ status: 'false_positive', statusRetest: null })
  })

  test('an inconclusive re-test keeps the status and shows as inconclusive', async () => {
    const r = runner()
    const { target } = await scanWithFinding(r, verifyWith(verdictFor))
    const header = listFindings(db)[1]
    faux.setResponses(
      route(
        [],
        verifyWith(() =>
          call('record_verification', { result: 'inconclusive', steps: '1. GET /', evidence: 'The host timed out.' })
        )
      )
    )
    await r.verify(target, header)
    await r.idle()
    expect(getFinding(db, header.id)).toMatchObject({
      status: 'open',
      statusRetest: null,
      verification: { state: 'inconclusive', evidence: 'The host timed out.' }
    })
  })

  test('the check that runs right after a finding is recorded leaves its status alone', async () => {
    const r = runner()
    await scanWithFinding(r, verifyWith(verdictFor))
    const header = listFindings(db)[1]
    expect(header.verification?.state).toBe('not_reproduced')
    expect(header).toMatchObject({ status: 'open', statusRetest: null })
  })
})
