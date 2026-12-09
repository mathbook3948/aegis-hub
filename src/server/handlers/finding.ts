import type { AegisDb } from '../db'
import { getFinding, listFindings, setFindingState } from '../findings'
import { buildReport } from '../report'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import { getTarget } from '../targets'

type FindingMethods = 'finding.list' | 'finding.setState' | 'finding.retest' | 'scan.report'

export function findingHandlers(db: AegisDb, runner: ScanRunner): Pick<HandlerMap, FindingMethods> {
  return {
    'finding.list': async ({ targetId }) => listFindings(db, targetId),
    'finding.setState': async ({ findingId, state }) => setFindingState(db, findingId, state),
    'finding.retest': async ({ findingId }) => {
      const finding = getFinding(db, findingId)
      return runner.retest(getTarget(db, finding.targetId), finding)
    },
    'scan.report': async ({ scanId, locale }) => buildReport(db, runner.store, scanId, locale)
  }
}
