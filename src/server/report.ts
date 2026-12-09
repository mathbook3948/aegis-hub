import type { ScanNode, ScanReport, Severity } from '@shared/api'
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
    `# Aegis Hub scan report: ${target.value}`,
    '',
    `- Target: ${target.value}`,
    `- Scan: #${scan.id}${scan.retestOf === null ? '' : ` (retest of finding #${scan.retestOf})`}`,
    `- Status: ${scan.status}${scan.error ? ` (${scan.error})` : ''}`,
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
    if (findings.length === 0) lines.push('None.', '')
    for (const f of findings) {
      lines.push(
        `### [${f.severity.toUpperCase()}] ${f.title}${f.state === 'dismissed' ? ' (dismissed)' : ''}`,
        '',
        `- Category: ${f.category || '-'}`,
        `- Finding: #${f.id}`,
        ...(f.retest ? [`- Last retest: ${f.retest.outcome} (scan #${f.retest.scanId})`] : []),
        '',
        f.detail,
        '',
        'Evidence:',
        '',
        fence(f.evidence),
        ''
      )
    }
  } else if (retestFindings.length === 0) {
    lines.push('The retest did not find the issue again.', '')
  } else {
    for (const n of retestFindings) lines.push(`### [${severityOf(n).toUpperCase()}] ${n.title}`, '', n.detail, '')
  }

  lines.push('## Checks', '')
  for (const intent of intents) lines.push(`- ${intent.title}: ${intent.state}${outcomeLine(intent)}`)
  lines.push('', '## Observations', '')
  if (facts.length === 0) lines.push('None.')
  for (const fact of facts) lines.push(`- ${fact.title}`)

  return { fileName: `aegis-scan-${scan.id}-${slug(target.host)}.md`, markdown: `${lines.join('\n')}\n` }
}

function severityOf(node: ScanNode): Severity {
  const severity = node.payload.severity
  return SEVERITIES.includes(severity as Severity) ? (severity as Severity) : 'info'
}

function outcomeLine(intent: ScanNode): string {
  const match = /\n\n(Result|Stopped): ([\s\S]*)$/.exec(intent.detail)
  return match ? ` (${match[2].trim().replace(/\s+/g, ' ')})` : ''
}

function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length))
  const ticks = '`'.repeat(longest + 1)
  return `${ticks}\n${text}\n${ticks}`
}

function slug(host: string): string {
  return host.replace(/[^a-z0-9.-]+/gi, '_')
}
