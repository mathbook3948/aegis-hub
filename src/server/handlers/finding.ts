import type { AegisDb } from '../db'
import { exportFindings } from '../finding-export'
import { getFinding, pageFindings, summarizeFindings, updateFinding } from '../findings'
import { buildReport } from '../report'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import { getTarget } from '../targets'
import { isLocale } from '@shared/i18n/locale'

type FindingMethods =
  | 'finding.page'
  | 'finding.summary'
  | 'finding.get'
  | 'finding.update'
  | 'finding.export'
  | 'finding.verify'
  | 'scan.report'

export function findingHandlers(db: AegisDb, runner: ScanRunner): Pick<HandlerMap, FindingMethods> {
  return {
    'finding.page': async (query) => pageFindings(db, query),
    'finding.summary': async ({ targetId }) => summarizeFindings(db, targetId),
    'finding.get': async ({ findingId }) => getFinding(db, findingId),
    'finding.update': async (input) => updateFinding(db, input),
    'finding.export': async ({ targetId, format, locale }) => exportFindings(db, format, targetId, locale),
    'finding.verify': async ({ findingId, locale }) => {
      const finding = getFinding(db, findingId)
      return runner.verify(getTarget(db, finding.targetId), finding, isLocale(locale) ? locale : 'en')
    },
    'scan.report': async ({ scanId, locale }) => buildReport(db, runner.store, scanId, locale)
  }
}
