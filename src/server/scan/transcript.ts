import type { AgentEvent } from '@mariozechner/pi-agent-core'
import type { AgentName } from '@shared/api'
import type { ScanStore } from './store'

export function recordTranscript(
  store: ScanStore,
  scanId: number,
  nodeId: number | null,
  agent: AgentName,
  connection: () => string
): (event: AgentEvent) => void {
  return (event) => {
    if (event.type !== 'message_end') return
    const msg = event.message
    if (!('role' in msg) || msg.role !== 'assistant') return
    const text = joined(msg.content.map((part) => (part.type === 'text' ? part.text : '')))
    const toolCalls = msg.content.flatMap((part) =>
      part.type === 'toolCall' ? [{ name: part.name, args: JSON.stringify(part.arguments ?? {}) }] : []
    )
    store.recordMessage(scanId, nodeId, agent, {
      connection: connection(),
      model: msg.responseModel ?? msg.model,
      thinking: joined(msg.content.map((part) => (part.type === 'thinking' ? part.thinking : ''))),
      text: msg.errorMessage && !text ? msg.errorMessage : text,
      toolCalls,
      stopReason: msg.stopReason,
      inputTokens: msg.usage?.input ?? 0,
      outputTokens: msg.usage?.output ?? 0,
      cacheReadTokens: msg.usage?.cacheRead ?? 0
    })
  }
}

function joined(parts: string[]): string {
  return parts.filter(Boolean).join('\n')
}
