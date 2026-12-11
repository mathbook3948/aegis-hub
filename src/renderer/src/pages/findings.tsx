import { type ReactNode, useCallback, useState } from 'react'
import { AlertTriangle, ArrowLeft, Bug, Download, Info, RotateCcw, Search, ShieldAlert } from 'lucide-react'
import { FINDING_STATUSES, type Finding, type FindingFilter, type PageParams, type Severity } from '@shared/api'
import { message } from '@shared/i18n/messages'
import { Markdown } from '@renderer/components/markdown'
import {
  ErrorText,
  FindingStatus as FindingStatusBadge,
  FormRow,
  FormSection,
  LinkRow,
  PageHeader,
  Panel,
  SaveButton,
  IconAction,
  RowActions,
  SelectField,
  SEVERITIES,
  SeverityBadge,
  StatCard,
  ToneBadge,
  VERIFY_TONE
} from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { TableCell, TableHead, TableRow } from '@renderer/components/ui/table'
import { VirtualTable } from '@renderer/components/virtual-list'
import { Textarea } from '@renderer/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { useI18n } from '@renderer/i18n'
import { loadTargets } from '@renderer/lib/data'
import { useCursorList, useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { downloadFindings } from '@renderer/lib/export'
import { server } from '@renderer/lib/server'

const loadSummary = () => server.call('finding.summary', {})

export function Findings({ findingId, navigate }: { findingId: number | null; navigate: Navigate }) {
  return findingId === null ? (
    <FindingList navigate={navigate} />
  ) : (
    <FindingView findingId={findingId} navigate={navigate} />
  )
}

function FindingList({ navigate }: { navigate: Navigate }) {
  const { t, time, locale } = useI18n()
  const targets = useQuery(loadTargets)
  const summary = useQuery(loadSummary, 'scan.updated')
  const [query, setQuery] = useState('')
  const [severity, setSeverity] = useState<Severity | 'all'>('all')
  const [status, setStatus] = useState<FindingFilter>('unresolved')
  const [targetId, setTargetId] = useState('all')
  const needle = query.trim()
  const scope = targetId === 'all' ? undefined : Number(targetId)
  const load = useCallback(
    (params: PageParams) =>
      server.call('finding.page', { ...params, query: needle, severity, status, targetId: scope }),
    [needle, severity, status, scope]
  )
  const findings = useCursorList<Finding>(load, 'scan.updated')
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState<unknown>(null)

  const retest = async (id: number) => {
    setError(null)
    setBusy(id)
    try {
      await server.call('finding.verify', { findingId: id, locale })
      await findings.reload()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(null)
    }
  }

  const unresolved = summary.data?.unresolved
  const bySeverity = (s: Severity) => unresolved?.[s] ?? 0
  const openCount = unresolved ? Object.values(unresolved).reduce((a, b) => a + b, 0) : 0

  return (
    <>
      <PageHeader
        title={t.nav.findings}
        actions={
          <Button variant="outline" onClick={() => downloadFindings(scope, locale).catch(setError)}>
            <Download />
            {t.findings.exportCsv}
          </Button>
        }
      />
      <div className="mb-6 grid grid-cols-5 gap-3">
        <StatCard label={t.findings.open} value={openCount} icon={Bug} />
        <StatCard label={t.severity.critical} value={bySeverity('critical')} icon={ShieldAlert} tone="danger" />
        <StatCard label={t.severity.high} value={bySeverity('high')} icon={AlertTriangle} tone="danger" />
        <StatCard label={t.severity.medium} value={bySeverity('medium')} icon={AlertTriangle} tone="warning" />
        <StatCard label={t.severity.low} value={bySeverity('low')} icon={Info} tone="info" />
      </div>
      <ErrorText className="mb-4" error={error ?? summary.error ?? targets.error} />
      <Panel fill>
        <div className="flex flex-wrap items-center gap-3 border-b p-3">
          <div className="relative w-64">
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
            value={status}
            options={[
              { value: 'unresolved' as const, label: t.findings.unresolved },
              ...FINDING_STATUSES.map((value) => ({ value, label: t.findings.statusValue[value] })),
              { value: 'all' as const, label: t.common.allStatuses }
            ]}
            onChange={setStatus}
            className="w-36"
          />
          <SelectField
            label={t.findings.targetFilter}
            value={targetId}
            options={[
              { value: 'all', label: t.findings.allTargets },
              ...(targets.data ?? []).map((target) => ({ value: String(target.id), label: target.value }))
            ]}
            onChange={setTargetId}
            className="w-56"
          />
        </div>
        <VirtualTable
          list={findings}
          colSpan={6}
          empty={summary.data?.total === 0 ? t.findings.empty : t.findings.noMatch}
          getKey={(f) => f.id}
          estimate={57}
          head={
            <TableRow>
              <TableHead className="w-28 pl-4">{t.findings.severity}</TableHead>
              <TableHead>{t.findings.finding}</TableHead>
              <TableHead className="hidden w-44 lg:table-cell">{t.findings.target}</TableHead>
              <TableHead className="w-36">{t.findings.statusColumn}</TableHead>
              <TableHead className="hidden w-36 xl:table-cell">{t.findings.found}</TableHead>
              <TableHead className="w-20 pr-4 text-right">{t.common.actions}</TableHead>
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
              <TableCell className="max-w-0">
                <div className="truncate font-medium" title={f.title}>
                  {f.title}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {f.category && `${f.category}, `}
                  {f.detail}
                </div>
              </TableCell>
              <TableCell className="hidden max-w-0 lg:table-cell" title={f.target}>
                <span className="block w-fit max-w-full truncate rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">
                  {f.target}
                </span>
              </TableCell>
              <TableCell>
                <FindingStatusBadge finding={f} />
              </TableCell>
              <TableCell className="hidden text-xs text-muted-foreground tabular-nums xl:table-cell">
                {time(f.createdAt)}
              </TableCell>
              <RowActions>
                <IconAction
                  icon={RotateCcw}
                  tip={t.findings.retest}
                  label={t.findings.retestLabel(f.title)}
                  disabled={busy === f.id || f.verification?.state === 'checking'}
                  onClick={() => void retest(f.id)}
                />
              </RowActions>
            </LinkRow>
          )}
        />
      </Panel>
    </>
  )
}

