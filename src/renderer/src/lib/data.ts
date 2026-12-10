import type { Finding, ScanSummary, Target } from '@shared/api'
import { server } from './server'

export interface WorkRow {
  scan: ScanSummary | null
  target: Target
}

export const loadTargets = () => server.call('target.list')

export const loadFindings = () => server.call('finding.list', {})

export const isOpen = (f: Finding) => f.status === 'open' || f.status === 'in_progress'

export async function loadWork(): Promise<WorkRow[]> {
  const targets = await loadTargets()
  const scans = await Promise.all(targets.map((t) => server.call('scan.ofTarget', { targetId: t.id })))
  return targets.map((target, i) => ({ target, scan: scans[i] ?? null }))
}
