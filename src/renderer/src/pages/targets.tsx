import { type ReactNode, useCallback, useState } from 'react'
import { ArrowLeft, Download, Pause, Play, Plus, Search, Square, Trash2, Wifi } from 'lucide-react'
import type {
  AnyAsset,
  AssetKind,
  Finding,
  PageParams,
  ScanSummary,
  Target,
  TargetKind,
  TargetRow as TargetRowData,
  TlsAsset
} from '@shared/api'
import { message } from '@shared/i18n/messages'
import { AgentsTable, useAgents } from '@renderer/components/agent-activity'
import { NodeSheet } from '@renderer/components/node-sheet'
import {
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
import { TableCell, TableHead, TableRow } from '@renderer/components/ui/table'
import { type RowMeasure, VirtualTable } from '@renderer/components/virtual-list'
import { useI18n } from '@renderer/i18n'
import { isNotFound } from '@renderer/lib/data'
import { useCursorList, usePolling, useQuery } from '@renderer/lib/hooks'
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
  const [query, setQuery] = useState('')
  const needle = query.trim()
  const load = useCallback((params: PageParams) => server.call('target.page', { ...params, query: needle }), [needle])
  const rows = useCursorList<TargetRowData>(load, 'scan.updated')
  const actions = useTargetActions(rows.reload)
  const running = rows.items.some((row) => row.scan !== null && isActive(row.scan.status))
  usePolling(rows.reload, running, POLL_MS)

  return (
    <>
      <PageHeader
        title={t.nav.targets}
        description={t.targets.description}
        actions={<AddTarget onAdded={rows.reload} />}
      />
      <ErrorText error={actions.error} />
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
        <VirtualTable
          list={rows}
          colSpan={6}
          empty={needle ? t.targets.noMatch : t.targets.empty}
          getKey={(row) => row.target.id}
          maxHeight="calc(100svh - 17rem)"
          fixed
          head={
            <TableRow>
              <TableHead className="pl-4">{t.targets.target}</TableHead>
              <TableHead className="w-28">{t.targets.statusColumn}</TableHead>
              <TableHead className="hidden w-48 lg:table-cell">{t.targets.findingsColumn}</TableHead>
              <TableHead className="hidden w-36 2xl:table-cell">{t.targets.limits}</TableHead>
              <TableHead className="w-36">{t.targets.lastTest}</TableHead>
              <TableHead className="w-32 pr-4 text-right">{t.common.actions}</TableHead>
            </TableRow>
          }
          renderRow={({ target, scan }, measure) => (
            <TargetRow
              key={target.id}
              measure={measure}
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
          )}
        />
      </Panel>
    </>
  )
}

