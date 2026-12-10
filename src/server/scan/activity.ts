import type { AgentEvent } from '@mariozechner/pi-agent-core'
import type { AgentActivity, AgentName, AgentPhase } from '@shared/api'

const TEXT_CHARS = 600
const DETAIL_CHARS = 160

export class ActivityBoard {
  private readonly scans = new Map<number, Map<string, AgentActivity>>()

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly changed: (scanId: number) => void = () => undefined
  ) {}

  start(scanId: number, agent: AgentName, nodeId: number | null, title: string): string {
    const key = nodeId === null ? agent : `${agent}:${nodeId}`
    const at = this.now().toISOString()
    this.entries(scanId).set(key, {
      key,
      agent,
      nodeId,
      title,
      phase: 'thinking',
      tool: null,
      detail: null,
      text: '',
      turns: 0,
      startedAt: at,
      phaseAt: at
    })
    this.changed(scanId)
    return key
  }

  waiting(scanId: number, agent: AgentName): string {
    const key = this.start(scanId, agent, null, '')
    this.setPhase(scanId, key, 'waiting')
    return key
  }

  observe(scanId: number, key: string): (event: AgentEvent) => void {
    return (event) => {
      const entry = this.scans.get(scanId)?.get(key)
      if (!entry) return
      switch (event.type) {
        case 'turn_end':
          entry.turns += 1
          break
        case 'message_update': {
          const msg = event.message
          if (!('role' in msg) || msg.role !== 'assistant') return
          const text = msg.content
            .map((part) => (part.type === 'text' ? part.text : part.type === 'thinking' ? part.thinking : ''))
            .filter(Boolean)
            .join('\n')
            .trim()
          if (text) entry.text = text.slice(-TEXT_CHARS)
          if (entry.phase !== 'thinking') this.setPhase(scanId, key, 'thinking')
          this.changed(scanId)
          break
        }
        case 'tool_execution_start':
          entry.tool = event.toolName
          entry.detail = argsSummary(event.args)
          this.setPhase(scanId, key, 'tool')
          this.changed(scanId)
          break
        case 'tool_execution_end':
          entry.tool = null
          entry.detail = null
          this.setPhase(scanId, key, 'thinking')
          this.changed(scanId)
          break
      }
    }
  }

  end(scanId: number, key: string): void {
    this.scans.get(scanId)?.delete(key)
    this.changed(scanId)
  }

  list(scanId: number): AgentActivity[] {
    return [...(this.scans.get(scanId)?.values() ?? [])].map((entry) => ({ ...entry }))
  }

  clear(scanId: number): void {
    this.scans.delete(scanId)
    this.changed(scanId)
  }

  private setPhase(scanId: number, key: string, phase: AgentPhase): void {
    const entry = this.scans.get(scanId)?.get(key)
    if (!entry) return
    entry.phase = phase
    entry.phaseAt = this.now().toISOString()
  }

  private entries(scanId: number): Map<string, AgentActivity> {
    let entries = this.scans.get(scanId)
    if (!entries) {
      entries = new Map()
      this.scans.set(scanId, entries)
    }
    return entries
  }
}

export function argsSummary(args: unknown): string | null {
  if (args === null || typeof args !== 'object') return null
  const record = args as Record<string, unknown>
  const head = ['url', 'title', 'summary'].map((name) => record[name]).find((value) => typeof value === 'string')
  const text = typeof head === 'string' ? head : JSON.stringify(record)
  return text.replace(/\s+/g, ' ').slice(0, DETAIL_CHARS)
}
