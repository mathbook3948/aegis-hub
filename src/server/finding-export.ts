import type { Finding, FindingExport } from '@shared/api'
import { en, type Messages } from '@shared/i18n/en'
import { ko } from '@shared/i18n/ko'
import { isLocale, type Locale } from '@shared/i18n/locale'
import type { AegisDb } from './db'
import { listFindings } from './findings'
import { getTarget } from './targets'

const UI: Record<Locale, Messages> = { en, ko }

export function exportFindings(db: AegisDb, targetId?: number, locale: Locale = 'en', now = new Date()): FindingExport {
  const lang: Locale = isLocale(locale) ? locale : 'en'
  const findings = listFindings(db, targetId)
  const scope = targetId === undefined ? null : getTarget(db, targetId).host
  const stamp = now.toISOString().slice(0, 10)
  const fileName = `aegis-findings-${scope ? scope.replace(/[^a-z0-9.-]+/gi, '_') : 'all'}-${stamp}.csv`
  return { fileName, mime: 'text/csv', content: toCsv(findings, UI[lang]) }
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
