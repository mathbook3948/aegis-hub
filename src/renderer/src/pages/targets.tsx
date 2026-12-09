import { type ReactNode, useCallback, useState } from 'react'
import { ArrowLeft, Play, Plus, Search, Trash2, Wifi } from 'lucide-react'
import type { Target, TargetKind } from '@shared/api'
import { message } from '@shared/i18n/messages'
import {
  EmptyRow,
  ErrorText,
  FormRow,
  FormSection,
  LinkRow,
  PageHeader,
  Panel,
  RowActions,
  ScanProgress,
  ScanStatusBadge,
  SelectField,
  SeverityBadge,
  SeverityCounts,
  type Tone,
  ToneBadge
} from '@renderer/components/page'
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { useI18n } from '@renderer/i18n'
import { isOpen, loadTargets } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'
import { forgetTargetTest, type TestState, testTarget, useTargetTest } from '@renderer/lib/target-tests'

const PLACEHOLDER: Record<TargetKind, string> = {
  url: 'https://app.example.com',
  host: 'app.example.com'
}

const KINDS: TargetKind[] = ['url', 'host']

export function Targets({ targetId, navigate }: { targetId: number | null; navigate: Navigate }) {
  return targetId === null ? <TargetList navigate={navigate} /> : <TargetView targetId={targetId} navigate={navigate} />
}

function useTargetActions(navigate: Navigate, onRemoved: () => Promise<void> | void) {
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
    scan: (id: number) =>
      run(async () => {
        const started = await server.call('scan.start', { targetId: id })
        navigate({ page: 'scans', scanId: started.id })
      })
  }
}

