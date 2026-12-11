import {
  type Context,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type FauxResponseFactory,
  registerFauxProvider
} from '@mariozechner/pi-ai'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type AegisDb, openDatabase } from '../db'
import { createTarget } from '../targets'
import { graphOverview } from './overview'
import { plannerInput } from './planner'
import { ScanRunner } from './runner'
import { ScanStore } from './store'
import { FOLD_AT, foldTopics } from './topics'

let db: AegisDb
let faux: ReturnType<typeof registerFauxProvider>

beforeEach(() => {
  db = openDatabase(':memory:')
  faux = registerFauxProvider()
})

afterEach(() => {
  faux.unregister()
  db.close()
})

const llm = () => ({ model: faux.getModel(), apiKey: 'test' })

function textOf(context: Context): string {
  const first = context.messages.find((m) => m.role === 'user')
  if (!first) return ''
  return typeof first.content === 'string'
    ? first.content
    : first.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
}

function graph(finished: string[]) {
  const store = new ScanStore(db)
  const target = createTarget(db, { kind: 'host', value: 'app.example.com', ownerConfirmed: true })
  const scanId = store.ensureScan(target.id).id
  const goalId = store.addNode(scanId, { kind: 'goal', state: 'open', title: 'goal', detail: '', payload: {} })
  const ids = finished.map((title) => {
    const id = store.addNode(scanId, { kind: 'intent', state: 'open', title, detail: '', payload: {} })
    store.link(goalId, 'spawns', id)
    store.setNodeState(id, 'done', { outcome: { kind: 'finished', summary: `${title}: nothing found` } })
    return id
  })
  return { store, scanId, goalId, ids }
}

interface FoldInput {
  existing: { topic_id: number; title: string }[]
  fresh: { id: number; summary: string }[]
}

