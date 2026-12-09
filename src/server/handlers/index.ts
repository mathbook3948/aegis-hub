import type { AegisDb } from '../db'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import type { Secrets } from '../secrets'
import type { Fetch } from '../tools/curl'
import { echoHandlers } from './echo'
import { findingHandlers } from './finding'
import { llmHandlers } from './llm'
import { scanHandlers } from './scan'
import { systemHandlers } from './system'
import { targetHandlers } from './target'

export function createHandlers(db: AegisDb, runner: ScanRunner, secrets: Secrets, fetchImpl?: Fetch): HandlerMap {
  return {
    ...systemHandlers,
    ...echoHandlers,
    ...targetHandlers(db, runner.store, fetchImpl),
    ...scanHandlers(db, runner),
    ...llmHandlers(db, secrets, fetchImpl),
    ...findingHandlers(db, runner)
  }
}
