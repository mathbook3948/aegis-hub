import { USAGE_RANGES, type AgentName, type UsageQuery, type UsageReport, type UsageTokens } from '@shared/api'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'
import type { AegisDb } from './db'

export interface UsageEntry extends UsageTokens {
  connection: string
  model: string
  agent: AgentName
}

export function localDay(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

export function addUsage(db: AegisDb, entry: UsageEntry, at = new Date()): void {
  db.prepare(
    `INSERT INTO llm_usage (day, connection, model, agent, call_count, input_tokens, output_tokens, cache_read_tokens)
     VALUES (?, ?, ?, ?, 1, ?, ?, ?)
     ON CONFLICT(day, connection, model, agent) DO UPDATE SET
       call_count = call_count + 1,
       input_tokens = input_tokens + excluded.input_tokens,
       output_tokens = output_tokens + excluded.output_tokens,
       cache_read_tokens = cache_read_tokens + excluded.cache_read_tokens`
  ).run(
    localDay(at),
    entry.connection.slice(0, 200),
    entry.model.slice(0, 200),
    entry.agent,
    entry.inputTokens,
    entry.outputTokens,
    entry.cacheReadTokens
  )
}

export function usageReport(db: AegisDb, query: UsageQuery, now = new Date()): UsageReport {
  if (typeof query !== 'object' || query === null || !USAGE_RANGES.includes(query.days)) {
    throw new AppError(message('usage.bad_range'))
  }
  if (query.model !== undefined && (typeof query.model !== 'string' || query.model.length > 200)) {
    throw new AppError(message('usage.bad_model'))
  }
  const model = query.model ? query.model : null
  const days: string[] = []
  for (let i = query.days - 1; i >= 0; i -= 1) {
    days.push(localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)))
  }
  const from = days[0]
  const to = days[days.length - 1]
  const daily = db
    .prepare(
      `SELECT day, SUM(input_tokens) AS i, SUM(output_tokens) AS o, SUM(cache_read_tokens) AS c
       FROM llm_usage WHERE day BETWEEN ? AND ? AND (? IS NULL OR model = ?) GROUP BY day`
    )
    .all(from, to, model, model) as { day: string; i: number; o: number; c: number }[]
  const byDay = new Map(daily.map((r) => [r.day, r]))
  const models = db
    .prepare(
      `SELECT connection, model, SUM(call_count) AS n, SUM(input_tokens) AS i, SUM(output_tokens) AS o,
              SUM(cache_read_tokens) AS c
       FROM llm_usage WHERE day BETWEEN ? AND ? AND (? IS NULL OR model = ?)
       GROUP BY connection, model ORDER BY SUM(input_tokens + output_tokens + cache_read_tokens) DESC, model`
    )
    .all(from, to, model, model) as { connection: string; model: string; n: number; i: number; o: number; c: number }[]
  const names = db
    .prepare('SELECT DISTINCT model FROM llm_usage WHERE day BETWEEN ? AND ? ORDER BY model')
    .all(from, to) as {
    model: string
  }[]
  const rows = models.map((r) => ({
    connection: r.connection,
    model: r.model,
    calls: r.n,
    inputTokens: r.i,
    outputTokens: r.o,
    cacheReadTokens: r.c
  }))
  return {
    days: days.map((day) => {
      const r = byDay.get(day)
      return { day, inputTokens: r?.i ?? 0, outputTokens: r?.o ?? 0, cacheReadTokens: r?.c ?? 0 }
    }),
    models: rows,
    modelNames: names.map((r) => r.model),
    totals: rows.reduce(
      (sum, r) => ({
        calls: sum.calls + r.calls,
        inputTokens: sum.inputTokens + r.inputTokens,
        outputTokens: sum.outputTokens + r.outputTokens,
        cacheReadTokens: sum.cacheReadTokens + r.cacheReadTokens
      }),
      { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }
    )
  }
}
