import { useCallback, useState } from 'react'
import { ArrowLeft, ArrowRight, Bug, Download, Lightbulb, ListTree, Play, Radar, Square } from 'lucide-react'
import type { ScanDetail, ScanNode, ScanStatus, Severity } from '@shared/api'
import {
  ErrorText,
  isActive,
  PageHeader,
  Panel,
  ScanStatusBadge,
  SelectField,
  SEVERITIES,
  SeverityBadge,
  StatCard
} from '@renderer/components/page'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { useI18n } from '@renderer/i18n'
import { loadScans, loadTargets } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'

const STATUSES: ScanStatus[] = ['running', 'queued', 'done', 'failed', 'cancelled']

export function Scans({ scanId, navigate }: { scanId: number | null; navigate: Navigate }) {
  return scanId === null ? <ScanList navigate={navigate} /> : <ScanView scanId={scanId} navigate={navigate} />
}

function ScanList({ navigate }: { navigate: Navigate }) {
  const { t, time } = useI18n()
  const scans = useQuery(loadScans, 'scan.updated')
  const targets = useQuery(loadTargets)
  const [targetId, setTargetId] = useState<number | null>(null)
  const [status, setStatus] = useState<ScanStatus | 'all'>('all')
  const [error, setError] = useState('')
  const current = targets.data?.find((target) => target.id === targetId) ?? targets.data?.[0]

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
      <ErrorText>{error || scans.error || targets.error}</ErrorText>
      <Panel>
        <div className="flex items-center gap-3 border-b p-3">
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
              <TableHead className="pl-4">{t.scans.id}</TableHead>
              <TableHead>{t.scans.target}</TableHead>
              <TableHead>{t.scans.statusColumn}</TableHead>
              <TableHead>{t.scans.created}</TableHead>
              <TableHead>{t.scans.finished}</TableHead>
              <TableHead className="pr-4 text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  {all.length === 0 ? t.scans.empty : t.scans.noMatch}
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
                      <span className="ml-2 text-xs text-muted-foreground">{t.scans.retestOf(scan.retestOf)}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <ScanStatusBadge status={scan.status} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">{time(scan.createdAt)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">{time(scan.finishedAt)}</TableCell>
                  <TableCell className="pr-4">
                    <div className="flex justify-end gap-1">
                      {isActive(scan.status) && (
                        <Button variant="outline" size="sm" onClick={() => cancel(scan.id)}>
                          <Square />
                          {t.scans.cancel}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        onClick={() => navigate({ page: 'scans', scanId: scan.id })}
                        aria-label={t.scans.openLabel(scan.id)}
                      >
                        {t.scans.open}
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
  const { t, time } = useI18n()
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
        {t.scans.allScans}
      </Button>
      <PageHeader
        title={t.scans.title(scanId)}
        description={scan ? t.scans.createdAt(time(scan.createdAt)) : t.scans.loading}
        actions={
          scan && (
            <>
              {isActive(scan.status) && (
                <Button
                  variant="outline"
                  onClick={() => server.call('scan.cancel', { scanId }).catch((e: Error) => setError(e.message))}
                >
                  <Square />
                  {t.scans.cancelScan}
                </Button>
              )}
              <Button variant="outline" onClick={() => downloadReport(scanId).catch((e: Error) => setError(e.message))}>
                <Download />
                {t.scans.report}
              </Button>
            </>
          )
        }
      />
      <ErrorText>{error || detail.error || scan?.error}</ErrorText>
      {detail.data && (
        <>
          <div className="mb-6 grid grid-cols-4 gap-3">
            <StatCard
              label={t.scans.statusColumn}
              value={<ScanStatusBadge status={detail.data.scan.status} />}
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
          </div>
          <NodeTable detail={detail.data} />
        </>
      )}
    </>
  )
}

function NodeTable({ detail }: { detail: ScanDetail }) {
  const { t } = useI18n()
  const rows = flatten(detail)
  return (
    <Panel title={t.scans.graph}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24 pl-4">{t.scans.kind}</TableHead>
            <TableHead>{t.scans.nodeTitle}</TableHead>
            <TableHead className="pr-4">{t.scans.state}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={3} className="h-24 text-center text-muted-foreground">
                {t.scans.noNodes}
              </TableCell>
            </TableRow>
          ) : (
            rows.map(({ node, depth }) => (
              <TableRow key={node.id}>
                <TableCell className="pl-4">
                  <Badge variant="outline">{t.nodeKind[node.kind]}</Badge>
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
