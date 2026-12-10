import { useMemo } from 'react'
import { Bug, Coins, ListChecks } from 'lucide-react'
import type { ScanDetail, ScanNode, ScanSummary } from '@shared/api'
import { CheckCounts, LinkRow, SEVERITIES, SeverityCounts, StatCard, useNodeTitle } from '@renderer/components/page'
import { NodeBadge } from '@renderer/components/scan-graph'
import { Badge } from '@renderer/components/ui/badge'
import { TableCell, TableHead, TableRow } from '@renderer/components/ui/table'
import { VirtualTable } from '@renderer/components/virtual-list'
import { useI18n } from '@renderer/i18n'
import { staticList } from '@renderer/lib/hooks'

export function WorkStats({ summary, detail }: { summary: ScanSummary | null; detail: ScanDetail | null }) {
  const { t, locale } = useI18n()
  const usage = detail?.usage
  const tokens = usage ? usage.inputTokens + usage.cacheReadTokens + usage.outputTokens : 0
  const findings = summary ? SEVERITIES.reduce((sum, s) => sum + summary.stats.findings[s], 0) : 0
  return (
    <div className="mb-4 grid grid-cols-3 gap-3">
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
