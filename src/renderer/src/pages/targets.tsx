import { type ReactNode, useCallback, useState } from 'react'
import { ArrowLeft, Download, Pause, Play, Plus, Search, Square, Trash2, Wifi } from 'lucide-react'
import type { ScanSummary, Target, TargetKind } from '@shared/api'
import { message } from '@shared/i18n/messages'
import { AgentsTable, useAgents } from '@renderer/components/agent-activity'
import { NodeSheet } from '@renderer/components/node-sheet'
import {
  EmptyRow,
  ErrorText,
  FindingStatus,
  FormRow,
  FormSection,
  GoalBadge,
  NotStartedBadge,
  IconAction,
  isActive,
  LinkRow,
  PageHeader,
  Panel,
  RowActions,
  SelectField,
  SeverityBadge,
  SeverityCounts,
  type Tone,
  ToneBadge
} from '@renderer/components/page'
import { ScanGraph } from '@renderer/components/scan-graph'
import { ChecksTable, ReportView, ScanFindings, Timeline, ToolCalls } from '@renderer/components/scan-tabs'
import { downloadReport, NodeTable, RunsTable, WorkStats } from '@renderer/components/target-work'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renderer/components/ui/tabs'
import { Textarea } from '@renderer/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { useI18n } from '@renderer/i18n'
import { isOpen, loadTargets, loadWork } from '@renderer/lib/data'
import { usePolling, useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'
import { forgetTargetTest, type TestState, testTarget, useTargetTest } from '@renderer/lib/target-tests'

const PLACEHOLDER: Record<TargetKind, string> = {
  url: 'https://app.example.com',
  host: 'app.example.com'
}

const KINDS: TargetKind[] = ['url', 'host']

export function Targets({
  targetId,
  nodeId,
  navigate
}: {
  targetId: number | null
  nodeId: number | null
  navigate: Navigate
}) {
  return targetId === null ? (
    <TargetList navigate={navigate} />
  ) : (
    <TargetView targetId={targetId} nodeId={nodeId} navigate={navigate} />
  )
}

function useTargetActions(onRemoved: () => Promise<void> | void) {
  const [error, setError] = useState<unknown>(null)
  const run = async (work: () => Promise<unknown>) => {
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(e)
    }
  }
  return {
    error,
    remove: (id: number) =>
      run(async () => {
        await server.call('target.remove', { id })
        forgetTargetTest(id)
        await onRemoved()
      }),
    run
  }
}

