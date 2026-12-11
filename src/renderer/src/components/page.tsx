import { type ReactNode, useCallback, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Check, CircleAlert, type LucideIcon } from 'lucide-react'
import type {
  AppMessage,
  Finding,
  NodeKind,
  Scan,
  ScanNode,
  ScanStats,
  ScanStatus,
  Severity,
  VerifyState
} from '@shared/api'
import { isAppMessage } from '@shared/i18n/messages'
import { useI18n } from '@renderer/i18n'
import { usePolling } from '@renderer/lib/hooks'
import { cn } from '@renderer/lib/utils'
import { Alert, AlertDescription } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { TableCell, TableHead, TableRow } from './ui/table'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import type { RowMeasure } from './virtual-list'

export function PageHeader({
  title,
  description,
  badge,
  actions
}: {
  title: string
  description?: string
  badge?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="truncate text-2xl font-semibold tracking-tight" title={title}>
            {title}
          </h2>
          {badge && <div className="shrink-0">{badge}</div>}
        </div>
        {description && (
          <p className="mt-1 truncate text-sm text-muted-foreground" title={description}>
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

export function StatCard({
  label,
  value,
  icon: Icon,
  tone,
  children
}: {
  label: string
  value: ReactNode
  icon: LucideIcon
  tone?: Tone
  children?: ReactNode
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </div>
      <div className={cn('mt-2 text-2xl font-semibold tabular-nums', tone && TONE_TEXT[tone])}>{value}</div>
      {children && <div className="mt-1 text-xs text-muted-foreground">{children}</div>}
    </div>
  )
}

export function Panel({
  title,
  actions,
  fill = false,
  children
}: {
  title?: string
  actions?: ReactNode
  fill?: boolean
  children: ReactNode
}) {
  return (
    <section className={cn('overflow-hidden rounded-xl border bg-card', fill && 'flex min-h-48 flex-1 flex-col')}>
      {title && (
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="truncate text-sm font-medium">{title}</h3>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function ErrorText({ error, className }: { error: unknown; className?: string }) {
  const { sayError } = useI18n()
  if (error === null || error === undefined || error === '') return null
  return (
    <Alert variant="destructive" className={cn('border-destructive/30 bg-destructive/10', className)}>
      <CircleAlert />
      <AlertDescription className="text-destructive">{sayError(error)}</AlertDescription>
    </Alert>
  )
}

export function LinkRow({
  open,
  label,
  selected,
  className,
  measure,
  children
}: {
  open: () => void
  label: string
  selected?: boolean
  className?: string
  measure?: RowMeasure
  children: ReactNode
}) {
  return (
    <TableRow
      {...measure}
      tabIndex={0}
      aria-label={label}
      data-state={selected ? 'selected' : undefined}
      className={cn('cursor-pointer focus-visible:bg-muted/50 focus-visible:outline-none', className)}
      onClick={open}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          open()
        }
      }}
    >
      {children}
    </TableRow>
  )
}

export function RowActions({ children }: { children: ReactNode }) {
  return (
    <TableCell className="pr-4" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="flex justify-end gap-1">{children}</div>
    </TableCell>
  )
}

export function IconAction({
  icon: Icon,
  tip,
  label,
  onClick,
  destructive = false,
  disabled = false
}: {
  icon: LucideIcon
  tip: string
  label: string
  onClick: () => void
  destructive?: boolean
  disabled?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn(destructive && 'text-destructive hover:text-destructive')}
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          >
            <Icon />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

export function PanelEmpty({ text }: { text: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6 text-center text-muted-foreground text-sm">{text}</div>
  )
}

export function EmptyRow({ colSpan, text }: { colSpan: number; text: string }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className="h-24 text-center text-muted-foreground">
        {text}
      </TableCell>
    </TableRow>
  )
}

export type Tone = 'danger' | 'warning' | 'info' | 'success' | 'muted'

const TONE_TEXT: Record<Tone, string> = {
  danger: 'text-destructive',
  warning: 'text-warning',
  info: 'text-info',
  success: 'text-success',
  muted: 'text-muted-foreground'
}

const TONE_BADGE: Record<Tone, string> = {
  danger: 'border-destructive/30 bg-destructive/10 text-destructive',
  warning: 'border-warning/30 bg-warning/10 text-warning',
  info: 'border-info/30 bg-info/10 text-info',
  success: 'border-success/30 bg-success/10 text-success',
  muted: 'border-border bg-muted text-muted-foreground'
}

export function ToneBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <Badge variant="outline" className={TONE_BADGE[tone]}>
      {children}
    </Badge>
  )
}

export const SEVERITY_TONE: Record<Severity, Tone> = {
  critical: 'danger',
  high: 'danger',
  medium: 'warning',
  low: 'info',
  info: 'muted'
}

export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

export function SeverityBadge({ severity }: { severity: Severity }) {
  const { t } = useI18n()
  return <ToneBadge tone={SEVERITY_TONE[severity]}>{t.severity[severity]}</ToneBadge>
}

const SCAN_TONE: Record<ScanStatus, Tone> = {
  queued: 'warning',
  running: 'info',
  done: 'success',
  failed: 'danger',
  cancelled: 'muted'
}

const NODE_TONE: { [K in NodeKind]: Record<string, Tone> } = {
  goal: { open: 'info', met: 'success', abandoned: 'muted' },
  intent: { open: 'muted', running: 'info', done: 'success', blocked: 'danger' },
  fact: { confirmed: 'success', dismissed: 'muted' },
  finding: { confirmed: 'danger', dismissed: 'muted' }
}

export function NodeStateBadge({ node }: { node: Pick<ScanNode, 'kind' | 'state'> }) {
  const { t } = useI18n()
  const labels = t.nodeState[node.kind] as Record<string, string>
  return <ToneBadge tone={NODE_TONE[node.kind][node.state] ?? 'muted'}>{labels[node.state] ?? node.state}</ToneBadge>
}

export const VERIFY_TONE: Record<VerifyState, Tone> = {
  checking: 'info',
  reproduced: 'danger',
  not_reproduced: 'success',
  inconclusive: 'muted'
}

export function useNodeTitle(): (node: ScanNode) => string {
  const { t, say } = useI18n()
  return useCallback(
    (node: ScanNode) => {
      const checklist = node.payload.checklist
      if (typeof checklist === 'string' && t.checklist[checklist]) return t.checklist[checklist]
      const label = node.payload.label
      if (isAppMessage(label)) return say(label as AppMessage)
      return node.title
    },
    [t, say]
  )
}

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  const { t } = useI18n()
  return <ToneBadge tone={SCAN_TONE[status]}>{t.scanStatus[status]}</ToneBadge>
}

export const isActive = (status: ScanStatus) => status === 'queued' || status === 'running'

export function SelectField<V extends string>({
  id,
  label,
  value,
  options,
  onChange,
  className,
  disabled
}: {
  id?: string
  label: string
  value: V
  options: readonly { value: V; label: string }[]
  onChange: (value: V) => void
  className?: string
  disabled?: boolean
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={(next) => onChange(next as V)}>
      <SelectTrigger id={id} aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} className="cursor-pointer">
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function FormSection({
  title,
  className,
  children,
  footer
}: {
  title: string
  className?: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <section className={cn('flex flex-col overflow-hidden rounded-xl border bg-card', className)}>
      <h3 className="border-b px-6 py-4 text-sm font-medium">{title}</h3>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto [scrollbar-width:thin]">{children}</div>
      {footer && <div className="flex items-center gap-3 border-t bg-muted/30 px-6 py-3">{footer}</div>}
    </section>
  )
}

export function SaveButton({
  dirty,
  saving,
  saved,
  locked = false,
  className
}: {
  dirty: boolean
  saving: boolean
  saved: boolean
  locked?: boolean
  className?: string
}) {
  const { t } = useI18n()
  if ((dirty || saving) && !locked) {
    return (
      <Button type="submit" className={className} disabled={saving}>
        {t.common.save}
      </Button>
    )
  }
  return (
    <Button
      type="submit"
      variant="ghost"
      className={cn('disabled:opacity-100', saved && !locked ? 'text-success' : 'text-muted-foreground/60', className)}
      disabled
    >
      {saved && !locked && <Check />}
      {saved && !locked ? t.common.saved : t.common.save}
    </Button>
  )
}

export function FormRow({
  id,
  label,
  hint,
  stacked = false,
  className,
  children
}: {
  id: string
  label: string
  hint?: ReactNode
  stacked?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={cn('grid px-6 py-5', stacked ? 'gap-3' : 'grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-6', className)}
    >
      <div>
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {hint && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export function GoalBadge({ scan }: { scan: Pick<Scan, 'goal' | 'status' | 'pausedAt'> }) {
  const { t } = useI18n()
  if (scan.goal === 'met') return <ToneBadge tone="success">{t.goalState.met}</ToneBadge>
  if (scan.status === 'running')
    return scan.pausedAt === null ? (
      <ToneBadge tone="info">{t.scanStatus.running}</ToneBadge>
    ) : (
      <ToneBadge tone="warning">{t.scans.paused}</ToneBadge>
    )
  return <ToneBadge tone="muted">{t.goalState.open}</ToneBadge>
}

export function NotStartedBadge() {
  const { t } = useI18n()
  return <ToneBadge tone="muted">{t.targets.notStarted}</ToneBadge>
}

export function CheckCounts({ checks }: { checks: ScanStats['checks'] }) {
  const { t } = useI18n()
  return (
    <span className="text-xs text-muted-foreground tabular-nums">
      {t.scans.checksSummary(checks.running, checks.open, checks.done + checks.blocked)}
    </span>
  )
}

export function SeverityCounts({ findings }: { findings: ScanStats['findings'] }) {
  const { t } = useI18n()
  const present = SEVERITIES.filter((severity) => findings[severity] > 0)
  if (present.length === 0) return <span className="text-muted-foreground">-</span>
  return (
    <span className="flex gap-1">
      {present.map((severity) => (
        <ToneBadge key={severity} tone={SEVERITY_TONE[severity]}>
          {t.severity[severity]} {findings[severity]}
        </ToneBadge>
      ))}
    </span>
  )
}

export function useNow(active: boolean, everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  const tick = useCallback(async () => setNow(Date.now()), [])
  usePolling(tick, active, everyMs)
  return now
}

export function elapsedSeconds(scan: Scan, now: number): number | null {
  if (scan.startedAt === null) return null
  const end = scan.finishedAt === null ? now : Date.parse(scan.finishedAt)
  return Math.max(0, Math.round((end - Date.parse(scan.startedAt)) / 1000))
}

export function Duration({ seconds }: { seconds: number | null }) {
  const { t } = useI18n()
  return (
    <span className="text-xs text-muted-foreground tabular-nums">
      {seconds === null ? '-' : t.scans.durationValue(seconds)}
    </span>
  )
}

export interface Sort<K extends string> {
  key: K
  desc: boolean
}

export function useSort<K extends string>(initial: Sort<K>) {
  const [sort, setSort] = useState(initial)
  const toggle = (key: K) => setSort((current) => ({ key, desc: current.key === key ? !current.desc : true }))
  return { sort, toggle }
}

export function sortBy<T, K extends string>(rows: T[], sort: Sort<K>, value: (row: T, key: K) => number | string) {
  const sign = sort.desc ? -1 : 1
  return [...rows].sort((a, b) => {
    const x = value(a, sort.key)
    const y = value(b, sort.key)
    return x < y ? -sign : x > y ? sign : 0
  })
}

export function SortHead<K extends string>({
  label,
  column,
  sort,
  onSort,
  className
}: {
  label: string
  column: K
  sort: Sort<K>
  onSort: (key: K) => void
  className?: string
}) {
  const { t } = useI18n()
  const active = sort.key === column
  const Icon = active ? (sort.desc ? ArrowDown : ArrowUp) : ArrowUpDown
  return (
    <TableHead className={className} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button
        type="button"
        className="-mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        onClick={() => onSort(column)}
        aria-label={t.scans.sortBy(label)}
      >
        {label}
        <Icon className={cn('size-3', !active && 'opacity-40')} />
      </button>
    </TableHead>
  )
}

export const STATUS_TONE: Record<Finding['status'], Tone> = {
  open: 'warning',
  in_progress: 'info',
  fixed: 'success',
  accepted: 'muted',
  false_positive: 'muted'
}

export function FindingStatus({ finding }: { finding: Finding }) {
  const { t } = useI18n()
  const state = finding.verification?.state
  return (
    <span className="flex flex-wrap items-center gap-1">
      <ToneBadge tone={STATUS_TONE[finding.status]}>{t.findings.statusValue[finding.status]}</ToneBadge>
      {state && finding.status !== 'false_positive' && (
        <ToneBadge tone={VERIFY_TONE[state]}>{t.findings.verifyState[state]}</ToneBadge>
      )}
    </span>
  )
}
