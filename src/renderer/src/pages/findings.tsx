import { type ReactNode, useCallback, useState } from 'react'
import { AlertTriangle, ArrowLeft, Bug, Download, Info, RotateCcw, Search, ShieldAlert } from 'lucide-react'
import { type ExportFormat, FINDING_STATUSES, type Finding, type FindingStatus, type Severity } from '@shared/api'
import { message } from '@shared/i18n/messages'
import {
  EmptyRow,
  ErrorText,
  FindingStatus as FindingStatusBadge,
  FormRow,
  FormSection,
  LinkRow,
  PageHeader,
  Panel,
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { Textarea } from '@renderer/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { type Locale, useI18n } from '@renderer/i18n'
import { isOpen, loadFindings, loadTargets } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'

type StatusFilter = FindingStatus | 'unresolved' | 'all'

const FORMATS: { format: ExportFormat; label: string }[] = [
  { format: 'md', label: 'Markdown' },
  { format: 'csv', label: 'CSV' },
  { format: 'json', label: 'JSON' }
]

export function Findings({ findingId, navigate }: { findingId: number | null; navigate: Navigate }) {
  return findingId === null ? (
    <FindingList navigate={navigate} />
  ) : (
    <FindingView findingId={findingId} navigate={navigate} />
  )
}

async function download(format: ExportFormat, targetId: number | undefined, locale: Locale): Promise<void> {
  const file = await server.call('finding.export', { format, targetId, locale })
  const url = URL.createObjectURL(new Blob([file.content], { type: file.mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = file.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function FindingList({ navigate }: { navigate: Navigate }) {
  const { t, time, locale } = useI18n()
  const findings = useQuery(loadFindings, 'scan.updated')
  const targets = useQuery(loadTargets)
  const [query, setQuery] = useState('')
  const [severity, setSeverity] = useState<Severity | 'all'>('all')
  const [status, setStatus] = useState<StatusFilter>('unresolved')
  const [targetId, setTargetId] = useState('all')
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

  const all = findings.data ?? []
  const unresolved = all.filter(isOpen)
  const bySeverity = (s: Severity) => unresolved.filter((f) => f.severity === s).length
  const needle = query.trim().toLowerCase()
  const visible = all.filter(
    (f) =>
      (status === 'all' || (status === 'unresolved' ? isOpen(f) : f.status === status)) &&
      (severity === 'all' || f.severity === severity) &&
      (targetId === 'all' || String(f.targetId) === targetId) &&
      (!needle || `${f.title} ${f.detail} ${f.target} ${f.category} ${f.note}`.toLowerCase().includes(needle))
  )
  const scope = targetId === 'all' ? undefined : Number(targetId)

  return (
    <>
      <PageHeader
        title={t.nav.findings}
        description={t.findings.description}
        actions={FORMATS.map(({ format, label }) => (
          <Button
            key={format}
            variant="outline"
            onClick={() => download(format, scope, locale).catch(setError)}
            aria-label={t.findings.exportAs(label)}
          >
            <Download />
            {label}
          </Button>
        ))}
      />
      <div className="mb-6 grid grid-cols-5 gap-3">
        <StatCard label={t.findings.open} value={unresolved.length} icon={Bug} />
        <StatCard label={t.severity.critical} value={bySeverity('critical')} icon={ShieldAlert} tone="danger" />
        <StatCard label={t.severity.high} value={bySeverity('high')} icon={AlertTriangle} tone="danger" />
        <StatCard label={t.severity.medium} value={bySeverity('medium')} icon={AlertTriangle} tone="warning" />
        <StatCard label={t.severity.low} value={bySeverity('low')} icon={Info} tone="info" />
      </div>
      <ErrorText error={error ?? findings.error ?? targets.error} />
      <Panel>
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">{t.findings.severity}</TableHead>
              <TableHead className="w-full">{t.findings.finding}</TableHead>
              <TableHead className="hidden lg:table-cell">{t.findings.target}</TableHead>
              <TableHead>{t.findings.statusColumn}</TableHead>
              <TableHead className="hidden xl:table-cell">{t.findings.found}</TableHead>
              <TableHead className="pr-4 text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <EmptyRow colSpan={6} text={all.length === 0 ? t.findings.empty : t.findings.noMatch} />
            ) : (
              visible.map((f) => (
                <LinkRow
                  key={f.id}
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
                  <TableCell className="hidden lg:table-cell">
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">{f.target}</span>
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
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </>
  )
}

function FindingView({ findingId, navigate }: { findingId: number; navigate: Navigate }) {
  const { t, time, say, locale } = useI18n()
  const load = useCallback(() => server.call('finding.get', { findingId }), [findingId])
  const finding = useQuery(load, 'scan.updated')
  const [error, setError] = useState<unknown>(null)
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
      <Button variant="ghost" size="sm" className="mb-2 -ml-2" onClick={back}>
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
      <ErrorText error={error ?? (f ? null : finding.error)} />
      {f && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="grid content-start gap-4">
            <Panel title={t.findings.description2}>
              <p className="whitespace-pre-wrap break-words p-4 text-sm">{f.detail || '-'}</p>
            </Panel>
            <Panel title={t.findings.evidence}>
              <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-xs">
                {f.evidence || '-'}
              </pre>
            </Panel>
            {f.verification?.steps && (
              <Panel title={t.findings.steps}>
                <p className="whitespace-pre-wrap break-words p-4 text-sm">{f.verification.steps}</p>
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
          <div className="grid content-start gap-4">
            <Panel title={t.findings.info}>
              <dl className="grid gap-3 p-4 text-sm">
                <Field label={t.findings.severity}>
                  <SeverityBadge severity={f.severity} />
                </Field>
                <Field label={t.findings.statusColumn}>
                  <FindingStatusBadge finding={f} />
                </Field>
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
            <TriageForm key={`${f.id}-${f.updatedAt}`} finding={f} onSaved={finding.reload} />
          </div>
        </div>
      )}
    </>
  )
}

function TriageForm({ finding, onSaved }: { finding: Finding; onSaved: () => Promise<void> }) {
  const { t } = useI18n()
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
      await server.call('finding.update', { findingId: finding.id, status, severity, note })
      await onSaved()
    } catch (e) {
      setError(e)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <FormSection
        title={t.findings.triage}
        footer={
          <>
            <Button type="submit" disabled={!dirty || saving}>
              {t.common.save}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={!dirty || saving}
              onClick={() => {
                setStatus(finding.status)
                setSeverity(finding.severity)
                setNote(finding.note)
              }}
            >
              {t.findings.reset}
            </Button>
            <ErrorText error={error} />
          </>
        }
      >
        <FormRow id="finding-status" stacked label={t.findings.statusField} hint={t.findings.statusHint}>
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
        <FormRow id="finding-note" stacked label={t.findings.noteField} hint={t.findings.noteHint}>
          <Textarea id="finding-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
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
