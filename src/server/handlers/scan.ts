import type { AegisDb } from '../db'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import { getTarget } from '../targets'

type ScanMethods = 'scan.start' | 'scan.cancel' | 'scan.list' | 'scan.get' | 'scan.attempts'

export function scanHandlers(db: AegisDb, runner: ScanRunner): Pick<HandlerMap, ScanMethods> {
  return {
    'scan.start': ({ targetId }) => runner.start(getTarget(db, targetId)),
    'scan.cancel': async ({ scanId }) => ({ cancelled: runner.cancel(scanId) }),
    'scan.list': async ({ targetId }) => runner.store.listScans(targetId),
    'scan.get': async ({ scanId }) => runner.store.detail(scanId),
    'scan.attempts': async ({ scanId, nodeId }) => runner.store.attemptsOf(scanId, nodeId)
  }
}
