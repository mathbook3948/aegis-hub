import type { AegisDb } from '../db'
import { readLlmSettings, writeLlmSettings } from '../llm'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import { getTarget } from '../targets'

type ScanMethods = 'scan.start' | 'scan.cancel' | 'scan.list' | 'scan.get' | 'llm.get' | 'llm.set'

export function scanHandlers(db: AegisDb, runner: ScanRunner): Pick<HandlerMap, ScanMethods> {
  return {
    'scan.start': async ({ targetId }) => runner.start(getTarget(db, targetId)),
    'scan.cancel': async ({ scanId }) => ({ cancelled: runner.cancel(scanId) }),
    'scan.list': async ({ targetId }) => runner.store.listScans(targetId),
    'scan.get': async ({ scanId }) => runner.store.detail(scanId),
    'llm.get': async ({ provider }) => readLlmSettings(db, provider),
    'llm.set': async ({ provider, model }) => writeLlmSettings(db, provider, model)
  }
}
