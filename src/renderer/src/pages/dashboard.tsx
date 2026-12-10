import { USAGE_RANGES, type UsageRange } from '@shared/api'
import { ArrowUpRight, Bug, CheckCircle2, Coins, Radar, Target } from 'lucide-react'
import { useCallback, useState } from 'react'
import {
  EmptyRow,
  ErrorText,
  isActive,
  LinkRow,
  PageHeader,
  Panel,
  ScanStatusBadge,
  SeverityBadge,
  SelectField,
  StatCard
} from '@renderer/components/page'
import { UsageChart, UsageLegend } from '@renderer/components/usage-chart'
import { Button } from '@renderer/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { useI18n } from '@renderer/i18n'
import { isOpen, loadFindings, loadScans, loadTargets } from '@renderer/lib/data'
import { usePolling, useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'

const USAGE_POLL_MS = 5000

const loadMonth = () => server.call('llm.usage', { days: 30 })

export function Dashboard({ navigate }: { navigate: Navigate }) {
  const { t, time, locale } = useI18n()
  const targets = useQuery(loadTargets)
  const scans = useQuery(loadScans, 'scan.updated')
  const findings = useQuery(loadFindings, 'scan.updated')
  const month = useQuery(loadMonth, 'scan.updated')
  const monthTokens = month.data
    ? month.data.totals.inputTokens + month.data.totals.cacheReadTokens + month.data.totals.outputTokens
    : 0

  const scanRows = scans.data ?? []
  const confirmed = (findings.data ?? []).filter((f) => f.state === 'confirmed')
  const open = confirmed.filter(isOpen)
  const fixed = confirmed.filter((f) => f.status === 'fixed' || f.retest?.outcome === 'fixed').length
  const severe = open.filter((f) => f.severity === 'critical' || f.severity === 'high').length
  const active = scanRows.filter((r) => isActive(r.scan.status)).length
  usePolling(month.reload, active > 0, USAGE_POLL_MS)

  const viewAll = (page: 'scans' | 'findings') => (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 text-xs text-muted-foreground"
      onClick={() => navigate(page === 'scans' ? { page, scanId: null } : { page, findingId: null })}
    >
      {t.common.viewAll}
      <ArrowUpRight />
    </Button>
  )

  return (
    <>
      <PageHeader title={t.nav.dashboard} description={t.dashboard.description} />
      <div className="mb-6 grid grid-cols-5 gap-3">
        <StatCard label={t.dashboard.targets} value={targets.data?.length ?? 0} icon={Target}>
          {t.dashboard.targetsHint}
        </StatCard>
        <StatCard label={t.dashboard.activeScans} value={active} icon={Radar} tone={active ? 'info' : undefined}>
          {t.dashboard.scansTotal(scanRows.length)}
        </StatCard>
        <StatCard label={t.dashboard.openFindings} value={open.length} icon={Bug} tone={severe ? 'danger' : undefined}>
          {t.dashboard.severeHint(severe)}
        </StatCard>
        <StatCard label={t.dashboard.fixed} value={fixed} icon={CheckCircle2} tone={fixed ? 'success' : undefined}>
          {t.dashboard.fixedHint}
        </StatCard>
        <StatCard label={t.dashboard.tokens} value={monthTokens.toLocaleString(locale)} icon={Coins}>
          {t.dashboard.callsHint((month.data?.totals.calls ?? 0).toLocaleString(locale))}
        </StatCard>
      </div>
      <UsagePanel live={active > 0} />
      <div className="grid grid-cols-2 gap-4">
        <Panel title={t.dashboard.recentScans} actions={viewAll('scans')}>
          <Table>
            <TableBody>
              {scanRows.length === 0 ? (
                <EmptyRow colSpan={4} text={t.dashboard.noScans} />
              ) : (
                scanRows.slice(0, 6).map(({ scan, target }) => (
                  <LinkRow
                    key={scan.id}
                    open={() => navigate({ page: 'scans', scanId: scan.id })}
                    label={t.scans.openLabel(scan.id)}
                  >
                    <TableCell className="pl-4 font-mono text-xs text-muted-foreground">#{scan.id}</TableCell>
                    <TableCell className="w-full max-w-0 truncate font-medium" title={target.value}>
                      {target.value}
                    </TableCell>
                    <TableCell>
                      <ScanStatusBadge status={scan.status} />
                    </TableCell>
                    <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                      {time(scan.createdAt)}
                    </TableCell>
                  </LinkRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
        <Panel title={t.dashboard.recentFindings} actions={viewAll('findings')}>
          <Table>
            <TableBody>
              {open.length === 0 ? (
                <EmptyRow colSpan={3} text={t.dashboard.noFindings} />
              ) : (
                open.slice(0, 6).map((f) => (
                  <LinkRow
                    key={f.id}
                    open={() => navigate({ page: 'findings', findingId: f.id })}
                    label={t.findings.detailsLabel(f.title)}
                  >
                    <TableCell className="pl-4">
                      <SeverityBadge severity={f.severity} />
                    </TableCell>
                    <TableCell className="w-full max-w-0 truncate font-medium" title={f.title}>
                      {f.title}
                    </TableCell>
                    <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                      {time(f.createdAt)}
                    </TableCell>
                  </LinkRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </>
  )
}

function UsagePanel({ live }: { live: boolean }) {
  const { t, locale } = useI18n()
  const [days, setDays] = useState<UsageRange>(30)
  const [model, setModel] = useState('all')
  const load = useCallback(() => server.call('llm.usage', model === 'all' ? { days } : { days, model }), [days, model])
  const usage = useQuery(load, 'scan.updated')
  usePolling(usage.reload, live, USAGE_POLL_MS)
  const report = usage.data
  const number = (n: number) => n.toLocaleString(locale)
  const compact = (n: number) =>
    new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  const names = report?.modelNames ?? []

  return (
    <div className="mb-6">
      <Panel
        title={t.dashboard.usage}
        actions={
          <div className="flex items-center gap-2">
            <SelectField
              label={t.dashboard.modelFilter}
              value={model}
              options={[
                { value: 'all', label: t.dashboard.allModels },
                ...(model === 'all' || names.includes(model) ? names : [model, ...names]).map((m) => ({
                  value: m,
                  label: m
                }))
              ]}
              onChange={setModel}
              className="h-7 w-48 text-xs"
            />
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              aria-label={t.dashboard.period}
              value={String(days)}
              onValueChange={(next) => next && setDays(Number(next) as UsageRange)}
            >
              {USAGE_RANGES.map((n) => (
                <ToggleGroupItem key={n} value={String(n)} className="px-2.5 text-xs">
                  {t.dashboard.days(n)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        }
      >
        <div className="grid grid-cols-5">
          <div className="col-span-3 border-r px-4 pt-3 pb-2">
            <UsageLegend />
            <div className="mt-2">{report && <UsageChart days={report.days} />}</div>
          </div>
          <div className="col-span-2">
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[40%] pl-4">{t.dashboard.model}</TableHead>
                  <TableHead className="text-right">{t.dashboard.input}</TableHead>
                  <TableHead className="text-right">{t.dashboard.cacheRead}</TableHead>
                  <TableHead className="pr-4 text-right">{t.dashboard.output}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {usage.error ? (
                  <TableRow>
                    <TableCell colSpan={4} className="px-4 py-6">
                      <ErrorText error={usage.error} />
                    </TableCell>
                  </TableRow>
                ) : !report || report.models.length === 0 ? (
                  <EmptyRow colSpan={4} text={t.dashboard.noUsage} />
                ) : (
                  report.models.slice(0, 6).map((m) => (
                    <TableRow key={JSON.stringify([m.connection, m.model])}>
                      <TableCell className="pl-4">
                        <div className="truncate font-medium" title={m.model}>
                          {m.model}
                        </div>
                        <div className="truncate text-xs text-muted-foreground" title={m.connection}>
                          {t.dashboard.modelCalls(m.connection || '-', number(m.calls))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums" title={number(m.inputTokens)}>
                        {compact(m.inputTokens)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums" title={number(m.cacheReadTokens)}>
                        {compact(m.cacheReadTokens)}
                      </TableCell>
                      <TableCell className="pr-4 text-right tabular-nums" title={number(m.outputTokens)}>
                        {compact(m.outputTokens)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </Panel>
    </div>
  )
}