function FindingView({ findingId, navigate }: { findingId: number; navigate: Navigate }) {
  const { t, time, say, locale } = useI18n()
  const load = useCallback(() => server.call('finding.get', { findingId }), [findingId])
  const finding = useQuery(load, 'scan.updated')
  const [error, setError] = useState<unknown>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const f = finding.data
  const back = () => navigate({ page: 'findings', findingId: null })

  const retest = async () => {
    setError(null)
    try {
      await server.call('finding.verify', { findingId, locale })
      await finding.reload()
    } catch (e) {
      setError(e)
    }
  }

  return (
    <>
      <Button variant="ghost" size="sm" className="mb-2 -ml-2 self-start" onClick={back}>
        <ArrowLeft />
        {t.findings.allFindings}
      </Button>
      <PageHeader
        title={f?.title ?? (finding.error ? say(message('finding.not_found', { id: findingId })) : t.scans.loading)}
        description={f ? `${f.target}, ${time(f.createdAt)}` : ''}
        actions={
          f && (
            <>
              {f.verification && (
                <Button
                  variant="outline"
                  onClick={() =>
                    f.verification && navigate({ page: 'targets', targetId: f.targetId, nodeId: f.verification.nodeId })
                  }
                >
                  {t.findings.openCheck}
                </Button>
              )}
              <Button
                onClick={() => void retest()}
                disabled={f.verification?.state === 'checking'}
                aria-label={t.findings.retestLabel(f.title)}
              >
                <RotateCcw />
                {t.findings.retest}
              </Button>
            </>
          )
        }
      />
      <ErrorText className="mb-4" error={error ?? (f ? null : finding.error)} />
      {f && (
        <div className="grid gap-4 xl:min-h-[32rem] xl:flex-1 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-rows-[auto_minmax(0,1fr)]">
          <Panel title={t.findings.description2}>
            {f.detail ? (
              <Markdown text={f.detail} className="p-4 text-sm [scrollbar-width:thin] xl:max-h-44 xl:overflow-y-auto" />
            ) : (
              <p className="p-4 text-sm">-</p>
            )}
          </Panel>
          <Panel title={t.findings.info}>
            <dl className="grid gap-3 p-4 text-sm">
              <Field label={t.findings.target}>
                <button
                  type="button"
                  className="font-mono text-xs underline-offset-2 hover:underline"
                  onClick={() => navigate({ page: 'targets', targetId: f.targetId })}
                >
                  {f.target}
                </button>
              </Field>
              <Field label={t.findings.category}>{f.category || '-'}</Field>
              <Field label={t.findings.found}>{time(f.createdAt)}</Field>
              <Field label={t.findings.updated}>{time(f.updatedAt)}</Field>
              {f.verification && (
                <Field label={t.findings.lastRetest}>
                  <ToneBadge tone={VERIFY_TONE[f.verification.state]}>
                    {t.findings.verifyState[f.verification.state]}
                  </ToneBadge>
                </Field>
              )}
            </dl>
          </Panel>
          <div className="flex min-h-0 flex-col gap-4 [scrollbar-width:thin] *:shrink-0 xl:overflow-y-auto xl:*:last:grow">
            <Panel title={t.findings.evidence}>
              <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-xs">
                {f.evidence || '-'}
              </pre>
            </Panel>
            {f.verification?.steps && (
              <Panel title={t.findings.steps}>
                <Markdown text={f.verification.steps} className="p-4 text-sm" />
              </Panel>
            )}
            {f.verification?.evidence && (
              <Panel title={t.findings.verifyEvidence}>
                <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-xs">
                  {f.verification.evidence}
                </pre>
              </Panel>
            )}
          </div>
          <TriageForm
            key={`${f.id}-${f.updatedAt}`}
            finding={f}
            saved={savedAt !== null && savedAt === f.updatedAt}
            onSaved={async (updated) => {
              setSavedAt(updated.updatedAt)
              await finding.reload()
            }}
          />
        </div>
      )}
    </>
  )
}

