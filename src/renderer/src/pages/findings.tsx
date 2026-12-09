import { Fragment, useState } from 'react'
import { AlertTriangle, Bug, ChevronRight, Info, RotateCcw, Search, ShieldAlert } from 'lucide-react'
import type { Finding, Severity } from '@shared/api'
import {
  EmptyRow,
  ErrorText,
  LinkRow,
  PageHeader,
  Panel,
  RETEST_TONE,
  RowActions,
  SelectField,
  SEVERITIES,
  SeverityBadge,
  StatCard,
  ToneBadge
} from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { useI18n } from '@renderer/i18n'
import { isOpen, loadFindings } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'
import { cn } from '@renderer/lib/utils'

type StateFilter = Finding['state'] | 'all'

export function Findings() {
  const { t } = useI18n()
  const findings = useQuery(loadFindings, 'scan.updated')
  const [open, setOpen] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [severity, setSeverity] = useState<Severity | 'all'>('all')
  const [state, setState] = useState<StateFilter>('confirmed')
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState<unknown>(null)

  const act = async (id: number, work: () => Promise<unknown>) => {
    setError(null)
    setBusy(id)
    try {
      await work()
      await findings.reload()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(null)
    }
  }

  const all = findings.data ?? []
  const unresolved = all.filter(isOpen)
  const bySeverity = (s: Severity) => unresolved.filter((f) => f.severity === s).length
  const needle = query.trim().toLowerCase()
  const visible = all.filter(
    (f) =>
      (state === 'all' || f.state === state) &&
      (severity === 'all' || f.severity === severity) &&
      (!needle || `${f.title} ${f.detail} ${f.target} ${f.category}`.toLowerCase().includes(needle))
  )

  return (
    <>
      <PageHeader title={t.nav.findings} description={t.findings.description} />
      <div className="mb-6 grid grid-cols-5 gap-3">
        <StatCard label={t.findings.open} value={unresolved.length} icon={Bug} />
        <StatCard label={t.severity.critical} value={bySeverity('critical')} icon={ShieldAlert} tone="danger" />
        <StatCard label={t.severity.high} value={bySeverity('high')} icon={AlertTriangle} tone="danger" />
        <StatCard label={t.severity.medium} value={bySeverity('medium')} icon={AlertTriangle} tone="warning" />
        <StatCard label={t.severity.low} value={bySeverity('low')} icon={Info} tone="info" />
      </div>
      <ErrorText error={error ?? findings.error} />
      <Panel>
        <div className="flex flex-wrap items-center gap-3 border-b p-3">
          <div className="relative w-72">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label={t.findings.search}
              className="pl-8"
              placeholder={t.findings.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label={t.findings.severity}
            value={severity}
            onValueChange={(next) => next && setSeverity(next as Severity | 'all')}
          >
            <ToggleGroupItem value="all" className="px-3">
              {t.common.all}
            </ToggleGroupItem>
            {SEVERITIES.map((s) => (
              <ToggleGroupItem key={s} value={s} className="px-3">
                {t.severity[s]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <SelectField
            label={t.findings.status}
            value={state}
            options={[
              { value: 'confirmed', label: t.findings.state.confirmed },
              { value: 'dismissed', label: t.findings.state.dismissed },
              { value: 'all', label: t.common.allStatuses }
            ]}
            onChange={setState}
            className="w-36"
          />
          <span className="text-xs text-muted-foreground">{t.common.count(visible.length, all.length)}</span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8 pl-4" />
              <TableHead>{t.findings.severity}</TableHead>
              <TableHead className="w-full">{t.findings.finding}</TableHead>
              <TableHead className="hidden lg:table-cell">{t.findings.target}</TableHead>
              <TableHead>{t.findings.statusColumn}</TableHead>
              <TableHead className="hidden xl:table-cell">{t.findings.found}</TableHead>
              <TableHead className="pr-4 text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <EmptyRow colSpan={7} text={all.length === 0 ? t.findings.empty : t.findings.noMatch} />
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
  const { t } = useI18n()
  if (finding.state === 'dismissed') return <ToneBadge tone="muted">{t.findings.state.dismissed}</ToneBadge>
  if (finding.retest) {
    const outcome = finding.retest.outcome
    return <ToneBadge tone={RETEST_TONE[outcome]}>{t.findings.retestOutcome[outcome]}</ToneBadge>
  }
  return <ToneBadge tone="warning">{t.findings.openState}</ToneBadge>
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
  const { t, time } = useI18n()
  const dismissed = finding.state === 'dismissed'
  const toggleAction = dismissed ? t.findings.restore : t.findings.dismiss
  return (
    <Fragment>
      <LinkRow open={toggle} selected={open} label={t.findings.detailsLabel(finding.title)}>
        <TableCell className="pl-4">
          <ChevronRight className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-90')} />
        </TableCell>
        <TableCell>
          <SeverityBadge severity={finding.severity} />
        </TableCell>
        <TableCell className="max-w-0">
          <div className="truncate font-medium" title={finding.title}>
            {finding.title}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {finding.category && `${finding.category}, `}
            {finding.detail}
          </div>
        </TableCell>
        <TableCell className="hidden lg:table-cell">
          <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">{finding.target}</span>
        </TableCell>
        <TableCell>
          <FindingStatus finding={finding} />
        </TableCell>
        <TableCell className="hidden text-xs text-muted-foreground tabular-nums xl:table-cell">
          {time(finding.createdAt)}
        </TableCell>
        <RowActions>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || finding.retest?.outcome === 'running'}
            aria-label={t.findings.retestLabel(finding.title)}
            onClick={retest}
          >
            <RotateCcw />
            {t.findings.retest}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-label={t.findings.actionLabel(toggleAction, finding.title)}
            onClick={() => setState(dismissed ? 'confirmed' : 'dismissed')}
          >
            {toggleAction}
          </Button>
        </RowActions>
      </LinkRow>
      {open && (
        <TableRow className="hover:bg-transparent">
          <TableCell colSpan={7} className="bg-muted/30 px-4 py-3 text-xs whitespace-pre-wrap">
            <p className="mb-2">{finding.detail}</p>
            <pre className="max-h-64 overflow-auto rounded-md border bg-background p-2">{finding.evidence}</pre>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  )
}
