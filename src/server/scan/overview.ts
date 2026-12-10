import type { IntentOutcome, ScanEdge, ScanNode } from '@shared/api'
import type { ScanStore } from './store'
import { verifiesOf } from './verify'

const OPEN_INTENTS = 30
const RECENT_DONE = 12
const RECENT_FACTS = 20
const FINDING_LIST = 10

export type IntentPhase = 'open' | 'running' | 'done' | 'exhausted' | 'blocked'

export interface Lineage {
  parentsOf: Map<number, number[]>
  yieldsOf: Map<number, number[]>
  fromIntent: Map<number, number>
}

export function lineage(edges: ScanEdge[], nodes: ScanNode[]): Lineage {
  const kind = new Map(nodes.map((n) => [n.id, n.kind]))
  const parentsOf = new Map<number, number[]>()
  const yieldsOf = new Map<number, number[]>()
  const fromIntent = new Map<number, number>()
  const push = (map: Map<number, number[]>, key: number, value: number) =>
    map.set(key, [...(map.get(key) ?? []), value])
  for (const e of edges) {
    if (e.rel === 'spawns' && kind.get(e.dstId) === 'intent' && kind.get(e.srcId) !== 'goal')
      push(parentsOf, e.dstId, e.srcId)
    if (e.rel === 'yields') {
      push(yieldsOf, e.srcId, e.dstId)
      fromIntent.set(e.dstId, e.srcId)
    }
  }
  for (const e of edges) {
    const intent = fromIntent.get(e.srcId)
    if (e.rel === 'proves' && intent !== undefined) {
      push(yieldsOf, intent, e.dstId)
      fromIntent.set(e.dstId, intent)
    }
  }
  return { parentsOf, yieldsOf, fromIntent }
}

export function intentPhase(node: ScanNode): IntentPhase {
  const outcome = node.payload.outcome as IntentOutcome | undefined
  if (node.state === 'done' && outcome?.kind === 'finished' && outcome.exhausted) return 'exhausted'
  if (node.state === 'blocked' && outcome?.kind === 'stopped' && outcome.reason.code === 'scan.max_turns')
    return 'exhausted'
  if (node.state === 'open' || node.state === 'running' || node.state === 'done') return node.state
  return 'blocked'
}

export function graphOverview(store: ScanStore, scanId: number): Record<string, unknown> {
  const nodes = store.detail(scanId).nodes
  const links = lineage(store.edgesOf(scanId), nodes)
  const goal = nodes.find((n) => n.kind === 'goal')
  const intents = nodes.filter((n) => n.kind === 'intent')
  const facts = nodes.filter((n) => n.kind === 'fact').reverse()
  const findings = nodes.filter((n) => n.kind === 'finding').reverse()
  const compact = (n: ScanNode) => {
    const verifies = verifiesOf(n.payload)
    const parents = links.parentsOf.get(n.id)
    const yields = links.yieldsOf.get(n.id)
    return {
      id: n.id,
      summary: n.title,
      state: intentPhase(n),
      ...(n.payload.priority && n.payload.priority !== 'normal' ? { priority: n.payload.priority } : {}),
      ...(verifies !== null ? { verifies } : {}),
      ...(parents ? { parents } : {}),
      ...(yields ? { yields } : {})
    }
  }
  const open = store.openIntents(scanId)
  const finished = intents.filter((n) => n.state === 'done' || n.state === 'blocked').reverse()
  const verdictOf = (finding: ScanNode) => {
    const check = intents.findLast((n) => verifiesOf(n.payload) === finding.id)
    const verdict = check?.payload.verdict as { result?: unknown } | undefined
    if (!check) return undefined
    return typeof verdict?.result === 'string' ? verdict.result : check.state === 'blocked' ? 'stopped' : 'checking'
  }
  return {
    goal: goal ? { id: goal.id, state: goal.state, text: goal.title } : null,
    owner_hints: store.ownerMessages(scanId, goal?.id).map((m) => m.text),
    frontier_open: open.length,
    open_intents: open.slice(0, OPEN_INTENTS).map(compact),
    running_intents: intents.filter((n) => n.state === 'running').map(compact),
    done_intents_total: finished.length,
    recent_done_intents: finished.slice(0, RECENT_DONE).map(compact),
    findings_total: findings.length,
    finding_list: findings.slice(0, FINDING_LIST).map((n) => ({
      id: n.id,
      summary: n.title,
      severity: n.payload.severity,
      verification: verdictOf(n),
      from_intent: links.fromIntent.get(n.id)
    })),
    facts: facts.length,
    recent_facts: facts.slice(0, RECENT_FACTS).map((n) => ({
      id: n.id,
      summary: n.title,
      ...(typeof n.payload.confidence === 'string' ? { confidence: n.payload.confidence } : {}),
      from_intent: links.fromIntent.get(n.id)
    }))
  }
}
