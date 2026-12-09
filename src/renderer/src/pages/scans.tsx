import { useCallback, useState } from 'react'
import { ArrowLeft, ArrowRight, Bug, Download, Lightbulb, ListTree, Play, Radar, Square } from 'lucide-react'
import type { ScanDetail, ScanNode, ScanStatus, Severity } from '@shared/api'
import {
  ErrorText,
  isActive,
  PageHeader,
  Panel,
  ScanStatusBadge,
  SEVERITIES,
  SeverityBadge,
  StatCard
} from '@renderer/components/page'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { formatTime, loadScans, loadTargets } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'
import { cn } from '@renderer/lib/utils'

const SELECT = 'h-9 rounded-md border border-input bg-transparent px-2 text-sm'

export function Scans({ scanId, navigate }: { scanId: number | null; navigate: Navigate }) {
  return scanId === null ? <ScanList navigate={navigate} /> : <ScanView scanId={scanId} navigate={navigate} />
}

function ScanList({ navigate }: { navigate: Navigate }) {
  const scans = useQuery(loadScans, 'scan.updated')
  const targets = useQuery(loadTargets)
  const [targetId, setTargetId] = useState<number | null>(null)
  const [status, setStatus] = useState<ScanStatus | 'all'>('all')
  const [error, setError] = useState('')
  const current = targets.data?.find((t) => t.id === targetId) ?? targets.data?.[0]

  const start = async () => {
    if (!current) return
    setError('')
    try {
      const scan = await server.call('scan.start', { targetId: current.id })
      navigate({ page: 'scans', scanId: scan.id })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const cancel = (id: number) => server.call('scan.cancel', { scanId: id }).catch((e: Error) => setError(e.message))

  const all = scans.data ?? []
  const visible = status === 'all' ? all : all.filter((r) => r.scan.status === status)

  return (
    <>
      <PageHeader
        title="Scans"
        description="Every scan run against your targets"
        actions={
          current && (
            <>
              <select
                aria-label="Scan target"
                className={cn(SELECT, 'max-w-64')}
                value={current.id}
                onChange={(e) => setTargetId(Number(e.target.value))}
              >
                {targets.data?.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.value}
                  </option>
                ))}
              </select>
              <Button onClick={start}>
                <Play />
                Start scan
              </Button>
            </>
          )
        }
      />
      <ErrorText>{error || scans.error || targets.error}</ErrorText>
      <Panel>
        <div className="flex items-center gap-3 border-b p-3">
          <select
            aria-label="Scan status"
            className={SELECT}
            value={status}
            onChange={(e) => setStatus(e.target.value as ScanStatus | 'all')}
          >
            <option value="all">All statuses</option>
            <option value="running">Running</option>
            <option value="queued">Queued</option>
            <option value="done">Done</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <span className="text-xs text-muted-foreground">
            {visible.length} / {all.length}
          </span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">ID</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Finished</TableHead>
              <TableHead className="pr-4 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  {all.length === 0 ? 'No scans yet. Start one from a target.' : 'No scans match.'}
                </TableCell>
              </TableRow>
            ) : (
              visible.map(({ scan, target }) => (
                <TableRow key={scan.id}>
                  <TableCell className="pl-4">
                    <Badge variant="secondary" className="font-mono">
                      #{scan.id}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-medium">
                    {target.value}
                    {scan.retestOf !== null && (
                      <span className="ml-2 text-xs text-muted-foreground">retest of #{scan.retestOf}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <ScanStatusBadge status={scan.status} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">
                    {formatTime(scan.createdAt)}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">
                    {formatTime(scan.finishedAt)}
                  </TableCell>
                  <TableCell className="pr-4">
                    <div className="flex justify-end gap-1">
                      {isActive(scan.status) && (
                        <Button variant="outline" size="sm" onClick={() => cancel(scan.id)}>
                          <Square />
                          Cancel
                        </Button>
                      )}
                      <Button
                        size="sm"
                        onClick={() => navigate({ page: 'scans', scanId: scan.id })}
                        aria-label={`Open scan ${scan.id}`}
                      >
                        Open
                        <ArrowRight />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </>
  )
}

function ScanView({ scanId, navigate }: { scanId: number; navigate: Navigate }) {
  const load = useCallback(() => server.call('scan.get', { scanId }), [scanId])
  const detail = useQuery(load, 'scan.updated')
  const [error, setError] = useState('')
  const scan = detail.data?.scan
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
        All scans
      </Button>
      <PageHeader
        title={`Scan #${scanId}`}
        description={scan ? `Created ${formatTime(scan.createdAt)}` : 'Loading'}
        actions={
          scan && (
            <>
              {isActive(scan.status) && (
                <Button
                  variant="outline"
                  onClick={() => server.call('scan.cancel', { scanId }).catch((e: Error) => setError(e.message))}
                >
                  <Square />
                  Cancel scan
                </Button>
              )}
              <Button variant="outline" onClick={() => downloadReport(scanId).catch((e: Error) => setError(e.message))}>
                <Download />
                Download report
              </Button>
            </>
          )
        }
      />
      <ErrorText>{error || detail.error || scan?.error}</ErrorText>
      {detail.data && (
        <>
          <div className="mb-6 grid grid-cols-4 gap-3">
            <StatCard label="Status" value={<ScanStatusBadge status={detail.data.scan.status} />} icon={Radar} />
            <StatCard label="Intents" value={count('intent')} icon={Lightbulb} />
            <StatCard label="Facts" value={count('fact')} icon={ListTree} />
            <StatCard
              label="Findings"
              value={count('finding')}
              icon={Bug}
              tone={count('finding') ? 'danger' : undefined}
            />
          </div>
          <NodeTable detail={detail.data} />
        </>
      )}
    </>
  )
}

function NodeTable({ detail }: { detail: ScanDetail }) {
  const rows = flatten(detail)
  return (
    <Panel title="Node graph">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24 pl-4">Kind</TableHead>
            <TableHead>Title</TableHead>
            <TableHead className="pr-4">State</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={3} className="h-24 text-center text-muted-foreground">
                No nodes yet.
              </TableCell>
            </TableRow>
          ) : (
            rows.map(({ node, depth }) => (
              <TableRow key={node.id}>
                <TableCell className="pl-4">
                  <Badge variant="outline">{node.kind}</Badge>
                </TableCell>
                <TableCell className="whitespace-normal" style={{ paddingLeft: `${depth * 1.25 + 0.5}rem` }}>
                  <span className={node.kind === 'finding' ? 'font-medium' : ''}>{node.title}</span>
                </TableCell>
                <TableCell className="pr-4">
                  <NodeState node={node} />
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </Panel>
  )
}

function NodeState({ node }: { node: ScanNode }) {
  const severity = node.payload.severity
  if (node.kind === 'finding' && typeof severity === 'string' && isSeverity(severity)) {
    return <SeverityBadge severity={severity} />
  }
  return <span className="text-xs text-muted-foreground">{node.state}</span>
}

const isSeverity = (s: string): s is Severity => (SEVERITIES as string[]).includes(s)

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

async function downloadReport(scanId: number): Promise<void> {
  const report = await server.call('scan.report', { scanId })
  const url = URL.createObjectURL(new Blob([report.markdown], { type: 'text/markdown' }))
  const link = document.createElement('a')
  link.href = url
  link.download = report.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