function TargetList({ navigate }: { navigate: Navigate }) {
  const { t, locale } = useI18n()
  const work = useQuery(loadWork, 'scan.updated')
  const [query, setQuery] = useState('')
  const actions = useTargetActions(work.reload)
  const all = work.data ?? []
  const running = all.some((row) => row.scan !== null && isActive(row.scan.status))
  usePolling(work.reload, running, POLL_MS)
  const needle = query.trim().toLowerCase()
  const visible = needle ? all.filter(({ target }) => target.value.toLowerCase().includes(needle)) : all

  return (
    <>
      <PageHeader
        title={t.nav.targets}
        description={t.targets.description}
        actions={<AddTarget onAdded={work.reload} />}
      />
      <ErrorText error={actions.error ?? work.error} />
      <Panel>
        <div className="flex items-center gap-3 border-b p-3">
          <div className="relative w-72">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label={t.targets.search}
              className="pl-8"
              placeholder={t.targets.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-full pl-4">{t.targets.target}</TableHead>
              <TableHead>{t.targets.statusColumn}</TableHead>
              <TableHead className="hidden lg:table-cell">{t.targets.findingsColumn}</TableHead>
              <TableHead className="hidden 2xl:table-cell">{t.targets.limits}</TableHead>
              <TableHead>{t.targets.lastTest}</TableHead>
              <TableHead className="pr-4 text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <EmptyRow colSpan={6} text={all.length === 0 ? t.targets.empty : t.targets.noMatch} />
            ) : (
              visible.map(({ target, scan }) => (
                <TargetRow
                  key={target.id}
                  target={target}
                  scan={scan}
                  open={() => navigate({ page: 'targets', targetId: target.id })}
                  start={() =>
                    actions.run(async () => {
                      await server.call('scan.start', { targetId: target.id, locale })
                      navigate({ page: 'targets', targetId: target.id })
                    })
                  }
                  remove={() => actions.remove(target.id)}
                />
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </>
  )
}

function TargetRow({
  target,
  scan,
  open,
  start,
  remove
}: {
  target: Target
  scan: ScanSummary | null
  open: () => void
  start: () => void
  remove: () => void
}) {
  const { t } = useI18n()
  const test = useTargetTest(target.id)
  return (
    <LinkRow open={open} label={t.targets.openLabel(target.value)}>
      <TableCell className="max-w-0 truncate pl-4 font-medium" title={target.value}>
        {target.value}
      </TableCell>
      <TableCell>{scan ? <GoalBadge scan={scan} /> : <NotStartedBadge />}</TableCell>
      <TableCell className="hidden lg:table-cell">
        {scan ? <SeverityCounts findings={scan.stats.findings} /> : <span className="text-muted-foreground">-</span>}
      </TableCell>
      <TableCell className="hidden text-xs text-muted-foreground tabular-nums 2xl:table-cell">
        {t.targets.limitValue(target.ratePerMin, target.maxRequestsPerScan)}
      </TableCell>
      <TableCell>
        <TestBadge state={test} />
      </TableCell>
      <RowActions>
        <IconAction
          icon={Wifi}
          tip={t.targets.test}
          label={t.targets.testLabel(target.value)}
          onClick={() => void testTarget(target.id)}
        />
        <IconAction
          icon={Play}
          variant="default"
          tip={t.targets.scan}
          label={t.targets.scanLabel(target.value)}
          disabled={scan !== null && isActive(scan.status)}
          onClick={start}
        />
        <IconAction
          icon={Trash2}
          variant="ghost"
          destructive
          tip={t.targets.remove}
          label={t.targets.removeLabel(target.value)}
          onClick={remove}
        />
      </RowActions>
    </LinkRow>
  )
}

function statusTone(status: number): Tone {
  if (status >= 500) return 'danger'
  if (status >= 400) return 'warning'
  if (status >= 300) return 'info'
  return 'success'
}

function TestBadge({ state }: { state: TestState | undefined }) {
  const { t } = useI18n()
  if (state === undefined) return <span className="text-xs text-muted-foreground">{t.targets.notTested}</span>
  if (state.kind === 'testing') return <ToneBadge tone="info">{t.targets.testing}</ToneBadge>
  if (state.kind === 'error') return <ToneBadge tone="danger">{t.targets.testFailed}</ToneBadge>
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <ToneBadge tone={statusTone(state.result.status)}>HTTP {state.result.status}</ToneBadge>
      <span className="text-xs text-muted-foreground tabular-nums">{t.targets.ms(state.result.durationMs)}</span>
    </span>
  )
}

function TestDetail({ state }: { state: TestState | undefined }) {
  const { t, sayError } = useI18n()
  if (state === undefined || state.kind === 'testing') return <TestBadge state={state} />
  if (state.kind === 'error') return <p className="text-sm text-destructive">{sayError(state.error)}</p>
  const { result } = state
  return (
    <div className="grid gap-1 text-sm">
      <TestBadge state={state} />
      <span className="break-all text-muted-foreground">{result.url}</span>
      {result.redirects.length > 0 && (
        <span className="text-xs text-muted-foreground">{t.targets.redirects(result.redirects.length)}</span>
      )}
      {result.blockedRedirect && (
        <span className="text-xs text-warning">{t.targets.blockedRedirect(result.blockedRedirect)}</span>
      )}
    </div>
  )
}

function TargetView({ targetId, nodeId, navigate }: { targetId: number; nodeId: number | null; navigate: Navigate }) {
  const { t, time, say, locale } = useI18n()
  const targets = useQuery(loadTargets)
  const loadSummary = useCallback(() => server.call('scan.ofTarget', { targetId }), [targetId])
  const summary = useQuery(loadSummary, 'scan.updated')
  const scanId = summary.data?.id ?? null
  const loadDetail = useCallback(
    () => (scanId === null ? Promise.resolve(null) : server.call('scan.get', { scanId })),
    [scanId]
  )
  const detail = useQuery(loadDetail, 'scan.updated')
  const loadFindings = useCallback(() => server.call('finding.list', { targetId }), [targetId])
  const findings = useQuery(loadFindings, 'scan.updated')
  const test = useTargetTest(targetId)
  const back = () => navigate({ page: 'targets', targetId: null })
  const actions = useTargetActions(back)
  const [error, setError] = useState<unknown>(null)
  const [selected, setSelected] = useState<number | null>(nodeId)
  const [view, setView] = useState<'graph' | 'list'>('graph')
  const [tab, setTab] = useState<TargetTab>('graph')
  const target = targets.data?.find((item) => item.id === targetId)
  const open = (findings.data ?? []).filter(isOpen)
  const missing = targets.data !== null && target === undefined
  const scan = summary.data
  const active = scan !== null && scan !== undefined && isActive(scan.status)
  usePolling(summary.reload, active, POLL_MS)
  usePolling(detail.reload, active, POLL_MS)
  const agents = useAgents(scanId ?? 0, active && scanId !== null)
  const busyAgents = agents.filter((a) => a.phase !== 'idle').length
  const work = detail.data
  const call = (run: () => Promise<unknown>) => {
    setError(null)
    run()
      .then(() => summary.reload())
      .catch(setError)
  }
  const notStarted = <p className="p-6 text-center text-muted-foreground text-sm">{t.scans.notStarted}</p>

  return (
    <>
      <Button variant="ghost" size="sm" className="mb-2 -ml-2" onClick={back}>
        <ArrowLeft />
        {t.targets.allTargets}
      </Button>
      <PageHeader
        title={target?.value ?? (missing ? say(message('target.not_found', { id: targetId })) : t.scans.loading)}
        description={t.targets.description}
        actions={
          target && (
            <>
              <Button variant="outline" onClick={() => void testTarget(target.id)}>
                <Wifi />
                {t.targets.test}
              </Button>
              {scan &&
                scanId !== null &&
                scan.status === 'running' &&
                (scan.pausedAt === null ? (
                  <Button variant="outline" onClick={() => call(() => server.call('scan.pause', { scanId }))}>
                    <Pause />
                    {t.scans.pause}
                  </Button>
                ) : (
                  <Button variant="outline" onClick={() => call(() => server.call('scan.resume', { scanId }))}>
                    <Play />
                    {t.scans.resume}
                  </Button>
                ))}
              {active && scanId !== null ? (
                <Button variant="outline" onClick={() => call(() => server.call('scan.cancel', { scanId }))}>
                  <Square />
                  {t.scans.cancelScan}
                </Button>
              ) : (
                <Button onClick={() => call(() => server.call('scan.start', { targetId, locale }))}>
                  <Play />
                  {scanId === null ? t.targets.scan : t.targets.continue}
                </Button>
              )}
              {scanId !== null && (
                <Button variant="outline" onClick={() => downloadReport(scanId, locale).catch(setError)}>
                  <Download />
                  {t.scans.report}
                </Button>
              )}
              <IconAction
                icon={Trash2}
                variant="ghost"
                destructive
                tip={t.targets.remove}
                label={t.targets.removeLabel(target.value)}
                onClick={() => actions.remove(target.id)}
              />
            </>
          )
        }
      />
      <ErrorText error={error ?? actions.error ?? targets.error ?? summary.error ?? detail.error ?? findings.error} />
      {target && (
        <>
          <WorkStats summary={scan ?? null} detail={work ?? null} />
          <Tabs value={tab} onValueChange={(value) => setTab(value as TargetTab)} aria-label={t.scans.sections}>
            <TabsList>
              <TabsTrigger value="graph">{t.scans.graph}</TabsTrigger>
              <TabsTrigger value="overview">{t.targets.overview}</TabsTrigger>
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
              <TabsTrigger value="assets">{t.targets.assetsTab}</TabsTrigger>
              <TabsTrigger value="settings">{t.targets.settingsTab}</TabsTrigger>
            </TabsList>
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
                {!work || work.nodes.length === 0 ? (
                  notStarted
                ) : view === 'graph' ? (
                  <ScanGraph detail={work} selectedId={selected} onSelect={setSelected} />
                ) : (
                  <NodeTable detail={work} onSelect={setSelected} />
                )}
              </Panel>
            </TabsContent>
            <TabsContent value="overview" className="mt-2">
              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <Panel title={t.targets.overview}>
                  <dl className="grid gap-4 p-4 text-sm">
                    <Field label={t.targets.kind}>
                      <Badge variant="outline">{t.targetKind[target.kind]}</Badge>
                    </Field>
                    <Field label={t.targets.host}>
                      <span className="font-mono">{target.host}</span>
                    </Field>
                    <Field label={t.targets.limits}>
                      {t.targets.limitValue(target.ratePerMin, target.maxRequestsPerScan)}
                    </Field>
                    <Field label={t.targets.writeMethods}>
                      {target.allowWriteMethods ? t.targets.writeAllowed : t.targets.readOnly}
                    </Field>
                    <Field label={t.targets.excludedPaths}>
                      {target.excludedPaths.length === 0 ? (
                        <span className="text-muted-foreground">{t.targets.noExcluded}</span>
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          {target.excludedPaths.map((path) => (
                            <Badge key={path} variant="outline" className="font-mono">
                              {path}
                            </Badge>
                          ))}
                        </span>
                      )}
                    </Field>
                    <Field label={t.targets.note}>
                      {target.note ? (
                        <span className="whitespace-pre-wrap">{target.note}</span>
                      ) : (
                        <span className="text-muted-foreground">{t.targets.noNote}</span>
                      )}
                    </Field>
                    <Field label={t.targets.ownerConfirmed}>{time(target.ownerConfirmedAt)}</Field>
                    <Field label={t.targets.added}>{time(target.createdAt)}</Field>
                    <Field label={t.targets.lastTest}>
                      <TestDetail state={test} />
                    </Field>
                  </dl>
                </Panel>
                <div className="grid content-start gap-4">
                  {work && (
                    <Panel title={t.scans.checks}>
                      <ChecksTable detail={work} onSelect={setSelected} />
                    </Panel>
                  )}
                  <Panel title={t.targets.openFindings}>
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
                              <TableCell className="max-w-0 w-full truncate font-medium" title={f.title}>
                                {f.title}
                              </TableCell>
                              <TableCell>
                                <FindingStatus finding={f} />
                              </TableCell>
                              <TableCell className="pr-4 text-xs text-muted-foreground tabular-nums">
                                {time(f.createdAt)}
                              </TableCell>
                            </LinkRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </Panel>
                  <Panel title={t.targets.runs}>
                    <RunsTable scanId={scanId} />
                  </Panel>
                </div>
              </div>
            </TabsContent>
            <TabsContent value="agents" className="mt-2">
              <Panel title={t.scans.tabAgents}>
                {work ? <AgentsTable agents={agents} detail={work} onSelect={setSelected} /> : notStarted}
              </Panel>
            </TabsContent>
            <TabsContent value="timeline" className="mt-2">
              <Panel title={t.scans.tabTimeline}>
                {work ? <Timeline detail={work} active={active} onSelect={setSelected} /> : notStarted}
              </Panel>
            </TabsContent>
            <TabsContent value="calls" className="mt-2">
              <Panel title={t.scans.attempts}>
                {work ? <ToolCalls detail={work} active={active} onSelect={setSelected} /> : notStarted}
              </Panel>
            </TabsContent>
            <TabsContent value="findings" className="mt-2">
              <Panel title={t.scans.tabFindings}>
                {work ? <ScanFindings detail={work} onSelect={setSelected} /> : notStarted}
              </Panel>
            </TabsContent>
            <TabsContent value="report" className="mt-2">
              <Panel title={t.scans.tabReport}>
                {scanId !== null ? <ReportView scanId={scanId} locale={locale} /> : notStarted}
              </Panel>
            </TabsContent>
            <TabsContent value="assets" className="mt-2">
              <TargetAssetsView targetId={target.id} />
            </TabsContent>
            <TabsContent value="settings" className="mt-2">
              <TargetSettingsForm key={target.id} target={target} onSaved={targets.reload} />
            </TabsContent>
          </Tabs>
          {work && (
            <NodeSheet
              detail={work}
              active={active}
              nodeId={selected}
              onSelect={setSelected}
              onClose={() => setSelected(null)}
              onChanged={() => void detail.reload()}
            />
          )}
        </>
      )}
    </>
  )
}

type TargetTab = 'graph' | 'overview' | 'agents' | 'timeline' | 'calls' | 'findings' | 'report' | 'assets' | 'settings'

const POLL_MS = 2000

function TargetAssetsView({ targetId }: { targetId: number }) {
  const { t, time } = useI18n()
  const load = useCallback(() => server.call('target.assets', { id: targetId }), [targetId])
  const assets = useQuery(load, 'scan.updated')
  const data = assets.data ?? { ports: [], urls: [], tls: [] }

  return (
    <div className="grid gap-4">
      <ErrorText error={assets.error} />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={t.targets.ports}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">{t.targets.port}</TableHead>
                <TableHead className="w-full">{t.targets.banner}</TableHead>
                <TableHead className="pr-4">{t.targets.lastSeen}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.ports.length === 0 ? (
                <EmptyRow colSpan={3} text={t.targets.noPorts} />
              ) : (
                data.ports.map((asset) => (
                  <TableRow key={asset.id}>
                    <TableCell className="pl-4 font-mono">{asset.detail.port}</TableCell>
                    <TableCell className="max-w-0 truncate font-mono text-xs" title={asset.detail.banner}>
                      {asset.detail.banner || <span className="text-muted-foreground">-</span>}
                    </TableCell>
                    <TableCell className="pr-4 text-xs text-muted-foreground tabular-nums">
                      {time(asset.lastSeenAt)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
        <Panel title={t.targets.tls}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">{t.targets.port}</TableHead>
                <TableHead>{t.targets.protocol}</TableHead>
                <TableHead className="w-full">{t.targets.certificate}</TableHead>
                <TableHead className="pr-4">{t.targets.expires}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.tls.length === 0 ? (
                <EmptyRow colSpan={4} text={t.targets.noTls} />
              ) : (
                data.tls.map(({ id, detail }) => (
                  <TableRow key={id}>
                    <TableCell className="pl-4 font-mono">{detail.port}</TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {detail.protocol ?? detail.versions.join(', ')}
                    </TableCell>
                    <TableCell className="max-w-0">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-xs" title={detail.subject ?? undefined}>
                          {detail.subject ?? '-'}
                        </span>
                        {detail.selfSigned && <ToneBadge tone="warning">{t.targets.selfSigned}</ToneBadge>}
                        {detail.authorized === false && !detail.selfSigned && (
                          <ToneBadge tone="danger">{t.targets.untrusted}</ToneBadge>
                        )}
                        {detail.authorized === true && <ToneBadge tone="success">{t.targets.trusted}</ToneBadge>}
                      </span>
                    </TableCell>
                    <TableCell className="pr-4 text-xs whitespace-nowrap tabular-nums">
                      {detail.daysLeft === null ? (
                        '-'
                      ) : (
                        <ToneBadge tone={detail.daysLeft < 0 ? 'danger' : detail.daysLeft < 30 ? 'warning' : 'muted'}>
                          {t.targets.daysLeft(detail.daysLeft)}
                        </ToneBadge>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
      </div>
      <Panel title={t.targets.urls}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">{t.targets.method}</TableHead>
              <TableHead className="w-full">{t.targets.url}</TableHead>
              <TableHead>{t.targets.httpStatus}</TableHead>
              <TableHead>{t.targets.seenBy}</TableHead>
              <TableHead className="pr-4">{t.targets.lastSeen}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.urls.length === 0 ? (
              <EmptyRow colSpan={5} text={t.targets.noUrls} />
            ) : (
              data.urls.map(({ id, lastSeenAt, detail }) => (
                <TableRow key={id}>
                  <TableCell className="pl-4">
                    <Badge variant="outline" className="font-mono">
                      {detail.method}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-0 truncate font-mono text-xs" title={detail.url}>
                    {detail.url}
                  </TableCell>
                  <TableCell>
                    {detail.status === null ? (
                      '-'
                    ) : (
                      <ToneBadge tone={statusTone(detail.status)}>{detail.status}</ToneBadge>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{detail.tool}</TableCell>
                  <TableCell className="pr-4 text-xs text-muted-foreground tabular-nums">{time(lastSeenAt)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </div>
  )
}

interface SettingsDraft {
  ratePerMin: string
  maxRequestsPerScan: string
  allowWriteMethods: boolean
  excludedPaths: string
  note: string
}

const toDraft = (target: Target): SettingsDraft => ({
  ratePerMin: String(target.ratePerMin),
  maxRequestsPerScan: String(target.maxRequestsPerScan),
  allowWriteMethods: target.allowWriteMethods,
  excludedPaths: target.excludedPaths.join('\n'),
  note: target.note
})

function TargetSettingsForm({ target, onSaved }: { target: Target; onSaved: () => Promise<void> }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(() => toDraft(target))
  const [error, setError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const set = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
    setSaved(false)
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(target))

  const save = async () => {
    setError(null)
    setSaving(true)
    try {
      const updated = await server.call('target.update', {
        id: target.id,
        ratePerMin: Number(draft.ratePerMin),
        maxRequestsPerScan: Number(draft.maxRequestsPerScan),
        allowWriteMethods: draft.allowWriteMethods,
        excludedPaths: draft.excludedPaths.split('\n'),
        note: draft.note
      })
      setDraft(toDraft(updated))
      setSaved(true)
      await onSaved()
    } catch (e) {
      setError(e)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="grid max-w-4xl gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <FormSection title={t.targets.limitsSection}>
        <FormRow id="target-rate" label={t.targets.ratePerMin} hint={t.targets.ratePerMinHint}>
          <Input
            id="target-rate"
            inputMode="numeric"
            className="w-32"
            value={draft.ratePerMin}
            onChange={(e) => set('ratePerMin', e.target.value)}
          />
        </FormRow>
        <FormRow id="target-max" label={t.targets.maxRequests} hint={t.targets.maxRequestsHint}>
          <Input
            id="target-max"
            inputMode="numeric"
            className="w-32"
            value={draft.maxRequestsPerScan}
            onChange={(e) => set('maxRequestsPerScan', e.target.value)}
          />
        </FormRow>
        <FormRow id="target-write" label={t.targets.allowWrite} hint={t.targets.allowWriteHint}>
          <Checkbox
            id="target-write"
            checked={draft.allowWriteMethods}
            onCheckedChange={(value) => set('allowWriteMethods', value === true)}
          />
        </FormRow>
      </FormSection>
      <FormSection
        title={t.targets.scopeSection}
        footer={
          <>
            <Button type="submit" disabled={!dirty || saving}>
              {t.common.save}
            </Button>
            <Button type="button" variant="ghost" disabled={!dirty || saving} onClick={() => setDraft(toDraft(target))}>
              {t.targets.reset}
            </Button>
            {saved && !dirty && <span className="text-xs text-success">{t.targets.saved}</span>}
            <ErrorText error={error} />
          </>
        }
      >
        <FormRow id="target-excluded" label={t.targets.excludedPaths} hint={t.targets.excludedHint}>
          <Textarea
            id="target-excluded"
            rows={5}
            className="font-mono text-xs"
            placeholder={'/logout\n/admin/delete'}
            value={draft.excludedPaths}
            onChange={(e) => set('excludedPaths', e.target.value)}
          />
        </FormRow>
        <FormRow id="target-note" label={t.targets.note} hint={t.targets.noteHint}>
          <Textarea id="target-note" rows={4} value={draft.note} onChange={(e) => set('note', e.target.value)} />
        </FormRow>
      </FormSection>
    </form>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_minmax(0,1fr)] items-start gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}

function AddTarget({ onAdded }: { onAdded: () => Promise<void> }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<TargetKind>('url')
  const [value, setValue] = useState('')
  const [owned, setOwned] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const reset = (next: boolean) => {
    setOpen(next)
    if (next) return
    setValue('')
    setOwned(false)
    setError(null)
  }

  const add = async () => {
    setError(null)
    try {
      await server.call('target.create', { kind, value, ownerConfirmed: owned })
      reset(false)
      await onAdded()
    } catch (e) {
      setError(e)
    }
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button>
          <Plus />
          {t.targets.addTarget}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.targets.addTarget}</DialogTitle>
          <DialogDescription>{t.targets.addDescription}</DialogDescription>
        </DialogHeader>
        <form
          id="add-target"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (owned && value.trim()) void add()
          }}
        >
          <div className="flex gap-2">
            <SelectField
              label={t.targets.targetKind}
              value={kind}
              options={KINDS.map((k) => ({ value: k, label: t.targetKind[k] }))}
              onChange={setKind}
              className="w-28"
            />
            <Input
              aria-label={t.targets.target}
              className="flex-1"
              placeholder={PLACEHOLDER[kind]}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="owner-confirmed" checked={owned} onCheckedChange={(v) => setOwned(v === true)} />
            <Label htmlFor="owner-confirmed" className="font-normal text-muted-foreground">
              {t.targets.owner}
            </Label>
          </div>
          <ErrorText error={error} />
        </form>
        <DialogFooter>
          <Button type="submit" form="add-target" disabled={!owned || !value.trim()}>
            {t.targets.add}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
