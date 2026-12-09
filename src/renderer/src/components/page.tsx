import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { ScanStatus, Severity } from '@shared/api'
import { useI18n } from '@renderer/i18n'
import { cn } from '@renderer/lib/utils'
import { Badge } from './ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'

export function PageHeader({
  title,
  description,
  actions
}: {
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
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

export function Panel({ title, actions, children }: { title?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      {title && (
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="text-sm font-medium">{title}</h3>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="mb-4 text-sm text-destructive">{children}</p> : null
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
      <span className="size-1.5 rounded-full bg-current" />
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
  queued: 'muted',
  running: 'info',
  done: 'success',
  failed: 'danger',
  cancelled: 'warning'
}

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  const { t } = useI18n()
  return <ToneBadge tone={SCAN_TONE[status]}>{t.scanStatus[status]}</ToneBadge>
}

export const isActive = (status: ScanStatus) => status === 'queued' || status === 'running'

export function SelectField<V extends string>({
  label,
  value,
  options,
  onChange,
  className
}: {
  label: string
  value: V
  options: readonly { value: V; label: string }[]
  onChange: (value: V) => void
  className?: string
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as V)}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
