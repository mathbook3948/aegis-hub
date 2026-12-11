import { describe, expect, test } from 'vitest'
import type { ScanStatus } from '@shared/api'
import { openDatabase } from '../db'
import { scanModelsFromEnv } from '../llm'
import { createTarget, updateTarget } from '../targets'
import { PLANTED, startBenchTarget } from '../tools/bench-target'
import { ScanRunner } from './runner'
import { intentPhase } from './overview'

const envModels = scanModelsFromEnv()
const enabled = process.env['AEGIS_BENCH'] === '1' && envModels !== null
const CAP_MS = Number(process.env['AEGIS_BENCH_MS'] ?? 20 * 60_000)

describe.skipIf(!enabled)('bench scan of the planted target', () => {
  test('runs a real scan and prints the findings report', { timeout: CAP_MS + 60_000 }, async () => {
    if (!envModels) throw new Error('no provider key in the environment')
    const bench = await startBenchTarget()
    const db = openDatabase(':memory:')
    const statuses: ScanStatus[] = []
    try {
      const target = createTarget(db, {
        kind: 'url',
        value: `http://127.0.0.1:${bench.port}/`,
        ownerConfirmed: true
      })
      const writesOn = process.env['AEGIS_BENCH_WRITES'] === '1'
      const scoped = writesOn
        ? updateTarget(db, { id: target.id, ratePerMin: target.ratePerMin, allowWriteMethods: true, note: '' })
        : target
      const runner = new ScanRunner(db, {
        resolveLlm: async () => envModels,
        onUpdate: (_scanId, status) => statuses.push(status)
      })
      const startedAt = Date.now()
      const scan = await runner.start(scoped)
      let timer: ReturnType<typeof setTimeout> | undefined
      const capped = await Promise.race([
        runner.idle().then(() => false),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(true), CAP_MS)
        })
      ])
      clearTimeout(timer)
      if (capped) runner.cancel(scan.id)
      await runner.idle()

      const detail = runner.store.detail(scan.id)
      const intents = detail.nodes.filter((n) => n.kind === 'intent')
      const findings = detail.nodes.filter((n) => n.kind === 'finding')
      const facts = detail.nodes.filter((n) => n.kind === 'fact')
      const touched: string[] = []
      for (let cursor: string | null = null; ; ) {
        const page = runner.store.toolCallsOf(scan.id, { cursor, limit: 100 })
        for (const call of page.items) {
          if (!call.summary.startsWith('http')) continue
          const at = call.summary.indexOf('/', call.summary.indexOf('//') + 2)
          if (at !== -1) touched.push(call.summary.slice(at))
        }
        cursor = page.next
        if (cursor === null) break
      }
      const report = {
        target: scoped.value,
        allowWriteMethods: scoped.allowWriteMethods,
        model: { connection: envModels.worker.connection, id: envModels.worker.model.id },
        capped,
        elapsedMs: Date.now() - startedAt,
        status: detail.scan.status,
        intents: intents.length,
        intentPhases: intents.reduce<Record<string, number>>((count, node) => {
          const phase = intentPhase(node)
          count[phase] = (count[phase] ?? 0) + 1
          return count
        }, {}),
        facts: facts.length,
        findings: findings.map((n) => ({
          id: n.id,
          title: n.title,
          severity: n.payload.severity,
          category: n.payload.category,
          urls: n.payload.urls,
          verification: n.payload.verdict
        })),
        coverage: PLANTED.map((planted) => ({
          id: planted.id,
          reported: findings.some((n) => {
            const urls = Array.isArray(n.payload.urls) ? (n.payload.urls as unknown[]) : []
            return (
              urls.some((raw) => typeof raw === 'string' && raw.includes(planted.path)) ||
              (planted.method === 'GET' && n.title.toLowerCase().includes(planted.path.slice(1)))
            )
          }),
          touched: touched.some((path) => path.startsWith(planted.path))
        })),
        usage: runner.store.usageOf(scan.id),
        targetRequests: bench.requests()
      }
      console.log(`AEGIS_BENCH_REPORT ${JSON.stringify(report)}`)

      expect(intents.length).toBeGreaterThan(1)
      expect(bench.requests()).toBeGreaterThan(0)
      expect(statuses.length).toBeGreaterThan(0)
    } finally {
      db.close()
      await bench.close()
    }
  })
})