function foldInput(context: Context): FoldInput {
  const [, topics = '', fresh = '[]'] = textOf(context).split(/## [^\n]+\n\n/)
  const existing = topics.trim().startsWith('[') ? JSON.parse(topics) : []
  return { existing, fresh: JSON.parse(fresh) }
}

const subjectOf = (title: string) => title.split(' on ')[0] ?? title

function foldBySubject(only?: (id: number) => boolean): FauxResponseFactory {
  return (context) => {
    if (context.messages.at(-1)?.role !== 'user') return fauxAssistantMessage([fauxText('saved')])
    const { existing, fresh } = foldInput(context)
    const groups = new Map<string, number[]>()
    for (const intent of fresh.filter((i) => only?.(i.id) ?? true)) {
      const subject = subjectOf(intent.summary)
      groups.set(subject, [...(groups.get(subject) ?? []), intent.id])
    }
    const topics = [...groups].map(([subject, ids]) => {
      const known = existing.find((t) => t.title === subject)
      return {
        ...(known ? { topic_id: known.topic_id } : {}),
        title: subject,
        summary: `${subject} was tested ${ids.length} more time(s) and found nothing.`,
        intent_ids: ids
      }
    })
    return fauxAssistantMessage([fauxToolCall('save_topics', { topics })], { stopReason: 'toolUse' })
  }
}

function topicOrPlanner(topic: FauxResponseFactory, planner: FauxResponseFactory): FauxResponseFactory[] {
  return Array.from({ length: 400 }, () => (context, options, state, model) => {
    if (context.systemPrompt?.startsWith("You keep the planner's memory")) return topic(context, options, state, model)
    if (context.systemPrompt?.startsWith('You are the "planner"')) return planner(context, options, state, model)
    return fauxAssistantMessage([fauxToolCall('finish', { summary: 'nothing found' })], { stopReason: 'toolUse' })
  })
}

const visibleIds = (overview: Record<string, unknown>) => {
  const recent = (overview.recent_done_intents as { id: number }[]).map((i) => i.id)
  const older = ((overview.older_done_intents ?? []) as { id: number }[]).map((i) => i.id)
  const topics = ((overview.done_topics ?? []) as { intents: number[] }[]).flatMap((t) => t.intents)
  return [...recent, ...older, ...topics].sort((a, b) => a - b)
}

describe('intent topics', () => {
  test('every finished intent stays in the overview after the recent ones', () => {
    const { store, scanId, ids } = graph(Array.from({ length: 30 }, (_, i) => `check ${i}`))
    const overview = graphOverview(store, scanId)
    expect(overview.recent_done_intents).toHaveLength(12)
    expect(overview.older_done_intents).toHaveLength(18)
    expect(visibleIds(overview)).toEqual(ids)
  })

  test('older finished intents fold into topics with a summary', async () => {
    const titles = Array.from({ length: 24 }, (_, i) =>
      i < 9 ? `auth filter bypass on /api/admin variant ${i}` : `subject ${i} on /`
    )
    const { store, scanId, ids } = graph(titles)
    faux.setResponses(topicOrPlanner(foldBySubject(), () => fauxAssistantMessage([fauxText('-')])))

    const sorted = await foldTopics({ llm: llm(), store, scanId, locale: 'en', signal: new AbortController().signal })

    expect(sorted).toBe(12)
    const overview = graphOverview(store, scanId)
    expect(overview.older_done_intents).toBeUndefined()
    expect(visibleIds(overview)).toEqual(ids)
    const topics = overview.done_topics as { topic: string; summary: string; intents: number[]; ended: object }[]
    expect(topics.find((t) => t.topic === 'auth filter bypass')).toMatchObject({
      summary: 'auth filter bypass was tested 9 more time(s) and found nothing.',
      intents: ids.slice(0, 9),
      ended: { done: 9 }
    })
    expect(store.messagesOf(scanId, null).items[0]?.toolCalls[0]?.name).toBe('save_topics')
  })

  test('a later fold extends the existing topic instead of making a new one', async () => {
    const { store, scanId, goalId } = graph(Array.from({ length: 18 }, (_, i) => `tls check on :443 round ${i}`))
    faux.setResponses(topicOrPlanner(foldBySubject(), () => fauxAssistantMessage([fauxText('-')])))
    await foldTopics({ llm: llm(), store, scanId, locale: 'en', signal: new AbortController().signal })
    for (let i = 0; i < FOLD_AT; i += 1) {
      const id = store.addNode(scanId, {
        kind: 'intent',
        state: 'open',
        title: `tls check on :443 again ${i}`,
        detail: '',
        payload: {}
      })
      store.link(goalId, 'spawns', id)
      store.setNodeState(id, 'done')
    }
    await foldTopics({ llm: llm(), store, scanId, locale: 'en', signal: new AbortController().signal })

    expect(store.topicsOf(scanId)).toMatchObject([{ title: 'tls check', intentIds: expect.any(Array) }])
    expect(store.topicsOf(scanId)[0]?.intentIds).toHaveLength(12)
  })

  test('intents the model leaves out stay listed as older intents', async () => {
    const { store, scanId, ids } = graph(Array.from({ length: 20 }, (_, i) => `subject ${i % 3} on /x${i}`))
    faux.setResponses(
      topicOrPlanner(
        foldBySubject((id) => id % 2 === 0),
        () => fauxAssistantMessage([fauxText('-')])
      )
    )

    await foldTopics({ llm: llm(), store, scanId, locale: 'en', signal: new AbortController().signal })

    const overview = graphOverview(store, scanId)
    expect(visibleIds(overview)).toEqual(ids)
    const older = (overview.older_done_intents as { id: number }[]).map((i) => i.id)
    expect(older.length).toBeGreaterThan(0)
    expect(older.every((id) => id % 2 === 1)).toBe(true)
  })

  test('no fold below the threshold', async () => {
    const { store, scanId } = graph(Array.from({ length: 12 + FOLD_AT - 1 }, (_, i) => `check ${i}`))
    let calls = 0
    faux.setResponses(
      topicOrPlanner(
        () => {
          calls += 1
          return fauxAssistantMessage([fauxText('-')])
        },
        () => fauxAssistantMessage([fauxText('-')])
      )
    )
    expect(await foldTopics({ llm: llm(), store, scanId, locale: 'en', signal: new AbortController().signal })).toBe(0)
    expect(calls).toBe(0)
  })

  test('reopening an intent takes it out of its topic', async () => {
    const { store, scanId, ids } = graph(Array.from({ length: 18 }, (_, i) => `only on /${i}`))
    faux.setResponses(topicOrPlanner(foldBySubject(), () => fauxAssistantMessage([fauxText('-')])))
    await foldTopics({ llm: llm(), store, scanId, locale: 'en', signal: new AbortController().signal })
    const folded = store.topicsOf(scanId).flatMap((t) => t.intentIds)
    expect(folded).toHaveLength(6)

    for (const id of folded) store.reopenIntent(id)

    expect(store.topicsOf(scanId)).toEqual([])
    expect(visibleIds(graphOverview(store, scanId))).toEqual(ids.filter((id) => !folded.includes(id)))
  })

  test('a topic removed during a fold is saved as a new one', () => {
    const { store, scanId, ids } = graph(['a on /', 'b on /'])
    store.saveTopics(scanId, [{ topicId: null, title: 'a', summary: 'old', intentIds: [ids[0] ?? 0] }])
    const gone = store.topicsOf(scanId)[0]?.id ?? 0
    store.reopenIntent(ids[0] ?? 0)

    store.saveTopics(scanId, [{ topicId: gone, title: 'b', summary: 'new', intentIds: [ids[1] ?? 0] }])

    expect(store.topicsOf(scanId)).toMatchObject([{ title: 'b', summary: 'new', intentIds: [ids[1]] }])
  })

  test('the planner input carries the topics', async () => {
    const { store, scanId } = graph(Array.from({ length: 20 }, (_, i) => `auth filter bypass on /admin try ${i}`))
    faux.setResponses(topicOrPlanner(foldBySubject(), () => fauxAssistantMessage([fauxText('-')])))
    await foldTopics({ llm: llm(), store, scanId, locale: 'en', signal: new AbortController().signal })

    expect(plannerInput(store, scanId, undefined, [])).toContain(
      '"topic":"auth filter bypass","summary":"auth filter bypass was tested 8 more time(s) and found nothing."'
    )
  })
})

describe('repeat reproduction', () => {
  const subjects = Array.from({ length: 20 }, (_, i) =>
    i === 0 ? 'auth filter bypass' : i === 1 ? 'tls configuration' : `surface ${i}`
  )

  function forgetfulPlanner(cap: number): { factory: FauxResponseFactory; dispatched: string[] } {
    const dispatched: string[] = []
    const factory: FauxResponseFactory = (context) => {
      if (context.messages.at(-1)?.role !== 'user') return fauxAssistantMessage([fauxText('done')])
      const input = textOf(context)
      const fresh = subjects.find((s) => !input.includes(`${s} on `) && !input.includes(`"topic":"${s}"`))
      if (fresh === undefined || dispatched.length >= cap)
        return fauxAssistantMessage([fauxToolCall('complete_goal', { summary: 'all subjects tested' })], {
          stopReason: 'toolUse'
        })
      dispatched.push(fresh)
      return fauxAssistantMessage(
        [fauxToolCall('add_intent', { intents: [{ summary: `${fresh} on https://app.example.com/` }] })],
        { stopReason: 'toolUse' }
      )
    }
    return { factory, dispatched }
  }

  test('a planner that only skips what it sees tests each subject once', async () => {
    const planner = forgetfulPlanner(60)
    faux.setResponses(topicOrPlanner(foldBySubject(), planner.factory))
    const target = createTarget(db, { kind: 'url', value: 'https://app.example.com/', ownerConfirmed: true })
    const runner = new ScanRunner(db, {
      concurrency: 1,
      resolveLlm: async () => ({ planner: llm(), worker: llm(), retest: llm() }),
      onUpdate: () => {},
      fetchImpl: async () => new Response('ok'),
      maxTurns: 5,
      plannerDelayMs: 0
    })

    const scan = await runner.start(target)
    await runner.idle()

    expect(planner.dispatched).toEqual(subjects)
    expect(runner.store.goalOf(scan.id)?.state).toBe('met')
    expect(runner.store.topicsOf(scan.id).length).toBeGreaterThan(0)
  })
})
