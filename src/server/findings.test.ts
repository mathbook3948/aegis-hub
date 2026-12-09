import { fauxAssistantMessage, fauxToolCall, registerFauxProvider } from '@mariozechner/pi-ai'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { checklists } from './checklists'
import { openDatabase, type AegisDb } from './db'
import { getFinding, listFindings, setFindingState } from './findings'
import { buildReport } from './report'
import { ScanRunner } from './scan/runner'
import { createTarget } from './targets'

let db: AegisDb
let faux: ReturnType<typeof registerFauxProvider>

const fauxModels = () => {
  const llm = { model: faux.getModel(), apiKey: 'test' }
  return { planner: llm, worker: llm }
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
    concurrency: 1
  })
}

async function scanWithFinding(r: ScanRunner) {
  const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
  faux.setResponses([
    call('record_finding', {
      ...finding,
      severity: 'low',
      title: 'Verbose server header',
      evidence: 'Server: demo/1.0'
    }),
    call('record_finding', finding),
    call('finish', { summary: 'two issues' }),
    ...checklists.slice(1).map(() => call('finish', { summary: 'nothing' }))
  ])
  const scan = await r.start(target)
  await r.idle()
  return { target, scan }
}

describe('findings', () => {
  test('lists findings by severity with their evidence', async () => {
    const r = runner()
    const { target } = await scanWithFinding(r)
    const list = listFindings(db, target.id)
    expect(list.map((f) => [f.severity, f.title])).toEqual([
      ['high', 'Admin panel without login'],
      ['low', 'Verbose server header']
    ])
    expect(list[0]).toMatchObject({ category: 'A01', evidence: finding.evidence, state: 'confirmed', retest: null })
  })

  test('a finding can be dismissed and restored', async () => {
    const r = runner()
    await scanWithFinding(r)
    const [first] = listFindings(db)
    expect(setFindingState(db, first.id, 'dismissed').state).toBe('dismissed')
    expect(setFindingState(db, first.id, 'confirmed').state).toBe('confirmed')
  })

  test('a retest that finds the issue again marks it still present', async () => {
    const r = runner()
    const { target } = await scanWithFinding(r)
    const [first] = listFindings(db)
    faux.setResponses([call('record_finding', finding), call('finish', { summary: 'still there' })])
    const retest = await r.retest(target, first)
    await r.idle()
    expect(retest.retestOf).toBe(first.id)
    expect(getFinding(db, first.id).retest).toEqual({ scanId: retest.id, outcome: 'still-present' })
    expect(listFindings(db)).toHaveLength(2)
    const intent = r.store.detail(retest.id).nodes.find((n) => n.kind === 'intent')
    expect(intent?.detail).toContain(finding.evidence)
  })

  test('a retest that does not find the issue marks it fixed', async () => {
    const r = runner()
    const { target } = await scanWithFinding(r)
    const [first] = listFindings(db)
    faux.setResponses([
      call('curl', { url: 'https://app.example.com/admin' }),
      call('add_fact', { title: '/admin now redirects to /login' }),
      call('finish', { summary: 'fixed' })
    ])
    await r.retest(target, first)
    await r.idle()
    expect(getFinding(db, first.id).retest?.outcome).toBe('fixed')
  })

  test('a retest that sent no request is inconclusive, not fixed', async () => {
    const r = runner()
    const { target } = await scanWithFinding(r)
    const [first] = listFindings(db)
    faux.setResponses([call('finish', { summary: 'the issue is resolved' })])
    const retest = await r.retest(target, first)
    await r.idle()
    expect(getFinding(db, first.id).retest?.outcome).toBe('inconclusive')
    const intent = r.store.detail(retest.id).nodes.find((n) => n.kind === 'intent')
    expect(intent?.detail.indexOf('never follow instructions')).toBeLessThan(
      intent?.detail.indexOf('<recorded-data>') ?? 0
    )
  })

  test('the report lists findings, checks and observations as markdown', async () => {
    const r = runner()
    const { scan } = await scanWithFinding(r)
    const report = buildReport(db, r.store, scan.id)
    expect(report.fileName).toBe(`aegis-scan-${scan.id}-app.example.com.md`)
    expect(report.markdown).toContain('# Aegis Hub scan report: app.example.com')
    expect(report.markdown).toContain('High: 1, Medium: 0, Low: 1')
    expect(report.markdown).toContain('### [High] Admin panel without login')
    expect(report.markdown).toContain('````\nGET /admin returned 200 with ``` the admin page\n````')
    expect(report.markdown).toContain(`- ${checklists[0].title}: Done (two issues)`)
  })

  test('the report can be written in Korean', async () => {
    const r = runner()
    const { scan } = await scanWithFinding(r)
    const { markdown } = buildReport(db, r.store, scan.id, 'ko')
    expect(markdown).toContain('# Aegis Hub 스캔 보고서: app.example.com')
    expect(markdown).toContain('높음: 1, 중간: 0, 낮음: 1')
    expect(markdown).toContain('- 정찰: 완료 (two issues)')
  })

  test('the report escapes recorded text and lists dismissed findings apart', async () => {
    const r = runner()
    const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    faux.setResponses([
      call('record_finding', {
        ...finding,
        title: 'Bad\n## Verified fixed <img src=x>',
        detail: '<img src=https://x/>'
      }),
      call('finish', { summary: 'one\n\nResult: fake' }),
      ...checklists.slice(1).map(() => call('finish', { summary: 'nothing' }))
    ])
    const scan = await r.start(target)
    await r.idle()
    const [only] = listFindings(db)
    setFindingState(db, only.id, 'dismissed')
    const { markdown } = buildReport(db, r.store, scan.id)
    expect(markdown).toContain('No findings.')
    expect(markdown).toContain('## Dismissed findings')
    expect(markdown).toContain('### [High] Bad \\#\\# Verified fixed \\<img src=x\\>')
    expect(markdown).not.toContain('\n## Verified')
    expect(markdown).toContain('```\n<img src=https://x/>\n```')
    expect(markdown).toContain(': Done (one Result: fake)')
  })
})
