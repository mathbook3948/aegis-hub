import type { Finding, ScanNode, ScanReport, Severity } from '@shared/api'
import type { AegisDb } from './db'
import { listFindings } from './findings'
import type { ScanStore } from './scan/store'
import { getTarget } from './targets'

const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

export function buildReport(db: AegisDb, store: ScanStore, scanId: number): ScanReport {
  const { scan, nodes } = store.detail(scanId)
  const target = getTarget(db, scan.targetId)
  const findings = listFindings(db, scan.targetId).filter((f) => f.scanId === scanId)
  const retestFindings = nodes.filter((n) => n.kind === 'finding')
  const intents = nodes.filter((n) => n.kind === 'intent')
  const facts = nodes.filter((n) => n.kind === 'fact' && !n.title.startsWith('Evidence: '))
  const lines: string[] = [
    `# Aegis Hub scan report: ${inline(target.value)}`,
    '',
    `- Target: ${inline(target.value)}`,
    `- Scan: #${scan.id}${scan.retestOf === null ? '' : ` (retest of finding #${scan.retestOf})`}`,
    `- Status: ${scan.status}${scan.error ? ` (${inline(scan.error)})` : ''}`,
    `- Started: ${scan.startedAt ?? '-'}`,
    `- Finished: ${scan.finishedAt ?? '-'}`,
    `- Tool calls: ${store.countAttempts(scan.id)}`,
    '',
    '## Summary',
    ''
  ]
  const active = scan.retestOf === null ? findings.filter((f) => f.state === 'confirmed') : []
  const counted = scan.retestOf === null ? active.map((f) => f.severity) : retestFindings.map(severityOf)
  lines.push(
    counted.length === 0
      ? 'No findings.'
      : SEVERITIES.map((s) => `${s}: ${counted.filter((c) => c === s).length}`).join(', '),
    ''
  )

  lines.push('## Findings', '')
  if (scan.retestOf === null) {
    if (active.length === 0) lines.push('None.', '')
    for (const f of active) lines.push(...findingLines(f))
    const dismissed = findings.filter((f) => f.state === 'dismissed')
    if (dismissed.length > 0) {
      lines.push('## Dismissed findings', '')
      for (const f of dismissed) lines.push(...findingLines(f))
    }
  } else if (retestFindings.length === 0) {
    lines.push('The retest did not record the issue again.', '')
  } else {
    for (const n of retestFindings)
      lines.push(`### [${severityOf(n).toUpperCase()}] ${inline(n.title)}`, '', fence(n.detail), '')
  }

  lines.push('## Checks', '')
  for (const intent of intents) lines.push(`- ${inline(intent.title)}: ${intent.state}${outcomeLine(intent)}`)
  lines.push('', '## Observations', '')
  if (facts.length === 0) lines.push('None.')
  for (const fact of facts) lines.push(`- ${inline(fact.title)}`)

  return { fileName: `aegis-scan-${scan.id}-${slug(target.host)}.md`, markdown: `${lines.join('\n')}\n` }
}

function severityOf(node: ScanNode): Severity {
  const severity = node.payload.severity
  return SEVERITIES.includes(severity as Severity) ? (severity as Severity) : 'info'
}

function findingLines(f: Finding): string[] {
  return [
    `### [${f.severity.toUpperCase()}] ${inline(f.title)}`,
    '',
    `- Category: ${f.category ? inline(f.category) : '-'}`,
    `- Finding: #${f.id}`,
    ...(f.retest ? [`- Last retest: ${f.retest.outcome} (scan #${f.retest.scanId})`] : []),
    '',
    'Details:',
    '',
    fence(f.detail),
    '',
    'Evidence:',
    '',
    fence(f.evidence),
    ''
  ]
}

function outcomeLine(intent: ScanNode): string {
  const at = Math.max(intent.detail.lastIndexOf('\n\nResult: '), intent.detail.lastIndexOf('\n\nStopped: '))
  if (at < 0) return ''
  const text = intent.detail.slice(at).replace(/^\n\n(Result|Stopped): /, '')
  return ` (${inline(text)})`
}

function inline(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>#|!]/g, (c) => `\\${c}`)
}

function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length))
  const ticks = '`'.repeat(longest + 1)
  return `${ticks}\n${text}\n${ticks}`
}

function slug(host: string): string {
  return host.replace(/[^a-z0-9.-]+/gi, '_')
}
