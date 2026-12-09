import type { AegisDb } from '../db'
import { exportFindings } from '../finding-export'
import { getFinding, listFindings, updateFinding } from '../findings'
import { buildReport } from '../report'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import { getTarget } from '../targets'

type FindingMethods =
  | 'finding.list'
  | 'finding.get'
  | 'finding.update'
  | 'finding.export'
  | 'finding.retest'
  | 'scan.report'

export function findingHandlers(db: AegisDb, runner: ScanRunner): Pick<HandlerMap, FindingMethods> {
  return {
    'finding.list': async ({ targetId }) => listFindings(db, targetId),
    'finding.get': async ({ findingId }) => getFinding(db, findingId),
    'finding.update': async (input) => updateFinding(db, input),
    'finding.export': async ({ targetId, format, locale }) => exportFindings(db, format, targetId, locale),
    'finding.retest': async ({ findingId }) => {
      const finding = getFinding(db, findingId)
      return runner.retest(getTarget(db, finding.targetId), finding)
    },
    'scan.report': async ({ scanId, locale }) => buildReport(db, runner.store, scanId, locale)
  }
}
