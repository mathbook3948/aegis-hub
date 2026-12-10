import { EXPORT_FORMATS, type ExportFormat, type Finding, type FindingExport } from '@shared/api'
import { en, type Messages } from '@shared/i18n/en'
import { ko } from '@shared/i18n/ko'
import { AppError } from '@shared/i18n/errors'
import { isLocale, type Locale } from '@shared/i18n/locale'
import { message } from '@shared/i18n/messages'
import type { AegisDb } from './db'
import { listFindings } from './findings'
import { getTarget } from './targets'

const UI: Record<Locale, Messages> = { en, ko }

const MIME: Record<ExportFormat, string> = {
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json'
}

export function exportFindings(
  db: AegisDb,
  format: ExportFormat,
  targetId?: number,
  locale: Locale = 'en',
  now = new Date()
): FindingExport {
  if (!(EXPORT_FORMATS as readonly string[]).includes(format)) throw new AppError(message('finding.bad_format'))
  const lang: Locale = isLocale(locale) ? locale : 'en'
  const findings = listFindings(db, targetId)
  const scope = targetId === undefined ? null : getTarget(db, targetId).host
  const stamp = now.toISOString().slice(0, 10)
  const fileName = `aegis-findings-${scope ? scope.replace(/[^a-z0-9.-]+/gi, '_') : 'all'}-${stamp}.${format}`
  const content =
    format === 'json'
      ? `${JSON.stringify(findings.map(plain), null, 2)}\n`
      : format === 'csv'
        ? toCsv(findings, UI[lang])
        : toMarkdown(findings, UI[lang], scope, now)
  return { fileName, mime: MIME[format], content }
}

function plain(f: Finding) {
  return {
    id: f.id,
    target: f.target,
    title: f.title,
    severity: f.severity,
    originalSeverity: f.originalSeverity,
    status: f.status,
    category: f.category,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
    verification: f.verification,
    note: f.note,
    detail: f.detail,
    evidence: f.evidence
  }
}

const CSV_COLUMNS = [
  'id',
  'target',
  'title',
  'severity',
  'status',
  'category',
  'found',
  'verification',
  'note',
  'detail',
  'evidence'
]

function toCsv(findings: Finding[], ui: Messages): string {
  const rows = findings.map((f) => [
    String(f.id),
    f.target,
    f.title,
    ui.severity[f.severity],
    ui.findings.statusValue[f.status],
    f.category,
    f.createdAt,
    f.verification ? ui.findings.verifyState[f.verification.state] : '',
    f.note,
    f.detail,
    f.evidence
  ])
  return `﻿${[CSV_COLUMNS, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

export function csvCell(value: string): string {
  const guarded = /^[\s"']*[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(guarded) || guarded !== value ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

function toMarkdown(findings: Finding[], ui: Messages, scope: string | null, now: Date): string {
  const r = ui.findingExport
  const lines = [
    `# ${r.exportTitle(inline(scope ?? r.allTargets))}`,
    '',
    `- ${r.exported}: ${now.toISOString()}`,
    `- ${r.findings}: ${findings.length}`,
    ''
  ]
  if (findings.length === 0) lines.push(r.none, '')
  for (const f of findings) {
    lines.push(
      `## [${ui.severity[f.severity]}] ${inline(f.title)}`,
      '',
      `- ${r.target}: ${inline(f.target)}`,
      `- ${r.statusLabel}: ${ui.findings.statusValue[f.status]}`,
      ...(f.severity === f.originalSeverity ? [] : [`- ${r.originalSeverity(ui.severity[f.originalSeverity])}`]),
      `- ${r.category}: ${f.category ? inline(f.category) : '-'}`,
      `- ${r.finding}: #${f.id}`,
      ...(f.verification ? [`- ${r.verification}: ${ui.findings.verifyState[f.verification.state]}`] : []),
      ...(f.note ? [`- ${r.note}: ${inline(f.note)}`] : []),
      '',
      `### ${r.details}`,
      '',
      fence(f.detail),
      '',
      `### ${r.evidence}`,
      '',
      fence(f.evidence),
      ''
    )
  }
  return lines.join('\n')
}

export function inline(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>#|!]/g, (c) => `\\${c}`)
}

export function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length))
  const ticks = '`'.repeat(longest + 1)
  return `${ticks}\n${text}\n${ticks}`
}
