import { useMemo } from 'react'
import { Bug, Coins, Flag, ListChecks } from 'lucide-react'
import type { ScanDetail, ScanNode, ScanSummary } from '@shared/api'
import {
  CheckCounts,
  GoalBadge,
  Panel,
  LinkRow,
  SEVERITIES,
  SeverityCounts,
  StatCard,
  useNodeTitle
} from '@renderer/components/page'
import { NodeBadge } from '@renderer/components/scan-graph'
import { Badge } from '@renderer/components/ui/badge'
import { TableCell, TableHead, TableRow } from '@renderer/components/ui/table'
import { VirtualTable } from '@renderer/components/virtual-list'
import { type Locale, useI18n } from '@renderer/i18n'
import { staticList } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'

export function WorkStats({ summary, detail }: { summary: ScanSummary | null; detail: ScanDetail | null }) {
  const { t, locale, say } = useI18n()
  const usage = detail?.usage
  const tokens = usage ? usage.inputTokens + usage.cacheReadTokens + usage.outputTokens : 0
  const findings = summary ? SEVERITIES.reduce((sum, s) => sum + summary.stats.findings[s], 0) : 0
  const summaryText = detail?.nodes.find((n) => n.kind === 'goal')?.payload.summary
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatCard label={t.scans.goal} value={summary ? <GoalBadge scan={summary} /> : '-'} icon={Flag}>
        {summary ? (
          <span className="line-clamp-1" title={typeof summaryText === 'string' ? summaryText : undefined}>
            {typeof summaryText === 'string' && summary.goal === 'met'
              ? summaryText
              : summary.error
                ? say(summary.error)
                : `${t.scans.lastRun}: ${t.scanStatus[summary.status]}`}
          </span>
        ) : (
          t.targets.noRuns
        )}
      </StatCard>
      <StatCard
        label={t.scans.checks}
        value={summary ? Object.values(summary.stats.checks).reduce((a, b) => a + b, 0) : 0}
        icon={ListChecks}
      >
        {summary && <CheckCounts checks={summary.stats.checks} />}
      </StatCard>
      <StatCard label={t.scans.findings} value={findings} icon={Bug} tone={findings ? 'danger' : undefined}>
        {summary && findings > 0 && <SeverityCounts findings={summary.stats.findings} />}
      </StatCard>
      <StatCard label={t.scans.tokens} value={tokens.toLocaleString(locale)} icon={Coins}>
        {usage &&
          t.scans.tokenSplit(
            (usage.inputTokens + usage.cacheReadTokens).toLocaleString(locale),
            usage.outputTokens.toLocaleString(locale)
          )}
      </StatCard>
    </div>
  )
}

export function GoalPanel({ summary, detail }: { summary: ScanSummary | null; detail: ScanDetail | null }) {
  const { t, time, say } = useI18n()
  const title = useNodeTitle()
  const goal = detail?.nodes.find((n) => n.kind === 'goal')
  const text = goal?.payload.summary
  return (
    <Panel title={t.scans.goal}>
      <div className="grid gap-3 p-4 text-sm">
        {summary && goal ? (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <GoalBadge scan={summary} />
              <span className="min-w-0 truncate font-medium" title={title(goal)}>
                {title(goal)}
              </span>
            </div>
            {typeof text === 'string' && text !== '' && <p className="whitespace-pre-wrap break-words">{text}</p>}
            {summary.error && <p className="text-destructive">{say(summary.error)}</p>}
            <p className="text-xs text-muted-foreground">
              {t.scans.lastRun}: {t.scanStatus[summary.status]}
              {summary.startedAt && `, ${time(summary.startedAt)}`}
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">{t.targets.noRuns}</p>
        )}
      </div>
    </Panel>
  )
}

export function NodeTable({ detail, onSelect }: { detail: ScanDetail; onSelect: (id: number) => void }) {
  const { t } = useI18n()
  const title = useNodeTitle()
  const rows = useMemo(() => staticList(flatten(detail)), [detail])
  return (
    <VirtualTable
      list={rows}
      colSpan={3}
      empty={t.scans.noNodes}
      getKey={({ node }) => node.id}
      head={
        <TableRow>
          <TableHead className="w-28 pl-4">{t.scans.kind}</TableHead>
          <TableHead className="w-full">{t.scans.nodeTitle}</TableHead>
          <TableHead className="pr-4">{t.scans.state}</TableHead>
        </TableRow>
      }
      renderRow={({ node, depth }, measure) => (
        <LinkRow
          key={node.id}
          measure={measure}
          open={() => onSelect(node.id)}
          label={t.scans.nodeLabel(t.nodeKind[node.kind], title(node))}
        >
          <TableCell className="pl-4">
            <Badge variant="outline">{t.nodeKind[node.kind]}</Badge>
          </TableCell>
          <TableCell className="whitespace-normal" style={{ paddingLeft: `${depth * 1.25 + 0.5}rem` }}>
            <span className={node.kind === 'finding' ? 'font-medium' : ''}>{title(node)}</span>
          </TableCell>
          <TableCell className="pr-4">
            <NodeBadge node={node} />
          </TableCell>
        </LinkRow>
      )}
    />
  )
}

function flatten(detail: ScanDetail): { node: ScanNode; depth: number }[] {
  const byId = new Map(detail.nodes.map((n) => [n.id, n]))
  const hasParent = new Set(detail.edges.map((e) => e.dstId))
  const seen = new Set<number>()
  const out: { node: ScanNode; depth: number }[] = []
  const visit = (node: ScanNode, depth: number) => {
    if (seen.has(node.id)) return
    seen.add(node.id)
    out.push({ node, depth })
    for (const e of detail.edges) {
      const child = e.srcId === node.id ? byId.get(e.dstId) : undefined
      if (child) visit(child, depth + 1)
    }
  }
  for (const n of detail.nodes) if (!hasParent.has(n.id)) visit(n, 0)
  return out
}

export async function downloadReport(scanId: number, locale: Locale): Promise<void> {
  const report = await server.call('scan.report', { scanId, locale })
  const url = URL.createObjectURL(new Blob([report.markdown], { type: 'text/markdown' }))
  const link = document.createElement('a')
  link.href = url
  link.download = report.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
