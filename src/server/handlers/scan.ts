import type { AegisDb } from '../db'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import { getTarget } from '../targets'

type ScanMethods =
  | 'scan.start'
  | 'scan.cancel'
  | 'scan.list'
  | 'scan.get'
  | 'scan.attempts'
  | 'scan.messages'
  | 'scan.toolCalls'
  | 'scan.timeline'
  | 'scan.pause'
  | 'scan.resume'
  | 'scan.cancelIntent'
  | 'scan.rerunIntent'
  | 'scan.message'
  | 'scan.activity'

export function scanHandlers(db: AegisDb, runner: ScanRunner): Pick<HandlerMap, ScanMethods> {
  return {
    'scan.start': ({ targetId }) => runner.start(getTarget(db, targetId)),
    'scan.cancel': async ({ scanId }) => ({ cancelled: runner.cancel(scanId) }),
    'scan.list': async ({ targetId }) => runner.store.listScans(targetId),
    'scan.get': async ({ scanId }) => runner.store.detail(scanId),
    'scan.attempts': async ({ scanId, nodeId }) => runner.store.attemptsOf(scanId, nodeId),
    'scan.toolCalls': async ({ scanId }) => runner.store.toolCallsOf(scanId),
    'scan.timeline': async ({ scanId }) => runner.store.timeline(scanId),
    'scan.messages': async ({ scanId, nodeId }) => runner.store.messagesOf(scanId, nodeId),
    'scan.pause': async ({ scanId }) => ({ paused: runner.pause(scanId) }),
    'scan.resume': async ({ scanId }) => ({ resumed: runner.resume(scanId) }),
    'scan.cancelIntent': async ({ scanId, nodeId }) => ({ cancelled: runner.cancelIntent(scanId, nodeId) }),
    'scan.rerunIntent': async ({ scanId, nodeId }) => ({ queued: runner.rerunIntent(scanId, nodeId) }),
    'scan.message': async ({ scanId, nodeId, text }) => runner.message(scanId, nodeId, text),
    'scan.activity': async ({ scanId }) => runner.agents(scanId)
  }
}
