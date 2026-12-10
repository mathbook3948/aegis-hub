import { USAGE_RANGES, type UsageRange } from '@shared/api'
import { ArrowUpRight, Bug, ShieldAlert, Coins, Radar, Target } from 'lucide-react'
import { useCallback, useState } from 'react'
import {
  EmptyRow,
  ErrorText,
  LinkRow,
  PageHeader,
  Panel,
  GoalBadge,
  SeverityBadge,
  SelectField,
  StatCard
} from '@renderer/components/page'
import { UsageChart, UsageLegend } from '@renderer/components/usage-chart'
import { Button } from '@renderer/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { useI18n } from '@renderer/i18n'
import { usePolling, useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'

const USAGE_POLL_MS = 5000

const RECENT = 6

const loadMonth = () => server.call('llm.usage', { days: 30 })
const loadTargetSummary = () => server.call('target.summary')
const loadFindingSummary = () => server.call('finding.summary', {})
const loadRecentFindings = () => server.call('finding.page', { status: 'unresolved', limit: RECENT })

export function Dashboard({ navigate }: { navigate: Navigate }) {
  const { t, time, locale } = useI18n()
  const work = useQuery(loadTargetSummary, 'scan.updated')
  const findings = useQuery(loadFindingSummary, 'scan.updated')
  const recentFindings = useQuery(loadRecentFindings, 'scan.updated')
  const month = useQuery(loadMonth, 'scan.updated')
  const monthTokens = month.data
    ? month.data.totals.inputTokens + month.data.totals.cacheReadTokens + month.data.totals.outputTokens
    : 0

  const tested = (work.data?.recent ?? []).flatMap(({ scan, target }) =>
    scan?.startedAt ? [{ scan, target, startedAt: scan.startedAt }] : []
  )
  const unresolved = findings.data?.unresolved
  const openCount = unresolved ? Object.values(unresolved).reduce((a, b) => a + b, 0) : 0
  const fixed = findings.data?.reproduced ?? 0
  const severe = unresolved ? unresolved.critical + unresolved.high : 0
  const active = work.data?.active ?? 0
  const open = recentFindings.data?.items ?? []
  usePolling(month.reload, active > 0, USAGE_POLL_MS)

  const viewAll = (page: 'targets' | 'findings') => (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 text-xs text-muted-foreground"
      onClick={() => navigate(page === 'targets' ? { page, targetId: null } : { page, findingId: null })}
    >
      {t.common.viewAll}
      <ArrowUpRight />
    </Button>
  )

  return (
    <>
      <PageHeader title={t.nav.dashboard} description={t.dashboard.description} />
      <div className="mb-6 grid grid-cols-5 gap-3">
        <StatCard label={t.dashboard.targets} value={work.data?.targets ?? 0} icon={Target}>
          {t.dashboard.targetsHint}
        </StatCard>
        <StatCard label={t.dashboard.activeScans} value={active} icon={Radar} tone={active ? 'info' : undefined}>
          {t.dashboard.scansTotal(work.data?.tested ?? 0)}
        </StatCard>
        <StatCard label={t.dashboard.openFindings} value={openCount} icon={Bug} tone={severe ? 'danger' : undefined}>
          {t.dashboard.severeHint(severe)}
        </StatCard>
        <StatCard label={t.dashboard.fixed} value={fixed} icon={ShieldAlert} tone={fixed ? 'danger' : undefined}>
          {t.dashboard.fixedHint}
        </StatCard>
        <StatCard label={t.dashboard.tokens} value={monthTokens.toLocaleString(locale)} icon={Coins}>
          {t.dashboard.callsHint((month.data?.totals.calls ?? 0).toLocaleString(locale))}
        </StatCard>
      </div>
      <UsagePanel live={active > 0} />
      <div className="grid grid-cols-2 gap-4">
        <Panel title={t.dashboard.recentScans} actions={viewAll('targets')}>
          <Table>
            <TableBody>
              {tested.length === 0 ? (
                <EmptyRow colSpan={3} text={t.dashboard.noScans} />
              ) : (
                tested.map(({ scan, target, startedAt }) => (
                  <LinkRow
                    key={target.id}
                    open={() => navigate({ page: 'targets', targetId: target.id })}
                    label={t.targets.openLabel(target.value)}
                  >
                    <TableCell className="w-full max-w-0 truncate pl-4 font-medium" title={target.value}>
                      {target.value}
                    </TableCell>
                    <TableCell>
                      <GoalBadge scan={scan} />
                    </TableCell>
                    <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                      {time(startedAt)}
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
                open.map((f) => (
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
