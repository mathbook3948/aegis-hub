import type { AgentActivity, AgentPhase, ScanDetail } from '@shared/api'
import { Bot, Loader2, Workflow } from 'lucide-react'
import { useCallback } from 'react'
import { EmptyRow, LinkRow, type Tone, ToneBadge, useNodeTitle, useNow } from '@renderer/components/page'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { useI18n } from '@renderer/i18n'
import { usePolling, useQuery, useServerEvent } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'

const POLL_MS = 5000

const PHASE_TONE: Record<AgentPhase, Tone> = {
  idle: 'muted',
  waiting: 'warning',
  thinking: 'info',
  tool: 'success'
}

export function useAgents(scanId: number, active: boolean) {
  const load = useCallback(async () => {
    const at = Date.now()
    return { at, agents: active ? await server.call('scan.activity', { scanId }) : [] }
  }, [scanId, active])
  const query = useQuery(load, 'scan.updated')
  const mine = useCallback((event: { scanId: number }) => event.scanId === scanId, [scanId])
  const pushed = useServerEvent('scan.activity', mine)
  usePolling(query.reload, active, POLL_MS)
  if (!active) return []
  const fresh = pushed !== null && pushed.scanId === scanId && pushed.at >= (query.data?.at ?? 0)
  return fresh ? pushed.agents : (query.data?.agents ?? [])
}

export function AgentsTable({
  agents,
  detail,
  onSelect
}: {
  agents: AgentActivity[]
  detail: ScanDetail
  onSelect: (id: number) => void
}) {
  const { t } = useI18n()
  const title = useNodeTitle()
  const now = useNow(agents.length > 0)
  const nameOf = (agent: AgentActivity) => {
    const node = agent.nodeId === null ? undefined : detail.nodes.find((n) => n.id === agent.nodeId)
    return node ? title(node) : agent.title
  }
  return (
    <Table className="table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className="w-1/4 pl-4">{t.scans.agent}</TableHead>
          <TableHead className="w-36">{t.scans.state}</TableHead>
          <TableHead>{t.scans.agentDoing}</TableHead>
          <TableHead className="w-14 text-right">{t.scans.agentTurns}</TableHead>
          <TableHead className="w-20 pr-4 text-right">{t.scans.agentElapsed}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {agents.length === 0 ? (
          <EmptyRow colSpan={5} text={t.scans.noAgents} />
        ) : (
          agents.map((agent) => {
            const cells = (
              <>
                <TableCell className="pl-4">
                  <div className="flex min-w-0 items-center gap-2">
                    {agent.agent === 'planner' ? (
                      <Workflow className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <Bot className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{t.scans.agentName[agent.agent]}</div>
                      {agent.nodeId !== null && (
                        <div className="truncate text-xs text-muted-foreground" title={nameOf(agent)}>
                          {nameOf(agent)}
                        </div>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <ToneBadge tone={PHASE_TONE[agent.phase]}>
                    {(agent.phase === 'thinking' || agent.phase === 'tool') && (
                      <Loader2 className="size-3 animate-spin" />
                    )}
                    {t.scans.agentPhase[agent.phase]}
                  </ToneBadge>
                </TableCell>
                <TableCell className="text-xs">
                  <Doing agent={agent} />
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums">
                  {agent.phase === 'idle' ? '-' : agent.turns}
                </TableCell>
                <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                  {agent.startedAt === null
                    ? '-'
                    : t.scans.durationValue(Math.max(0, Math.round((now - Date.parse(agent.startedAt)) / 1000)))}
                </TableCell>
              </>
            )
            return agent.nodeId === null ? (
              <TableRow key={agent.key}>{cells}</TableRow>
            ) : (
              <LinkRow
                key={agent.key}
                open={() => onSelect(agent.nodeId ?? 0)}
                label={t.scans.openAgent(nameOf(agent))}
              >
                {cells}
              </LinkRow>
            )
          })
        )}
      </TableBody>
    </Table>
  )
}

function Doing({ agent }: { agent: AgentActivity }) {
  const { t } = useI18n()
  if (agent.phase === 'idle') return <span className="text-muted-foreground">{t.scans.plannerIdle}</span>
  if (agent.phase === 'tool' && agent.tool) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <code className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono">{agent.tool}</code>
        <span className="truncate font-mono text-muted-foreground" title={agent.detail ?? ''}>
          {agent.detail}
        </span>
      </div>
    )
  }
  const text = agent.text.split('\n').filter(Boolean).slice(-2).join(' ')
  return (
    <span className="line-clamp-2 break-words text-muted-foreground" title={agent.text}>
      {text || '-'}
    </span>
  )
}
