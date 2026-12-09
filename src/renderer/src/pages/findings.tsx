import { Fragment, useState } from 'react'
import { AlertTriangle, Bug, ChevronRight, Info, RotateCcw, Search, ShieldAlert } from 'lucide-react'
import type { Finding, RetestOutcome, Severity } from '@shared/api'
import {
  ErrorText,
  PageHeader,
  Panel,
  SEVERITIES,
  SeverityBadge,
  StatCard,
  type Tone,
  ToneBadge
} from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { formatTime, loadFindings } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'
import { cn } from '@renderer/lib/utils'

const RETEST: Record<RetestOutcome, { label: string; tone: Tone }> = {
  running: { label: 'Retesting', tone: 'info' },
  'still-present': { label: 'Still present', tone: 'danger' },
  fixed: { label: 'Fixed', tone: 'success' },
  inconclusive: { label: 'Inconclusive', tone: 'muted' }
}

type StateFilter = Finding['state'] | 'all'

export function Findings() {
  const findings = useQuery(loadFindings, 'scan.updated')
  const [open, setOpen] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [severity, setSeverity] = useState<Severity | 'all'>('all')
  const [state, setState] = useState<StateFilter>('confirmed')
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState('')

  const act = async (id: number, work: () => Promise<unknown>) => {
    setError('')
    setBusy(id)
    try {
      await work()
      await findings.reload()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const all = findings.data ?? []
  const confirmed = all.filter((f) => f.state === 'confirmed')
  const bySeverity = (s: Severity) => confirmed.filter((f) => f.severity === s).length
  const needle = query.trim().toLowerCase()
  const visible = all.filter(
    (f) =>
      (state === 'all' || f.state === state) &&
      (severity === 'all' || f.severity === severity) &&
      (!needle || `${f.title} ${f.detail} ${f.target} ${f.category}`.toLowerCase().includes(needle))
  )

  return (
    <>
      <PageHeader title="Findings" description="Vulnerabilities found across every scan" />
      <div className="mb-6 grid grid-cols-5 gap-3">
        <StatCard label="Open findings" value={confirmed.length} icon={Bug} />
        <StatCard label="Critical" value={bySeverity('critical')} icon={ShieldAlert} tone="danger" />
        <StatCard label="High" value={bySeverity('high')} icon={AlertTriangle} tone="danger" />
        <StatCard label="Medium" value={bySeverity('medium')} icon={AlertTriangle} tone="warning" />
        <StatCard label="Low" value={bySeverity('low')} icon={Info} tone="info" />
      </div>
      <ErrorText>{error || findings.error}</ErrorText>
      <Panel>
        <div className="flex flex-wrap items-center gap-3 border-b p-3">
          <div className="relative w-72">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search findings"
              className="pl-8"
              placeholder="Search findings"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex rounded-md border p-0.5">
            {(['all', ...SEVERITIES] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={severity === s}
                className={cn(
                  'rounded-sm px-2.5 py-1 text-xs capitalize text-muted-foreground',
                  severity === s && 'bg-secondary font-medium text-foreground'
                )}
                onClick={() => setSeverity(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <select
            aria-label="Finding status"
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
            value={state}
            onChange={(e) => setState(e.target.value as StateFilter)}
          >
            <option value="confirmed">Open</option>
            <option value="dismissed">Dismissed</option>
            <option value="all">All statuses</option>
          </select>
          <span className="text-xs text-muted-foreground">
            {visible.length} / {all.length}
          </span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8 pl-4" />
              <TableHead>Severity</TableHead>
              <TableHead>Finding</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Found</TableHead>
              <TableHead className="pr-4 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  {all.length === 0 ? 'No findings yet.' : 'No findings match.'}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((f) => (
                <FindingRow
                  key={f.id}
                  finding={f}
                  open={open === f.id}
                  toggle={() => setOpen(open === f.id ? null : f.id)}
                  busy={busy === f.id}
                  retest={() => act(f.id, () => server.call('finding.retest', { findingId: f.id }))}
                  setState={(next) =>
                    act(f.id, () => server.call('finding.setState', { findingId: f.id, state: next }))
                  }
                />
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </>
  )
}

function FindingStatus({ finding }: { finding: Finding }) {
  if (finding.state === 'dismissed') return <ToneBadge tone="muted">Dismissed</ToneBadge>
  if (finding.retest) {
    const { label, tone } = RETEST[finding.retest.outcome]
    return <ToneBadge tone={tone}>{label}</ToneBadge>
  }
  return <ToneBadge tone="warning">Open</ToneBadge>
}

function FindingRow({
  finding,
  open,
  toggle,
  busy,
  retest,
  setState
}: {
  finding: Finding
  open: boolean
  toggle: () => void
  busy: boolean
  retest: () => void
  setState: (state: Finding['state']) => void
}) {
  const dismissed = finding.state === 'dismissed'
  return (
    <Fragment>
      <TableRow data-state={open ? 'selected' : undefined}>
        <TableCell className="pl-4">
          <Button variant="ghost" size="icon-xs" onClick={toggle} aria-label={`Details of ${finding.title}`}>
            <ChevronRight className={cn('transition-transform', open && 'rotate-90')} />
          </Button>
        </TableCell>
        <TableCell>
          <SeverityBadge severity={finding.severity} />
        </TableCell>
        <TableCell className="max-w-96 whitespace-normal">
          <button type="button" className="text-left font-medium hover:underline" onClick={toggle}>
            {finding.title}
          </button>
          <div className="line-clamp-1 text-xs text-muted-foreground">
            {finding.category && `${finding.category}, `}
            {finding.detail}
          </div>
        </TableCell>
        <TableCell>
          <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">{finding.target}</span>
        </TableCell>
        <TableCell>
          <FindingStatus finding={finding} />
        </TableCell>
        <TableCell className="text-xs text-muted-foreground tabular-nums">{formatTime(finding.createdAt)}</TableCell>
        <TableCell className="pr-4">
          <div className="flex justify-end gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={busy || finding.retest?.outcome === 'running'}
              aria-label={`Retest ${finding.title}`}
              onClick={retest}
            >
              <RotateCcw />
              Retest
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              aria-label={`${dismissed ? 'Restore' : 'Dismiss'} ${finding.title}`}
              onClick={() => setState(dismissed ? 'confirmed' : 'dismissed')}
            >
              {dismissed ? 'Restore' : 'Dismiss'}
            </Button>
          </div>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={7} className="bg-muted/30 px-4 py-3 whitespace-pre-wrap text-xs">
            <p className="mb-2">{finding.detail}</p>
            <pre className="max-h-64 overflow-auto rounded-md border bg-background p-2">{finding.evidence}</pre>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  )
}