function TargetList({ navigate }: { navigate: Navigate }) {
  const { t } = useI18n()
  const targets = useQuery(loadTargets)
  const [query, setQuery] = useState('')
  const actions = useTargetActions(navigate, targets.reload)

  const all = targets.data ?? []
  const needle = query.trim().toLowerCase()
  const visible = needle ? all.filter((target) => target.value.toLowerCase().includes(needle)) : all

  return (
    <>
      <PageHeader
        title={t.nav.targets}
        description={t.targets.description}
        actions={<AddTarget onAdded={targets.reload} />}
      />
      <ErrorText error={actions.error ?? targets.error} />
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
          <span className="text-xs text-muted-foreground">{t.common.count(visible.length, all.length)}</span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-full pl-4">{t.targets.target}</TableHead>
              <TableHead>{t.targets.kind}</TableHead>
              <TableHead className="hidden xl:table-cell">{t.targets.limits}</TableHead>
              <TableHead className="hidden lg:table-cell">{t.targets.added}</TableHead>
              <TableHead>{t.targets.lastTest}</TableHead>
              <TableHead className="pr-4 text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <EmptyRow colSpan={6} text={all.length === 0 ? t.targets.empty : t.targets.noMatch} />
            ) : (
              visible.map((target) => (
                <TargetRow
                  key={target.id}
                  target={target}
                  open={() => navigate({ page: 'targets', targetId: target.id })}
                  scan={() => actions.scan(target.id)}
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
  open,
  scan,
  remove
}: {
  target: Target
  open: () => void
  scan: () => void
  remove: () => void
}) {
  const { t, time } = useI18n()
  const test = useTargetTest(target.id)
  return (
    <LinkRow open={open} label={t.targets.openLabel(target.value)}>
      <TableCell className="max-w-0 truncate pl-4 font-medium" title={target.value}>
        {target.value}
      </TableCell>
      <TableCell>
        <Badge variant="outline">{t.targetKind[target.kind]}</Badge>
      </TableCell>
      <TableCell className="hidden text-xs text-muted-foreground tabular-nums xl:table-cell">
        {t.targets.limitValue(target.ratePerMin, target.maxRequestsPerScan)}
      </TableCell>
      <TableCell className="hidden text-xs text-muted-foreground tabular-nums lg:table-cell">
        {time(target.createdAt)}
      </TableCell>
      <TableCell>
        <TestBadge state={test} />
      </TableCell>
      <RowActions>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void testTarget(target.id)}
          aria-label={t.targets.testLabel(target.value)}
        >
          <Wifi />
          {t.targets.test}
        </Button>
        <Button size="sm" onClick={scan} aria-label={t.targets.scanLabel(target.value)}>
          <Play />
          {t.targets.scan}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-destructive"
          onClick={remove}
          aria-label={t.targets.removeLabel(target.value)}
        >
          <Trash2 />
        </Button>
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

function TargetView({ targetId, navigate }: { targetId: number; navigate: Navigate }) {
  const { t, time, say } = useI18n()
  const targets = useQuery(loadTargets)
  const loadScans = useCallback(() => server.call('scan.list', { targetId }), [targetId])
  const loadFindings = useCallback(() => server.call('finding.list', { targetId }), [targetId])
  const scans = useQuery(loadScans, 'scan.updated')
  const findings = useQuery(loadFindings, 'scan.updated')
  const test = useTargetTest(targetId)
  const back = () => navigate({ page: 'targets', targetId: null })
  const actions = useTargetActions(navigate, back)
  const target = targets.data?.find((item) => item.id === targetId)
  const open = (findings.data ?? []).filter(isOpen)
  const missing = targets.data !== null && target === undefined
  const [tab, setTab] = useState<TargetTab>('overview')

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
              <Button onClick={() => actions.scan(target.id)}>
                <Play />
                {t.targets.scan}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-destructive"
                onClick={() => actions.remove(target.id)}
                aria-label={t.targets.removeLabel(target.value)}
              >
                <Trash2 />
              </Button>
            </>
          )
        }
      />
      <ErrorText error={actions.error ?? targets.error ?? scans.error ?? findings.error} />
      {target && (
        <Tabs value={tab} onValueChange={(value) => setTab(value as TargetTab)} aria-label={t.targets.tabs}>
          <TabsList>
            <TabsTrigger value="overview">{t.targets.overview}</TabsTrigger>
            <TabsTrigger value="assets">{t.targets.assetsTab}</TabsTrigger>
            <TabsTrigger value="settings">{t.targets.settingsTab}</TabsTrigger>
          </TabsList>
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
                <Panel title={t.targets.scans}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">{t.scans.id}</TableHead>
                        <TableHead className="w-full">{t.scans.statusColumn}</TableHead>
                        <TableHead>{t.scans.progress}</TableHead>
                        <TableHead>{t.scans.findings}</TableHead>
                        <TableHead className="pr-4">{t.scans.created}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(scans.data ?? []).length === 0 ? (
                        <EmptyRow colSpan={5} text={t.targets.noScans} />
                      ) : (
                        (scans.data ?? []).map((scan) => (
                          <LinkRow
                            key={scan.id}
                            open={() => navigate({ page: 'scans', scanId: scan.id })}
                            label={t.scans.openLabel(scan.id)}
                          >
                            <TableCell className="pl-4 font-mono text-xs">#{scan.id}</TableCell>
                            <TableCell>
                              <ScanStatusBadge status={scan.status} />
                              {scan.retestOf !== null && (
                                <span className="ml-2 text-xs text-muted-foreground">
                                  {t.scans.retestOf(scan.retestOf)}
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              <ScanProgress stats={scan.stats} />
                            </TableCell>
                            <TableCell>
                              <SeverityCounts findings={scan.stats.findings} />
                            </TableCell>
                            <TableCell className="pr-4 text-xs text-muted-foreground tabular-nums">
                              {time(scan.createdAt)}
                            </TableCell>
                          </LinkRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </Panel>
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
                            <TableCell className="pr-4 text-xs text-muted-foreground tabular-nums">
                              {time(f.createdAt)}
                            </TableCell>
                          </LinkRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </Panel>
              </div>
            </div>
          </TabsContent>
          <TabsContent value="assets" className="mt-2">
            <TargetAssetsView targetId={target.id} navigate={navigate} />
          </TabsContent>
          <TabsContent value="settings" className="mt-2">
            <TargetSettingsForm key={target.id} target={target} onSaved={targets.reload} />
          </TabsContent>
        </Tabs>
      )}
    </>
  )
}

type TargetTab = 'overview' | 'assets' | 'settings'

function TargetAssetsView({ targetId, navigate }: { targetId: number; navigate: Navigate }) {
  const { t, time } = useI18n()
  const load = useCallback(() => server.call('target.assets', { id: targetId }), [targetId])
  const assets = useQuery(load, 'scan.updated')
  const data = assets.data ?? { ports: [], urls: [], tls: [] }
  const scanLink = (scanId: number | null) =>
    scanId === null ? (
      <span className="text-muted-foreground">-</span>
    ) : (
      <button
        type="button"
        className="font-mono text-xs underline-offset-2 hover:underline"
        onClick={() => navigate({ page: 'scans', scanId })}
      >
        #{scanId}
      </button>
    )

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
                <TableHead>{t.targets.scanColumn}</TableHead>
                <TableHead className="pr-4">{t.targets.lastSeen}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.ports.length === 0 ? (
                <EmptyRow colSpan={4} text={t.targets.noPorts} />
              ) : (
                data.ports.map((asset) => (
                  <TableRow key={asset.id}>
                    <TableCell className="pl-4 font-mono">{asset.detail.port}</TableCell>
                    <TableCell className="max-w-0 truncate font-mono text-xs" title={asset.detail.banner}>
                      {asset.detail.banner || <span className="text-muted-foreground">-</span>}
                    </TableCell>
                    <TableCell>{scanLink(asset.scanId)}</TableCell>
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
              <TableHead>{t.targets.scanColumn}</TableHead>
              <TableHead className="pr-4">{t.targets.lastSeen}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.urls.length === 0 ? (
              <EmptyRow colSpan={6} text={t.targets.noUrls} />
            ) : (
              data.urls.map(({ id, scanId, lastSeenAt, detail }) => (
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
                  <TableCell>{scanLink(scanId)}</TableCell>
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
