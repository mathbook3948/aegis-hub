import type { AegisDb } from '../db'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import { getTarget } from '../targets'
import { isLocale } from '@shared/i18n/locale'

type ScanMethods =
  | 'scan.start'
  | 'scan.cancel'
  | 'scan.ofTarget'
  | 'scan.runs'
  | 'scan.get'
  | 'scan.attempts'
  | 'scan.toolOutput'
  | 'scan.messages'
  | 'scan.toolCall'
  | 'scan.toolCalls'
  | 'scan.timeline'
  | 'scan.pause'
  | 'scan.resume'
  | 'scan.cancelIntent'
  | 'scan.message'
  | 'scan.chat'
  | 'scan.activity'

export function scanHandlers(db: AegisDb, runner: ScanRunner): Pick<HandlerMap, ScanMethods> {
  return {
    'scan.start': ({ targetId, locale }) => runner.start(getTarget(db, targetId), isLocale(locale) ? locale : 'en'),
    'scan.cancel': async ({ scanId }) => ({ cancelled: runner.cancel(scanId) }),
    'scan.ofTarget': async ({ targetId }) => runner.store.summaryOf(targetId),
    'scan.runs': async ({ scanId, cursor, limit }) => runner.store.runsOf(scanId, { cursor, limit }),
    'scan.get': async ({ scanId }) => runner.store.detail(scanId),
    'scan.attempts': async ({ scanId, nodeId, cursor, limit }) =>
      runner.store.attemptsOf(scanId, nodeId, { cursor, limit }),
    'scan.toolCall': async ({ scanId, callId }) => runner.store.toolCall(scanId, callId),
    'scan.toolOutput': async ({ scanId, callId, cursor, limit }) =>
      runner.store.toolOutputPage(scanId, callId, { cursor, limit }),
    'scan.toolCalls': async ({ scanId, cursor, limit, tool }) =>
      runner.store.toolCallsOf(scanId, { cursor, limit, tool }),
    'scan.timeline': async ({ scanId, cursor, limit }) => runner.store.timeline(scanId, { cursor, limit }),
    'scan.messages': async ({ scanId, nodeId, cursor, limit }) =>
      runner.store.messagesOf(scanId, nodeId, { cursor, limit }),
    'scan.pause': async ({ scanId }) => ({ paused: runner.pause(scanId) }),
    'scan.resume': async ({ scanId }) => ({ resumed: runner.resume(scanId) }),
    'scan.cancelIntent': async ({ scanId, nodeId }) => ({ cancelled: runner.cancelIntent(scanId, nodeId) }),
    'scan.message': async ({ scanId, nodeId, text }) => runner.message(scanId, nodeId, text),
    'scan.chat': async ({ scanId, nodeId, cursor, limit }) => runner.store.chat(scanId, nodeId, { cursor, limit }),
    'scan.activity': async ({ scanId }) => runner.agents(scanId)
  }
}