function TriageForm({
  finding,
  saved,
  onSaved
}: {
  finding: Finding
  saved: boolean
  onSaved: (updated: Finding) => Promise<void>
}) {
  const { t, time } = useI18n()
  const [status, setStatus] = useState(finding.status)
  const [severity, setSeverity] = useState(finding.severity)
  const [note, setNote] = useState(finding.note)
  const [error, setError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)
  const dirty = status !== finding.status || severity !== finding.severity || note.trim() !== finding.note

  const save = async () => {
    setError(null)
    setSaving(true)
    try {
      await onSaved(await server.call('finding.update', { findingId: finding.id, status, severity, note }))
    } catch (e) {
      setError(e)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <FormSection
        className="min-h-0 flex-1"
        title={t.findings.triage}
        footer={
          <div className="flex w-full flex-col gap-3">
            <ErrorText error={error} />
            <SaveButton className="self-end" dirty={dirty} saving={saving} saved={saved} />
          </div>
        }
      >
        <div className="grid grid-cols-2">
          <FormRow
            id="finding-status"
            stacked
            className="py-4"
            label={t.findings.statusField}
            hint={
              finding.statusRetest
                ? t.findings.statusByRetest(finding.status === 'fixed', time(finding.statusRetest.at))
                : t.findings.statusHint
            }
          >
            <SelectField
              id="finding-status"
              label={t.findings.statusField}
              value={status}
              options={FINDING_STATUSES.map((value) => ({ value, label: t.findings.statusValue[value] }))}
              onChange={setStatus}
            />
          </FormRow>
          <FormRow
            stacked
            className="py-4"
            id="finding-severity"
            label={t.findings.severityField}
            hint={t.findings.severityHint(t.severity[finding.originalSeverity])}
          >
            <SelectField
              id="finding-severity"
              label={t.findings.severityField}
              value={severity}
              options={SEVERITIES.map((value) => ({ value, label: t.severity[value] }))}
              onChange={setSeverity}
            />
          </FormRow>
        </div>
        <FormRow id="finding-note" stacked className="py-4" label={t.findings.noteField} hint={t.findings.noteHint}>
          <Textarea
            id="finding-note"
            rows={3}
            className="max-h-40 resize-none"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormRow>
      </FormSection>
    </form>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-start gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}
