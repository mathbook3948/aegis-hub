import { type Finding, type PageParams, type TargetActivity, USAGE_RANGES, type UsageRange } from '@shared/api'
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
  SeverityCounts,
  SelectField,
  StatCard
} from '@renderer/components/page'
import { UsageChart, UsageLegend } from '@renderer/components/usage-chart'
import { VirtualTable } from '@renderer/components/virtual-list'
import { Button } from '@renderer/components/ui/button'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { useI18n } from '@renderer/i18n'
import { useCursorList, usePolling, useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'

const USAGE_POLL_MS = 5000
const ACTIVITY_POLL_MS = 2000

const loadMonth = () => server.call('llm.usage', { days: 30 })
const loadTargetSummary = () => server.call('target.summary')
const loadFindingSummary = () => server.call('finding.summary', {})
const loadActivity = (params: PageParams) => server.call('target.activity', params)
const loadOpenFindings = (params: PageParams) => server.call('finding.page', { ...params, status: 'unresolved' })

export function Dashboard({ navigate }: { navigate: Navigate }) {
  const { t, time, locale } = useI18n()
  const work = useQuery(loadTargetSummary, 'scan.updated')
  const findings = useQuery(loadFindingSummary, 'scan.updated')
  const activity = useCursorList<TargetActivity>(loadActivity, 'scan.updated')
  const openFindings = useCursorList<Finding>(loadOpenFindings, 'scan.updated')
  const month = useQuery(loadMonth, 'scan.updated')
  const monthTokens = month.data
    ? month.data.totals.inputTokens + month.data.totals.cacheReadTokens + month.data.totals.outputTokens
    : 0

  const unresolved = findings.data?.unresolved
  const openCount = unresolved ? Object.values(unresolved).reduce((a, b) => a + b, 0) : 0
  const fixed = findings.data?.reproduced ?? 0
  const severe = unresolved ? unresolved.critical + unresolved.high : 0
  const active = work.data?.active ?? 0
  usePolling(month.reload, active > 0, USAGE_POLL_MS)
  usePolling(activity.reload, active > 0, ACTIVITY_POLL_MS)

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
      <PageHeader title={t.nav.dashboard} />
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
      <div className="grid min-h-40 flex-1 grid-cols-5 gap-4">
        <div className="col-span-3 flex min-h-0 min-w-0">
          <Panel fill title={t.dashboard.targetStatus} actions={viewAll('targets')}>
            <VirtualTable
              list={activity}
              colSpan={5}
              empty={t.dashboard.noScans}
              getKey={(row) => row.target.id}
              head={
                <TableRow>
                  <TableHead className="pl-4">{t.targets.target}</TableHead>
                  <TableHead className="w-24">{t.targets.statusColumn}</TableHead>
                  <TableHead className="hidden w-20 text-right xl:table-cell">{t.scans.checks}</TableHead>
                  <TableHead className="w-44">{t.targets.findingsColumn}</TableHead>
                  <TableHead className="w-36 pr-4 text-right">{t.dashboard.lastActivity}</TableHead>
                </TableRow>
              }
              renderRow={({ target, scan, lastActivityAt }, measure) => {
                const { checks } = scan.stats
                return (
                  <LinkRow
                    key={target.id}
                    measure={measure}
                    open={() => navigate({ page: 'targets', targetId: target.id })}
                    label={t.targets.openLabel(target.value)}
                  >
                    <TableCell className="max-w-0 truncate pl-4 font-medium" title={target.value}>
                      {target.value}
                    </TableCell>
                    <TableCell>
                      <GoalBadge scan={scan} />
                    </TableCell>
                    <TableCell
                      className="hidden text-right text-xs text-muted-foreground tabular-nums xl:table-cell"
                      title={t.scans.checksSummary(checks.running, checks.open, checks.done + checks.blocked)}
                    >
                      {checks.done + checks.blocked}/{checks.open + checks.running + checks.done + checks.blocked}
                    </TableCell>
                    <TableCell className="overflow-hidden">
                      <SeverityCounts findings={scan.stats.findings} />
                    </TableCell>
                    <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                      {time(lastActivityAt)}
                    </TableCell>
                  </LinkRow>
                )
              }}
            />
          </Panel>
        </div>
        <div className="col-span-2 flex min-h-0 min-w-0">
          <Panel fill title={t.dashboard.recentFindings} actions={viewAll('findings')}>
            <VirtualTable
              list={openFindings}
              colSpan={3}
              empty={t.dashboard.noFindings}
              getKey={(f) => f.id}
              head={
                <TableRow>
                  <TableHead className="w-24 pl-4">{t.findings.severity}</TableHead>
                  <TableHead>{t.findings.finding}</TableHead>
                  <TableHead className="w-36 pr-4 text-right">{t.findings.found}</TableHead>
                </TableRow>
              }
              renderRow={(f, measure) => (
                <LinkRow
                  key={f.id}
                  measure={measure}
                  open={() => navigate({ page: 'findings', findingId: f.id })}
                  label={t.findings.detailsLabel(f.title)}
                >
                  <TableCell className="pl-4">
                    <SeverityBadge severity={f.severity} />
                  </TableCell>
                  <TableCell className="max-w-0 truncate font-medium" title={f.title}>
                    {f.title}
                  </TableCell>
                  <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                    {time(f.createdAt)}
                  </TableCell>
                </LinkRow>
              )}
            />
          </Panel>
        </div>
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
    <div className="mb-6 flex max-h-76 min-h-48 flex-1">
      <Panel
        fill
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
        <div className="grid min-h-0 flex-1 grid-cols-5">
          <div className="col-span-3 flex min-h-0 flex-col gap-2 border-r px-4 pt-3 pb-2">
            <UsageLegend />
            {report && <UsageChart days={report.days} />}
          </div>
          <div className="relative col-span-2">
            <div className="absolute inset-0 overflow-y-auto">
              <table data-slot="table" className="w-full table-fixed caption-bottom text-sm">
                <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)] [&_tr]:border-b-0">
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
                    report.models.map((m) => (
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
              </table>
            </div>
          </div>
        </div>
      </Panel>
    </div>
  )
}