function TargetRow({
  target,
  scan,
  measure,
  open,
  start,
  remove
}: {
  measure: RowMeasure
  target: Target
  scan: ScanSummary | null
  open: () => void
  start: () => void
  remove: () => void
}) {
  const { t } = useI18n()
  const test = useTargetTest(target.id)
  return (
    <LinkRow measure={measure} open={open} label={t.targets.openLabel(target.value)}>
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
  const loadTarget = useCallback(() => server.call('target.get', { id: targetId }), [targetId])
  const targets = useQuery(loadTarget)
  const loadSummary = useCallback(() => server.call('scan.ofTarget', { targetId }), [targetId])
  const summary = useQuery(loadSummary, 'scan.updated')
  const scanId = summary.data?.id ?? null
  const loadDetail = useCallback(
    () => (scanId === null ? Promise.resolve(null) : server.call('scan.get', { scanId })),
    [scanId]
  )
  const detail = useQuery(loadDetail, 'scan.updated')
  const loadOpen = useCallback(
    (params: PageParams) => server.call('finding.page', { ...params, targetId, status: 'unresolved' }),
    [targetId]
  )
  const open = useCursorList<Finding>(loadOpen, 'scan.updated')
  const test = useTargetTest(targetId)
  const back = () => navigate({ page: 'targets', targetId: null })
  const actions = useTargetActions(back)
  const [error, setError] = useState<unknown>(null)
  const [selected, setSelected] = useState<number | null>(nodeId)
  const [view, setView] = useState<'graph' | 'list'>('graph')
  const [tab, setTab] = useState<TargetTab>('graph')
  const target = targets.data ?? undefined
  const missing = isNotFound(targets.error)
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
      <ErrorText
        error={
          error ?? actions.error ?? (missing ? null : targets.error) ?? summary.error ?? detail.error ?? open.error
        }
      />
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
                    <VirtualTable
                      list={open}
                      colSpan={4}
                      empty={t.dashboard.noFindings}
                      getKey={(f) => f.id}
                      maxHeight="20rem"
                      head={
                        <TableRow>
                          <TableHead className="pl-4">{t.scans.severity}</TableHead>
                          <TableHead className="w-full">{t.findings.finding}</TableHead>
                          <TableHead>{t.findings.statusColumn}</TableHead>
                          <TableHead className="pr-4">{t.findings.found}</TableHead>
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
                      )}
                    />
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
                {work ? <ScanFindings targetId={work.scan.targetId} onSelect={setSelected} /> : notStarted}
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

function useAssets(targetId: number, kind: AssetKind) {
  const load = useCallback(
    (params: PageParams) => server.call('target.assets', { ...params, id: targetId, kind }),
    [targetId, kind]
  )
  return useCursorList<AnyAsset>(load, 'scan.updated')
}

function TargetAssetsView({ targetId }: { targetId: number }) {
  const { t, time } = useI18n()
  const ports = useAssets(targetId, 'port')
  const tls = useAssets(targetId, 'tls')
  const urls = useAssets(targetId, 'url')

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={t.targets.ports}>
          <VirtualTable
            list={ports}
            colSpan={3}
            empty={t.targets.noPorts}
            getKey={(asset) => asset.id}
            maxHeight="20rem"
            head={
              <TableRow>
                <TableHead className="pl-4">{t.targets.port}</TableHead>
                <TableHead className="w-full">{t.targets.banner}</TableHead>
                <TableHead className="pr-4">{t.targets.lastSeen}</TableHead>
              </TableRow>
            }
            renderRow={(asset, measure) =>
              asset.kind === 'port' && (
                <TableRow key={asset.id} {...measure}>
                  <TableCell className="pl-4 font-mono">{asset.detail.port}</TableCell>
                  <TableCell className="max-w-0 truncate font-mono text-xs" title={asset.detail.banner}>
                    {asset.detail.banner || <span className="text-muted-foreground">-</span>}
                  </TableCell>
                  <TableCell className="pr-4 text-xs text-muted-foreground tabular-nums">
                    {time(asset.lastSeenAt)}
                  </TableCell>
                </TableRow>
              )
            }
          />
        </Panel>
        <Panel title={t.targets.tls}>
          <VirtualTable
            list={tls}
            colSpan={4}
            empty={t.targets.noTls}
            getKey={(asset) => asset.id}
            maxHeight="20rem"
            head={
              <TableRow>
                <TableHead className="pl-4">{t.targets.port}</TableHead>
                <TableHead>{t.targets.protocol}</TableHead>
                <TableHead className="w-full">{t.targets.certificate}</TableHead>
                <TableHead className="pr-4">{t.targets.expires}</TableHead>
              </TableRow>
            }
            renderRow={(asset, measure) =>
              asset.kind === 'tls' && (
                <TableRow key={asset.id} {...measure}>
                  <TableCell className="pl-4 font-mono">{asset.detail.port}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">
                    {asset.detail.protocol ?? asset.detail.versions.join(', ')}
                  </TableCell>
                  <TableCell className="max-w-0">
                    <TlsSubject detail={asset.detail} />
                  </TableCell>
                  <TableCell className="pr-4 text-xs whitespace-nowrap tabular-nums">
                    {asset.detail.daysLeft === null ? (
                      '-'
                    ) : (
                      <ToneBadge
                        tone={asset.detail.daysLeft < 0 ? 'danger' : asset.detail.daysLeft < 30 ? 'warning' : 'muted'}
                      >
                        {t.targets.daysLeft(asset.detail.daysLeft)}
                      </ToneBadge>
                    )}
                  </TableCell>
                </TableRow>
              )
            }
          />
        </Panel>
      </div>
      <Panel title={t.targets.urls}>
        <VirtualTable
          list={urls}
          colSpan={5}
          empty={t.targets.noUrls}
          getKey={(asset) => asset.id}
          maxHeight="28rem"
          head={
            <TableRow>
              <TableHead className="pl-4">{t.targets.method}</TableHead>
              <TableHead className="w-full">{t.targets.url}</TableHead>
              <TableHead>{t.targets.httpStatus}</TableHead>
              <TableHead>{t.targets.seenBy}</TableHead>
              <TableHead className="pr-4">{t.targets.lastSeen}</TableHead>
            </TableRow>
          }
          renderRow={(asset, measure) =>
            asset.kind === 'url' && (
              <TableRow key={asset.id} {...measure}>
                <TableCell className="pl-4">
                  <Badge variant="outline" className="font-mono">
                    {asset.detail.method}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-0 truncate font-mono text-xs" title={asset.detail.url}>
                  {asset.detail.url}
                </TableCell>
                <TableCell>
                  {asset.detail.status === null ? (
                    '-'
                  ) : (
                    <ToneBadge tone={statusTone(asset.detail.status)}>{asset.detail.status}</ToneBadge>
                  )}
                </TableCell>
                <TableCell className="font-mono text-xs">{asset.detail.tool}</TableCell>
                <TableCell className="pr-4 text-xs text-muted-foreground tabular-nums">
                  {time(asset.lastSeenAt)}
                </TableCell>
              </TableRow>
            )
          }
        />
      </Panel>
    </div>
  )
}

function TlsSubject({ detail }: { detail: TlsAsset }) {
  const { t } = useI18n()
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate text-xs" title={detail.subject ?? undefined}>
        {detail.subject ?? '-'}
      </span>
      {detail.selfSigned && <ToneBadge tone="warning">{t.targets.selfSigned}</ToneBadge>}
      {detail.authorized === false && !detail.selfSigned && <ToneBadge tone="danger">{t.targets.untrusted}</ToneBadge>}
      {detail.authorized === true && <ToneBadge tone="success">{t.targets.trusted}</ToneBadge>}
    </span>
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
