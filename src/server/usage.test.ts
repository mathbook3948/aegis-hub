import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { openDatabase, type AegisDb } from './db'
import { addUsage, localDay, usageReport } from './usage'

let db: AegisDb

beforeEach(() => {
  db = openDatabase(':memory:')
})

afterEach(() => {
  db.close()
})

const now = new Date(2026, 11, 10, 15, 0, 0)
const daysAgo = (n: number) => new Date(2026, 11, 10 - n, 9, 0, 0)
const entry = (model: string, input: number, output: number, cacheRead = 0) => ({
  connection: 'Main',
  model,
  agent: 'worker' as const,
  inputTokens: input,
  outputTokens: output,
  cacheReadTokens: cacheRead
})

describe('token usage', () => {
  test('rolls calls up per day and model', () => {
    addUsage(db, entry('m1', 100, 10, 50), daysAgo(0))
    addUsage(db, entry('m1', 200, 20), daysAgo(0))
    addUsage(db, entry('m2', 5, 5), daysAgo(2))
    const report = usageReport(db, { days: 7 }, now)
    expect(report.days).toHaveLength(7)
    expect(report.days[6]).toEqual({ day: localDay(now), inputTokens: 300, outputTokens: 30, cacheReadTokens: 50 })
    expect(report.days[4].inputTokens).toBe(5)
    expect(report.days[0].inputTokens).toBe(0)
    expect(report.models.map((m) => [m.model, m.calls])).toEqual([
      ['m1', 2],
      ['m2', 1]
    ])
    expect(report.totals).toEqual({ calls: 3, inputTokens: 305, outputTokens: 35, cacheReadTokens: 50 })
    expect(report.modelNames).toEqual(['m1', 'm2'])
  })

  test('filters by model and drops days outside the period', () => {
    addUsage(db, entry('m1', 100, 10), daysAgo(0))
    addUsage(db, entry('m2', 7, 7), daysAgo(1))
    addUsage(db, entry('m1', 999, 999), daysAgo(8))
    const report = usageReport(db, { days: 7, model: 'm2' }, now)
    expect(report.totals.inputTokens).toBe(7)
    expect(report.models.map((m) => m.model)).toEqual(['m2'])
    expect(report.modelNames).toEqual(['m1', 'm2'])
    expect(usageReport(db, { days: 30 }, now).totals.inputTokens).toBe(1106)
  })

  test('rejects a period that is not offered', () => {
    expect(() => usageReport(db, { days: 3 as never }, now)).toThrow()
    expect(() => usageReport(db, null as never, now)).toThrow()
    expect(() => usageReport(db, { days: 7, model: 5 as never }, now)).toThrow()
  })

  test('ignores days after today', () => {
    addUsage(db, entry('m1', 100, 10), daysAgo(0))
    addUsage(db, entry('m9', 50, 5), daysAgo(-2))
    const report = usageReport(db, { days: 7 }, now)
    expect(report.totals.inputTokens).toBe(100)
    expect(report.modelNames).toEqual(['m1'])
  })
})
