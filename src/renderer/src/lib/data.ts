import type { Finding, ScanSummary, Target } from '@shared/api'
import { server } from './server'

export interface ScanRow {
  scan: ScanSummary
  target: Target
}

export const loadTargets = () => server.call('target.list')

export const loadFindings = () => server.call('finding.list', {})

export const isOpen = (f: Finding) =>
  (f.status === 'open' || f.status === 'in_progress') && f.retest?.outcome !== 'fixed'

export async function loadScans(): Promise<ScanRow[]> {
  const targets = await loadTargets()
  const lists = await Promise.all(targets.map((t) => server.call('scan.list', { targetId: t.id })))
  return targets
    .flatMap((target, i) => lists[i].map((scan) => ({ scan, target })))
    .sort((a, b) => b.scan.id - a.scan.id)
}
