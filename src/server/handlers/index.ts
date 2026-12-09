import type { AegisDb } from '../db'
import type { HandlerMap } from '../rpc'
import type { ScanRunner } from '../scan/runner'
import type { Fetch } from '../tools/curl'
import { echoHandlers } from './echo'
import { scanHandlers } from './scan'
import { systemHandlers } from './system'
import { targetHandlers } from './target'

export function createHandlers(db: AegisDb, runner: ScanRunner, fetchImpl?: Fetch): HandlerMap {
  return {
    ...systemHandlers,
    ...echoHandlers,
    ...targetHandlers(db, runner.store, fetchImpl),
    ...scanHandlers(db, runner)
  }
}
