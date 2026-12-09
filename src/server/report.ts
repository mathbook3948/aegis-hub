import type { AppMessage, Finding, IntentOutcome, ScanNode, ScanReport, Severity } from '@shared/api'
import { codesEn } from '@shared/i18n/codes-en'
import { codesKo } from '@shared/i18n/codes-ko'
import { en, type Messages } from '@shared/i18n/en'
import { ko } from '@shared/i18n/ko'
import type { Locale } from '@shared/i18n/locale'
import { type MessageCatalog, isAppMessage, renderMessage } from '@shared/i18n/messages'
import type { AegisDb } from './db'
import { listFindings } from './findings'
import type { ScanStore } from './scan/store'
import { getTarget } from './targets'

const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info']
const UI: Record<Locale, Messages> = { en, ko }
const CODES: Record<Locale, MessageCatalog> = { en: codesEn, ko: codesKo }

export function buildReport(db: AegisDb, store: ScanStore, scanId: number, locale: Locale = 'en'): ScanReport {
  const ui = UI[locale]
  const r = ui.report
  const say = (m: AppMessage) => renderMessage(CODES[locale], m)
  const { scan, nodes } = store.detail(scanId)
  const target = getTarget(db, scan.targetId)
  const findings = listFindings(db, scan.targetId).filter((f) => f.scanId === scanId)
  const retestFindings = nodes.filter((n) => n.kind === 'finding')
  const intents = nodes.filter((n) => n.kind === 'intent')
  const facts = nodes.filter((n) => n.kind === 'fact' && !n.title.startsWith('Evidence: '))
  const lines: string[] = [
    `# ${r.title(inline(target.value))}`,
    '',
    `- ${r.target}: ${inline(target.value)}`,
    `- ${r.scan}: #${scan.id}${scan.retestOf === null ? '' : ` (${r.retestOf(scan.retestOf)})`}`,
    `- ${r.status}: ${ui.scanStatus[scan.status]}${scan.error ? ` (${inline(say(scan.error))})` : ''}`,
    `- ${r.started}: ${scan.startedAt ?? '-'}`,
    `- ${r.finished}: ${scan.finishedAt ?? '-'}`,
    `- ${r.toolCalls}: ${store.countAttempts(scan.id)}`,
    '',
    `## ${r.summary}`,
    ''
  ]
  const active = scan.retestOf === null ? findings.filter((f) => f.state === 'confirmed') : []
  const counted = scan.retestOf === null ? active.map((f) => f.severity) : retestFindings.map(severityOf)
  lines.push(
    counted.length === 0
      ? r.noFindings
      : SEVERITIES.map((s) => `${ui.severity[s]}: ${counted.filter((c) => c === s).length}`).join(', '),
    ''
  )

  lines.push(`## ${r.findings}`, '')
  if (scan.retestOf === null) {
    if (active.length === 0) lines.push(r.none, '')
    for (const f of active) lines.push(...findingLines(f, ui))
    const dismissed = findings.filter((f) => f.state === 'dismissed')
    if (dismissed.length > 0) {
      lines.push(`## ${r.dismissed}`, '')
      for (const f of dismissed) lines.push(...findingLines(f, ui))
    }
  } else if (retestFindings.length === 0) {
    lines.push(r.notAgain, '')
  } else {
    for (const n of retestFindings)
      lines.push(`### [${ui.severity[severityOf(n)]}] ${inline(n.title)}`, '', fence(n.detail), '')
  }

  lines.push(`## ${r.checks}`, '')
  for (const intent of intents) {
    const state = (ui.nodeState.intent as Record<string, string>)[intent.state] ?? intent.state
    lines.push(`- ${inline(intentTitle(intent, ui, say))}: ${state}${outcomeLine(intent, say)}`)
  }
  lines.push('', `## ${r.observations}`, '')
  if (facts.length === 0) lines.push(r.none)
  for (const fact of facts) lines.push(`- ${inline(fact.title)}`)

  return { fileName: `aegis-scan-${scan.id}-${slug(target.host)}.md`, markdown: `${lines.join('\n')}\n` }
}

function intentTitle(intent: ScanNode, ui: Messages, say: (m: AppMessage) => string): string {
  const checklist = intent.payload.checklist
  if (typeof checklist === 'string' && ui.checklist[checklist]) return ui.checklist[checklist]
  if (isAppMessage(intent.payload.label)) return say(intent.payload.label)
  return intent.title
}

function severityOf(node: ScanNode): Severity {
  const severity = node.payload.severity
  return SEVERITIES.includes(severity as Severity) ? (severity as Severity) : 'info'
}

function findingLines(f: Finding, ui: Messages): string[] {
  const r = ui.report
  return [
    `### [${ui.severity[f.severity]}] ${inline(f.title)}`,
    '',
    `- ${r.category}: ${f.category ? inline(f.category) : '-'}`,
    `- ${r.finding}: #${f.id}`,
    `- ${ui.findings.status}: ${ui.findings.statusValue[f.status]}`,
    ...(f.retest ? [`- ${r.lastRetest}: ${ui.findings.retestOutcome[f.retest.outcome]} (#${f.retest.scanId})`] : []),
    '',
    `${r.details}:`,
    '',
    fence(f.detail),
    '',
    `${r.evidence}:`,
    '',
    fence(f.evidence),
    ''
  ]
}

function outcomeLine(intent: ScanNode, say: (m: AppMessage) => string): string {
  const outcome = intent.payload.outcome as IntentOutcome | undefined
  if (!outcome) {
    const legacy = /\n\n(?:Result|Stopped): ([^\n]*)$/.exec(intent.detail)
    return legacy ? ` (${inline(legacy[1])})` : ''
  }
  return ` (${inline(outcome.kind === 'finished' ? outcome.summary : say(outcome.reason))})`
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

function slug(host: string): string {
  return host.replace(/[^a-z0-9.-]+/gi, '_')
}
