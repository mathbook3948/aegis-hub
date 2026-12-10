import { useCallback, useState } from 'react'
import { ArrowLeft, Bug, Coins, Pause, Search, Download, Lightbulb, ListTree, Play, Radar, Square } from 'lucide-react'
import type { ScanDetail, ScanNode, ScanStatus, Severity } from '@shared/api'
import {
  EmptyRow,
  ErrorText,
  isActive,
  LinkRow,
  PageHeader,
  Panel,
  IconAction,
  RowActions,
  Duration,
  elapsedSeconds,
  ScanProgress,
  ScanStatusBadge,
  SelectField,
  SEVERITIES,
  SeverityCounts,
  SortHead,
  StatCard,
  sortBy,
  ToneBadge,
  useNodeTitle,
  useNow,
  useSort
} from '@renderer/components/page'
import { NodeSheet } from '@renderer/components/node-sheet'
import { HintButton, HintList } from '@renderer/components/scan-hints'
import { AgentsTable, useAgents } from '@renderer/components/agent-activity'
import { ChecksTable, ReportView, ScanFindings, Timeline, ToolCalls } from '@renderer/components/scan-tabs'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { NodeBadge, ScanGraph } from '@renderer/components/scan-graph'
import { Badge } from '@renderer/components/ui/badge'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Button } from '@renderer/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { type Locale, useI18n } from '@renderer/i18n'
import { loadScans, loadTargets, type ScanRow } from '@renderer/lib/data'
import { Input } from '@renderer/components/ui/input'
import { usePolling, useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'

const POLL_MS = 2000

const STATUSES: ScanStatus[] = ['running', 'queued', 'done', 'failed', 'cancelled']

export function Scans({ scanId, navigate }: { scanId: number | null; navigate: Navigate }) {
  return scanId === null ? (
    <ScanList navigate={navigate} />
  ) : (
    <ScanView key={scanId} scanId={scanId} navigate={navigate} />
  )
}

function ScanList({ navigate }: { navigate: Navigate }) {
  const { t, time } = useI18n()
  const scans = useQuery(loadScans, 'scan.updated')
  const targets = useQuery(loadTargets)
  const [targetId, setTargetId] = useState<number | null>(null)
  const [status, setStatus] = useState<ScanStatus | 'all'>('all')
  const [query, setQuery] = useState('')
  const [error, setError] = useState<unknown>(null)
  const current = targets.data?.find((target) => target.id === targetId) ?? targets.data?.[0]

  const start = async () => {
    if (!current) return
    setError(null)
    try {
      const scan = await server.call('scan.start', { targetId: current.id })
      navigate({ page: 'scans', scanId: scan.id })
    } catch (e) {
      setError(e)
    }
  }

  const cancel = (id: number) => server.call('scan.cancel', { scanId: id }).catch(setError)

  const all = scans.data ?? []
  const active = all.some((row) => isActive(row.scan.status))
  usePolling(scans.reload, active, POLL_MS)
  const now = useNow(active)
  const { sort, toggle } = useSort<SortKey>({ key: 'id', desc: true })
  const needle = query.trim().toLowerCase()
  const filtered = all.filter(
    (row) =>
      (status === 'all' || row.scan.status === status) && (!needle || row.target.value.toLowerCase().includes(needle))
  )
  const visible = sortBy(filtered, sort, (row, key) => sortValue(row, key, now))

  return (
    <>
      <PageHeader
        title={t.nav.scans}
        description={t.scans.description}
        actions={
          current && (
            <>
              <SelectField
                label={t.scans.scanTarget}
                value={String(current.id)}
                options={(targets.data ?? []).map((target) => ({ value: String(target.id), label: target.value }))}
                onChange={(id) => setTargetId(Number(id))}
                className="max-w-64"
              />
              <Button onClick={start}>
                <Play />
                {t.scans.start}
              </Button>
            </>
          )
        }
      />
      <ErrorText error={error ?? scans.error ?? targets.error} />
      <Panel>
        <div className="flex items-center gap-3 border-b p-3">
          <div className="relative w-72">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label={t.scans.search}
              className="pl-8"
              placeholder={t.scans.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <SelectField
            label={t.scans.status}
            value={status}
            options={[
              { value: 'all' as const, label: t.common.allStatuses },
              ...STATUSES.map((value) => ({ value, label: t.scanStatus[value] }))
            ]}
            onChange={setStatus}
            className="w-40"
          />
          <span className="text-xs text-muted-foreground">{t.common.count(visible.length, all.length)}</span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <SortHead label={t.scans.id} column="id" sort={sort} onSort={toggle} className="pl-4" />
              <TableHead className="w-full">{t.scans.target}</TableHead>
              <TableHead>{t.scans.statusColumn}</TableHead>
              <SortHead label={t.scans.progress} column="progress" sort={sort} onSort={toggle} />
              <SortHead label={t.scans.findings} column="findings" sort={sort} onSort={toggle} />
              <SortHead
                label={t.scans.requests}
                column="requests"
                sort={sort}
                onSort={toggle}
                className="hidden xl:table-cell"
              />
              <SortHead
                label={t.scans.elapsed}
                column="duration"
                sort={sort}
                onSort={toggle}
                className="hidden lg:table-cell"
              />
              <TableHead className="hidden 2xl:table-cell">{t.scans.created}</TableHead>
              <TableHead className="pr-4 text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <EmptyRow colSpan={9} text={all.length === 0 ? t.scans.empty : t.scans.noMatch} />
            ) : (
              visible.map(({ scan, target }) => (
                <LinkRow
                  key={scan.id}
                  open={() => navigate({ page: 'scans', scanId: scan.id })}
                  label={t.scans.openLabel(scan.id)}
                >
                  <TableCell className="pl-4">
                    <Badge variant="secondary" className="font-mono">
                      #{scan.id}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-0 truncate font-medium" title={target.value}>
                    {target.value}
                    {scan.retestOf !== null && (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        {t.scans.retestOf(scan.retestOf)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <ScanStatusBadge status={scan.status} />
                  </TableCell>
                  <TableCell>
                    <ScanProgress stats={scan.stats} />
                  </TableCell>
                  <TableCell>
                    <SeverityCounts findings={scan.stats.findings} />
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground tabular-nums xl:table-cell">
                    {scan.stats.attempts}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <Duration seconds={elapsedSeconds(scan, now)} />
                  </TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground tabular-nums 2xl:table-cell">
                    {time(scan.createdAt)}
                  </TableCell>
                  <RowActions>
                    {isActive(scan.status) && (
                      <IconAction
                        icon={Square}
                        tip={t.scans.cancel}
                        label={t.scans.cancel}
                        onClick={() => cancel(scan.id)}
                      />
                    )}
                  </RowActions>
                </LinkRow>
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </>
  )
}

type SortKey = 'id' | 'progress' | 'findings' | 'requests' | 'duration'

const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 10000, high: 1000, medium: 100, low: 10, info: 1 }

function sortValue({ scan }: ScanRow, key: SortKey, now: number): number {
  const { stats } = scan
  if (key === 'progress') return stats.intentsTotal === 0 ? 0 : stats.intentsDone / stats.intentsTotal
  if (key === 'findings') return SEVERITIES.reduce((sum, s) => sum + stats.findings[s] * SEVERITY_WEIGHT[s], 0)
  if (key === 'requests') return stats.attempts
  if (key === 'duration') return elapsedSeconds(scan, now) ?? -1
  return scan.id
}

function ScanView({ scanId, navigate }: { scanId: number; navigate: Navigate }) {
  const { t, time } = useI18n()
  const load = useCallback(() => server.call('scan.get', { scanId }), [scanId])
  const detail = useQuery(load, 'scan.updated')
  const [error, setError] = useState<unknown>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [view, setView] = useState<'graph' | 'list'>('graph')
  const [tab, setTab] = useState<ScanTab>('graph')
  const { locale } = useI18n()
  const scan = detail.data?.scan
  const active = scan !== undefined && isActive(scan.status)
  usePolling(detail.reload, active, POLL_MS)
  const agents = useAgents(scanId, active)
  const busyAgents = agents.filter((a) => a.phase !== 'idle').length
  const count = (kind: ScanNode['kind']) => detail.data?.nodes.filter((n) => n.kind === kind).length ?? 0

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="mb-2 -ml-2"
        onClick={() => navigate({ page: 'scans', scanId: null })}
      >
        <ArrowLeft />
        {t.scans.allScans}
      </Button>
      <PageHeader
        title={t.scans.title(scanId)}
        description={scan ? t.scans.createdAt(time(scan.createdAt)) : t.scans.loading}
        actions={
          scan && (
            <>
              {scan.status === 'running' &&
                (scan.pausedAt === null ? (
                  <Button variant="outline" onClick={() => server.call('scan.pause', { scanId }).catch(setError)}>
                    <Pause />
                    {t.scans.pause}
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => server.call('scan.resume', { scanId }).catch(setError)}>
                    <Play />
                    {t.scans.resume}
                  </Button>
                ))}
              {isActive(scan.status) && scan.retestOf === null && (
                <HintButton scanId={scanId} onSent={() => void detail.reload()} />
              )}
              {isActive(scan.status) && (
                <Button variant="outline" onClick={() => server.call('scan.cancel', { scanId }).catch(setError)}>
                  <Square />
                  {t.scans.cancelScan}
                </Button>
              )}
              <Button variant="outline" onClick={() => downloadReport(scanId, locale).catch(setError)}>
                <Download />
                {t.scans.report}
              </Button>
            </>
          )
        }
      />
      <ErrorText error={error ?? detail.error ?? scan?.error} />
      {detail.data && (
        <>
          <div className="mb-6 grid grid-cols-5 gap-3">
            <StatCard
              label={t.scans.statusColumn}
              value={
                <span className="flex items-center gap-1.5">
                  <ScanStatusBadge status={detail.data.scan.status} />
                  {detail.data.scan.pausedAt !== null && (
                    <span title={t.scans.pausedHint}>
                      <ToneBadge tone="warning">{t.scans.paused}</ToneBadge>
                    </span>
                  )}
                </span>
              }
              icon={Radar}
            />
            <StatCard label={t.scans.intents} value={count('intent')} icon={Lightbulb} />
            <StatCard label={t.scans.facts} value={count('fact')} icon={ListTree} />
            <StatCard
              label={t.scans.findings}
              value={count('finding')}
              icon={Bug}
              tone={count('finding') ? 'danger' : undefined}
            />
            <StatCard
              label={t.scans.tokens}
              value={(
                detail.data.usage.inputTokens +
                detail.data.usage.cacheReadTokens +
                detail.data.usage.outputTokens
              ).toLocaleString(locale)}
              icon={Coins}
            >
              {t.scans.tokenSplit(
                (detail.data.usage.inputTokens + detail.data.usage.cacheReadTokens).toLocaleString(locale),
                detail.data.usage.outputTokens.toLocaleString(locale)
              )}
            </StatCard>
          </div>
          <Tabs value={tab} onValueChange={(value) => setTab(value as ScanTab)} aria-label={t.scans.sections}>
            <TabsList>
              <TabsTrigger value="overview">{t.scans.tabOverview}</TabsTrigger>
              <TabsTrigger value="graph">{t.scans.graph}</TabsTrigger>
              <TabsTrigger value="agents">
                {t.scans.tabAgents}
                {busyAgents > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-[10px] leading-4 text-primary-foreground tabular-nums">
                    {busyAgents}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger value="timeline">{t.scans.tabTimeline}</TabsTrigger>
              <TabsTrigger value="calls">{t.scans.attempts}</TabsTrigger>
              <TabsTrigger value="findings">{t.scans.tabFindings}</TabsTrigger>
              <TabsTrigger value="report">{t.scans.tabReport}</TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="mt-2 flex flex-col gap-4">
              {detail.data.hints.length > 0 && (
                <Panel title={t.scans.hints}>
                  <HintList hints={detail.data.hints} />
                </Panel>
              )}
              <Panel title={t.scans.checks}>
                <ChecksTable detail={detail.data} onSelect={setSelected} />
              </Panel>
            </TabsContent>
            <TabsContent value="graph" className="mt-2">
              <Panel
                title={t.scans.graph}
                actions={
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={view}
                    onValueChange={(v) => v && setView(v as 'graph' | 'list')}
                    aria-label={t.scans.viewMode}
                  >
                    <ToggleGroupItem value="graph">{t.scans.graphView}</ToggleGroupItem>
                    <ToggleGroupItem value="list">{t.scans.listView}</ToggleGroupItem>
                  </ToggleGroup>
                }
              >
                {detail.data.nodes.length === 0 ? (
                  <p className="p-6 text-center text-muted-foreground text-sm">{t.scans.noNodes}</p>
                ) : view === 'graph' ? (
                  <ScanGraph detail={detail.data} selectedId={selected} onSelect={setSelected} />
                ) : (
                  <NodeTable detail={detail.data} onSelect={setSelected} />
                )}
              </Panel>
            </TabsContent>
            <TabsContent value="agents" className="mt-2">
              <Panel title={t.scans.tabAgents}>
                <AgentsTable agents={agents} detail={detail.data} onSelect={setSelected} />
              </Panel>
            </TabsContent>
            <TabsContent value="timeline" className="mt-2">
              <Panel title={t.scans.tabTimeline}>
                <Timeline detail={detail.data} active={active} onSelect={setSelected} />
              </Panel>
            </TabsContent>
            <TabsContent value="calls" className="mt-2">
              <Panel title={t.scans.attempts}>
                <ToolCalls detail={detail.data} active={active} onSelect={setSelected} />
              </Panel>
            </TabsContent>
            <TabsContent value="findings" className="mt-2">
              <Panel title={t.scans.tabFindings}>
                <ScanFindings detail={detail.data} onSelect={setSelected} navigate={navigate} />
              </Panel>
            </TabsContent>
            <TabsContent value="report" className="mt-2">
              <Panel title={t.scans.tabReport}>
                <ReportView scanId={scanId} locale={locale} />
              </Panel>
            </TabsContent>
          </Tabs>
          <NodeSheet
            detail={detail.data}
            active={active}
            nodeId={selected}
            onSelect={setSelected}
            onClose={() => setSelected(null)}
          />
        </>
      )}
    </>
  )
}

type ScanTab = 'overview' | 'graph' | 'agents' | 'timeline' | 'calls' | 'findings' | 'report'

function NodeTable({ detail, onSelect }: { detail: ScanDetail; onSelect: (id: number) => void }) {
  const { t } = useI18n()
  const title = useNodeTitle()
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-28 pl-4">{t.scans.kind}</TableHead>
          <TableHead className="w-full">{t.scans.nodeTitle}</TableHead>
          <TableHead className="pr-4">{t.scans.state}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {flatten(detail).map(({ node, depth }) => (
          <LinkRow
            key={node.id}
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
        ))}
      </TableBody>
    </Table>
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

async function downloadReport(scanId: number, locale: Locale): Promise<void> {
  const report = await server.call('scan.report', { scanId, locale })
  const url = URL.createObjectURL(new Blob([report.markdown], { type: 'text/markdown' }))
  const link = document.createElement('a')
  link.href = url
  link.download = report.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
