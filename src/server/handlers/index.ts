import type { AegisDb } from '../db'
import type { HandlerMap } from '../rpc'
import type { Fetch } from '../tools/curl'
import { echoHandlers } from './echo'
import { systemHandlers } from './system'
import { targetHandlers } from './target'

export function createHandlers(db: AegisDb, fetchImpl?: Fetch): HandlerMap {
  return {
    ...systemHandlers,
    ...echoHandlers,
    ...targetHandlers(db, fetchImpl)
  }
}
